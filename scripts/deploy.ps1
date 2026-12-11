[CmdletBinding()]
param(
  [Parameter(Mandatory)][uri]$ApiOrigin,
  [Parameter(Mandatory)][uri]$FrontendOrigin,
  [ValidatePattern('^[A-Za-z0-9_][A-Za-z0-9_.-]*@[A-Za-z0-9][A-Za-z0-9.-]*$')][string]$SshTarget,
  [ValidateRange(1,65535)][int]$SshPort = 22,
  [switch]$DeployBackend
)
$ErrorActionPreference = 'Stop'
function Get-HttpsOrigin([uri]$Value) {
  if (!$Value.IsAbsoluteUri -or $Value.Scheme -ne 'https' -or $Value.UserInfo -or $Value.Query -or $Value.Fragment -or $Value.AbsolutePath -ne '/' -or $Value.Host -notmatch '^[A-Za-z0-9][A-Za-z0-9.-]*$') {
    throw 'Provide an HTTPS origin with a hostname and optional port, without a path or credentials.'
  }
  $Value.GetLeftPart([System.UriPartial]::Authority)
}
function Assert-Exit([int]$Code, [string]$Action) {
  if ($Code -ne 0) { throw "$Action failed (exit $Code)." }
}
$api = Get-HttpsOrigin $ApiOrigin
$front = Get-HttpsOrigin $FrontendOrigin
if ($DeployBackend -and !$SshTarget) { throw 'DeployBackend requires SshTarget.' }
$root = Split-Path -Parent $PSScriptRoot
$frontend = Join-Path $root 'frontend'
$configPath = Join-Path $frontend 'vercel.json'
$template = Get-Content -LiteralPath (Join-Path $frontend 'vercel.json.template') -Raw | ConvertFrom-Json
$template.rewrites[0].destination = "$api/api/:path*"
$json = $template | ConvertTo-Json -Depth 10
if (Test-Path -LiteralPath $configPath) {
  $existing = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json | ConvertTo-Json -Depth 10
  if ($existing -ne $json) { throw 'Existing frontend/vercel.json differs. Review it before replacing the configuration.' }
} else {
  [IO.File]::WriteAllText($configPath, $json + [Environment]::NewLine, [Text.UTF8Encoding]::new($false))
}
Write-Host 'Vercel rewrite prepared in frontend/vercel.json.'
if (!$DeployBackend) { return }
$release = (Get-Date).ToUniversalTime().ToString('yyyyMMddHHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0,8)
$local = Join-Path $root ".local/deploy-$release"
$remote = $null
New-Item -ItemType Directory -Force -Path $local | Out-Null
try {
  $backend = Join-Path $root 'backend'
  foreach ($file in @('studypath-pm2.service', 'ecosystem.config.cjs')) {
    $content = (Get-Content -LiteralPath (Join-Path $root "docs/$file") -Raw).Replace("`r`n","`n")
    [IO.File]::WriteAllText((Join-Path $local $file),$content,[Text.UTF8Encoding]::new($false))
  }
  $runner = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'deploy-pi.sh') -Raw).Replace("`r`n","`n")
  $runnerPath = Join-Path $local 'deploy-pi.sh'
  [IO.File]::WriteAllText($runnerPath,$runner,[Text.UTF8Encoding]::new($false))
  $archive = Join-Path $local 'package.tar.gz'
  & tar -czf $archive -C $backend package.json pnpm-lock.yaml src -C $local studypath-pm2.service ecosystem.config.cjs
  Assert-Exit $LASTEXITCODE 'Packaging backend'
  $remote = (& ssh -p $SshPort $SshTarget 'mktemp -d /tmp/studypath-upload.XXXXXXXX' | Select-Object -Last 1)
  Assert-Exit $LASTEXITCODE 'Creating remote staging directory'
  if ($remote -notmatch '^/tmp/studypath-upload\.[A-Za-z0-9]+$') { throw 'Invalid remote staging path.' }
  & scp -P $SshPort $archive $runnerPath "${SshTarget}:$remote/"
  Assert-Exit $LASTEXITCODE 'Uploading StudyPath release'
  & ssh -t -p $SshPort $SshTarget "sudo bash '$remote/deploy-pi.sh' '$remote' '$release' '$front'"
  Assert-Exit $LASTEXITCODE 'Deploying StudyPath'
} finally {
  if ($remote -match '^/tmp/studypath-upload\.[A-Za-z0-9]+$') {
    & ssh -p $SshPort $SshTarget "rm -f -- '$remote/package.tar.gz' '$remote/deploy-pi.sh'; rmdir -- '$remote'"
    if ($LASTEXITCODE -ne 0) { Write-Warning 'Remote staging files could not be removed.' }
  }
}
