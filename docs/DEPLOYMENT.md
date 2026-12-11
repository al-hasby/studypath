# Production deployment: PM2 migration (review before execution)

StudyPath runs one Express backend on Debian 13 ARM64, listening on **127.0.0.1:3003**, with the existing SQLite database, Cloudflare Tunnel and Vercel `/api` rewrite. This change affects deployment only. The commands below are a production procedure for execution **after the owner reviews the configuration and migration**; preparing this repository does not execute them.

## Audit and design

The old `deploy-pi.sh` installed `studypath.service` every deployment. Its SQLite online backup (including committed WAL content), integrity check, migration on a separate copy, atomic release link and rollback are retained. The deployer now requires an existing database and release: it is an upgrade procedure, not a fresh installer. `bootstrap-pi.sh` and `docs/studypath.service` are retained for legacy installation/rollback; do not rerun bootstrap during this migration.

PM2 runs as the existing non-login **studypath** account, never as radit or root. Systemd creates private `PM2_HOME=/run/studypath-pm2` with mode 0700 and removes it on stop. `prepare-pm2.sh` installs **exactly PM2 7.1.2** from `https://registry.npmjs.org` into `/opt/studypath/runtime/pm2`, using the reviewed `scripts/pm2/package.json` and `pnpm-lock.yaml`. Every registry package has SHA-512 integrity pinned in that lockfile. Installation uses pnpm 10.28.2, `--frozen-lockfile --ignore-scripts --verify-store-integrity`, a private store, and a clean environment, as studypath; the completed runtime becomes root-owned with no group/other writes. It aborts on download/integrity/lock mismatch, before installing the runtime or stopping any service. Integrity verifies the reviewed registry artifacts, not an independent security audit of their code. No package, store, executable, daemon, dump or startup configuration from radit's installation is read or modified. The application retains its isolated Node 22.23.5 runtime.

`docs/ecosystem.config.cjs` keeps PM2 fork mode, one instance, a 160M RSS restart threshold, a 128 MiB backend heap and a 64 MiB supervisor heap. The Raspberry Pi 3 B+ has cgroup v2 without a memory controller: this is supported. The deployer installs the base unit without cgroup memory limits. Only when the memory controller is listed does it append `MemoryAccounting=true`, `MemoryHigh=224M` and `MemoryMax=256M` to the staged unit before validation. The installed unit is already included in the existing rollback mechanism; no extra drop-in is managed. There is no mandatory free-RAM threshold. Check available RAM with `free -m`; PM2 memory restarts are periodic and are not a hard RAM cap ([PM2 memory limit](https://pm2.keymetrics.io/docs/usage/memory-limit/)).

This deployment does not change the kernel, boot configuration or swap and does not require a reboot.

`studypath-pm2.service` runs **pm2-runtime in the foreground**, with restart on failure, private temporary files/devices, protected home/system files, mode 0077, disabled core dumps, and writes limited to the private data and runtime-state directories. Systemd remains the boot supervisor; PM2 manages the backend. Its enabled unit starts the reviewed ecosystem on reboot, so `pm2 startup`, `save`, and `resurrect` are unnecessary. PM2 dump, backup-dump and internal log paths are explicitly redirected to `/dev/null`. No persistent PM2 process list is used.

The root-owned `/etc/studypath.env` stays mode 0600. **It is no longer an EnvironmentFile of the PM2 unit.** Systemd `LoadCredential` exposes a read-only service credential; only the child Node invocation reads it with `--env-file=/run/credentials/studypath-pm2.service/production.env`. PM2 stores this pathname, not its values. Existing database, cookie, session and optional AI settings are loaded unchanged by the backend. `filter_env: true` restricts inherited child environment, and PM2 monitoring/APM injection is disabled. Runtime overrides (`PM2_*`, `NODE_OPTIONS`, `NODE_PATH`, `PATH`, `HOME`) remain rejected by the deployer. See [systemd credentials](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html#LoadCredential=).

Backend stdout/stderr are discarded with `disable_logs: true` and `/dev/null`, including PM2's log bus, to prevent an exception from persisting a secret value. This intentionally removes backend console diagnostics; journald retains supervisor lifecycle messages and health checks provide application readiness. No request/env logging or debug shell tracing is enabled. Do not run `env`, `pm2 env`, `jlist`, `report`, debug mode or enable backend output in production. The credential still exists in backend process memory and is readable to the service UID/root; PM2 is the same UID, not a security boundary against a compromised backend. The data directory and backups remain studypath-owned 0700, with database and backup files 0600; releases become root-owned and read-only to studypath. [PM2 log suppression](https://pm2.keymetrics.io/docs/usage/log-management/)

## Review and preflight

Review `scripts/prepare-pm2.sh`, `scripts/deploy-pi.sh`, `scripts/deploy.ps1`, `docs/ecosystem.config.cjs`, and `docs/studypath-pm2.service`. Confirm downtime is acceptable and copy a verified SQLite backup through SSH to independent private storage. Do not copy a live SQLite file without its online backup API. Confirm free disk space for a release, backup and migration copy.

Read-only checks as radit (do not paste secret output):

```sh
systemctl is-active studypath.service
systemctl is-enabled studypath.service
sudo systemctl cat studypath.service
sudo readlink -f /opt/studypath/current
sudo stat -c '%U:%G %a %n' /etc/studypath.env /opt/studypath/backend/data
sudo ss -ltnp 'sport = :3003'
curl -fsS http://127.0.0.1:3003/api/health
# Inspect existing daemon state without invoking a PM2 CLI that could start a daemon:
ps -u radit -o pid,args
sudo ls -l /home/radit/.pm2/dump.pm2
sudo du -sh /opt/studypath/backend/data
sudo df -h /opt/studypath
free -m
vmstat 1 5
```

Record the old release target and legacy enabled/active state for rollback. Confirm pi-dashboard and portfolio-web are healthy through their existing endpoints. Check that `/etc/studypath.env` has the current database filename and these values (review privately):

```dotenv
NODE_ENV=production
HOST=127.0.0.1
PORT=3003
DATABASE_PATH=/opt/studypath/backend/data/studypath.sqlite
APP_ORIGIN=https://alotwunpad-nine.vercel.app
COOKIE_SECURE=true
SESSION_DAYS=7
```

Use the **existing** database path and frontend origin if different. Never rerun account setup or seed as part of migration. Cloudflare ingress remains `http://127.0.0.1:3003`; the Vercel project remains root `frontend`, Vite, Node 22.x, `pnpm build`, output `dist`. Do not alter the tunnel or existing rewrite.

## Production steps, only after review

From PowerShell at repository root, install the reviewed PM2 runtime. The script checks Debian/ARM64, Node/pnpm versions and the non-login account, takes the deployment lock and does not start/stop services. It refuses to overwrite an existing runtime/pm2 directory; on repeat application deployments skip this preparation. This procedure assumes the earlier copy-based proposal has **not** been executed. If that path already exists, stop and inspect it; do not automatically overwrite/delete it. A failed install removes only its temporary directory and leaves any installed runtime unchanged. All Bash files are LF-only; `.gitattributes` and deployment tests enforce that byte-for-byte.

```powershell
$SshTarget = 'radit@192.168.1.24'
$SshPort = 22
$pm2Stage = (& ssh -p $SshPort $SshTarget 'mktemp -d /tmp/studypath-pm2.XXXXXXXX' | Select-Object -Last 1)
if ($LASTEXITCODE -ne 0 -or $pm2Stage -notmatch '^/tmp/studypath-pm2\.[A-Za-z0-9]+$') { throw 'Invalid PM2 staging directory' }
scp -P $SshPort scripts/prepare-pm2.sh scripts/pm2/package.json scripts/pm2/pnpm-lock.yaml docs/studypath-pm2.service "${SshTarget}:$pm2Stage/"
if ($LASTEXITCODE -ne 0) { throw 'PM2 upload failed' }
ssh -t -p $SshPort $SshTarget "sudo bash '$pm2Stage/prepare-pm2.sh' '$pm2Stage'"
if ($LASTEXITCODE -ne 0) { throw 'Verified PM2 installation failed; do not deploy' }
```

Review/verify the unit on Debian without starting it:

```powershell
ssh -t -p $SshPort $SshTarget "sudo systemd-analyze verify '$pm2Stage/studypath-pm2.service'"
if ($LASTEXITCODE -ne 0) { throw 'Unit verification failed; do not deploy' }
```

Run the reviewed deployment (SSH host key must be verified; sudo prompts interactively):

```powershell
$ApiOrigin = Read-Host 'Existing Cloudflare Tunnel HTTPS origin'
$FrontendOrigin = 'https://alotwunpad-nine.vercel.app'
$SshTarget = 'radit@192.168.1.24'
.\scripts\deploy.ps1 -ApiOrigin $ApiOrigin -FrontendOrigin $FrontendOrigin -SshTarget $SshTarget -SshPort $SshPort -DeployBackend
```

The PowerShell script refuses to replace a different existing `frontend/vercel.json`. An identical rewrite is retained. Omitting `-DeployBackend` only prepares the local rewrite. No Vercel deployment is triggered.

The deployer installs dependencies as studypath (`--prod --frozen-lockfile --ignore-scripts`) and validates configuration before downtime. It records the previous release and service state in root-only `/opt/studypath/releases/RELEASE_ID.deployment-state`. It then stops only the StudyPath supervisor(s), takes and integrity-checks the SQLite backup at `data/backups/RELEASE_ID.sqlite`, migrates a separate copy, checkpoints WAL, swaps the database and release link, installs/enables `studypath-pm2.service`, disables (retains) `studypath.service`, and starts PM2. `Conflicts=studypath.service` prevents both supervisors from running together. A local health check must succeed within 20 attempts. Keep the old release and unit, and the private backup.

## Acceptance

```sh
systemctl is-active studypath-pm2.service
systemctl is-enabled studypath-pm2.service
systemctl is-active studypath.service    # expected inactive
systemctl is-enabled studypath.service   # expected disabled
sudo journalctl -u studypath-pm2.service -n 80 --no-pager
sudo systemctl show studypath-pm2.service -p NRestarts
free -m
sudo ss -ltnp 'sport = :3003'
curl -fsS http://127.0.0.1:3003/api/health
```

Verify supervisor lifecycle messages report one `studypath-backend` process in fork mode. Backend console output is intentionally suppressed. Check `sudo find /run/studypath-pm2 -maxdepth 1 -name 'dump.pm2*' -ls` returns no persistent dump and privately inspect journal entries for unexpected output without printing credentials. Verify the public Vercel `/api/health`, direct SPA route `/analitik`, existing account login, refresh, a write and logout. Cookies must remain Secure/HttpOnly/SameSite=Lax and protected API responses `Cache-Control: no-store`. Recheck pi-dashboard and portfolio-web endpoints and radit's existing process IDs; no restart of either is part of this procedure. Watch RAM and restarts under normal traffic. On hosts with a memory controller, cgroup usage can also be inspected; it is unavailable on this Pi.

The enabled dedicated unit supplies auto-start for a future boot. Do not reboot as part of this migration.

To reload edited `/etc/studypath.env`, use `sudo systemctl restart studypath-pm2.service`. Do not run bare PM2 commands as radit/root, `pm2 restart all`, `pm2 kill`, `pm2 startup`, or `pm2 save` against radit's daemon.

## Rollback

On deployment failure before the new backend start attempt, the trap restores the old release, previous PM2 unit (if any), service enablement/running state and, if swapped, the verified database backup. If migration fails before swap, the live database is untouched. The legacy unit is never overwritten or deleted. Rollback aborts without restarting a supervisor if PM2 cannot be stopped, the database cannot be restored, the release link cannot be restored, or the old unit cannot be restored. It reports the blocking step instead of continuing with uncertain state. Recheck health and enabled/active states after every rollback.

After a start attempt, automatic rollback restores old code/supervisor but retains the current database and backup to preserve possible new writes. Inspect logs and schema compatibility: old code may not support a newly migrated schema. Do not blindly restore an older database or assume rollback succeeded; verify health and service states. Investigate any rollback command failures in the output.

For a manual return to the legacy supervisor, first stop writes and take an integrity-checked online backup of the current database to a **new filename**. Keep it and its WAL intact until this backup succeeds. Use the existing deployment-check script under production settings, or an SQLite online backup tool; never copy only the main file while running. Then:

```sh
sudo systemctl stop studypath-pm2.service
sudo systemctl disable studypath-pm2.service
# OLD_RELEASE is the recorded /opt/studypath/releases/... target; inspect before use.
sudo ln -s /opt/studypath/releases/OLD_RELEASE /opt/studypath/.manual-rollback
sudo mv -Tf /opt/studypath/.manual-rollback /opt/studypath/current
# Restore enablement to the recorded pre-migration value (enable only if previously enabled).
sudo systemctl enable studypath.service
sudo systemctl start studypath.service
curl -fsS http://127.0.0.1:3003/api/health
```

For a later PM2 deployment rollback, use the recorded old release and restore `RELEASE_ID.previous-unit` to `/etc/systemd/system/studypath-pm2.service` if present, run `systemctl daemon-reload`, and restore its recorded enablement/running state instead of starting the legacy unit. Leave radit's services untouched.

Database restore is a separate, reviewed recovery operation: preserve a verified backup of all current writes first, stop both StudyPath supervisors, verify the chosen backup integrity, and restore via a same-filesystem temporary file with owner studypath and mode 0600. Handle WAL/SHM only with both supervisors stopped. This migration does not delete the database or provide an automatic destructive recovery command. Keep both the current-data backup and pre-migration backup until recovery is verified.

## Local verification

Install the local deployment-test dependency with `pnpm --dir scripts/pm2 install --prod --frozen-lockfile --ignore-scripts --registry=https://registry.npmjs.org` (prefer the production pnpm version 10.28.2), then run `node --test scripts/deployment.test.cjs` with Node 22.23.5. Tests enforce the integrity lock, isolation, dump/log policy, memory budget, LF bytes and rollback failure handling. One test executes PM2 7.1.2's actual fork/logger implementation with a disposable child and synthetic secret, proving the child loads it while PM2 state and the log bus do not retain it. It starts no daemon and binds no PM2 socket. Run Bash `-n` separately for each shell script, and parse `deploy.ps1` with the PowerShell parser. Backend/frontend checks remain `pnpm test`, `pnpm lint`, `pnpm build`. These tests do not replace a rehearsal on Debian ARM64 with a disposable database. Local validation does not replace health and RAM checks on the Pi after the reviewed deployment.
