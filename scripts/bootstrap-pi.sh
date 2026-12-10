#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

unit_source=${1:?Usage: bootstrap-pi.sh /path/to/studypath.service}
base=/opt/studypath
runtime="$base/runtime"
envfile=/etc/studypath.env
unit=/etc/systemd/system/studypath.service
node_version=22.23.5
pnpm_version=10.28.2
node_archive="node-v${node_version}-linux-arm64.tar.xz"
node_sha256=2babb9eb5264860d540849f4b064a6fbdebcdc323657d9d382ce23d313fd5e09
pnpm_asset="pnpm-linux-arm64"
pnpm_sha256=6f265c811d1aef8e817e0017cd700d0d345a1100bd8a90358db64eaab2fbff85

[[ $EUID -eq 0 ]] || { echo 'Run through sudo.' >&2; exit 1; }
[[ -f "$unit_source" && ! -L "$unit_source" ]]
. /etc/os-release
[[ ${ID:-} == debian && ${VERSION_ID:-} == 13 ]]
[[ $(dpkg --print-architecture) == arm64 ]]
[[ -x /usr/bin/curl && -x /usr/bin/flock && -x /usr/bin/tar && -x /usr/bin/sha256sum ]]
[[ ! -L "$base" ]]
exec 9>/run/lock/studypath-bootstrap.lock
flock -n 9

if ! getent group studypath >/dev/null; then groupadd --system studypath; fi
if ! id studypath >/dev/null 2>&1; then
  useradd --system --gid studypath --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin studypath
fi
[[ $(id -gn studypath) == studypath ]]
[[ $(getent passwd studypath | cut -d: -f7) == /usr/sbin/nologin ]]

install -d -o root -g root -m 0755 "$base" "$base/runtime" "$base/releases" "$base/runtime/bin"
install -d -o studypath -g studypath -m 0700 "$base/backend/data" "$base/backend/data/backups"
install -d -o studypath -g studypath -m 0700 "$base/backend/data/.home"

tmp=$(mktemp -d "$base/.bootstrap.XXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
node_dir="$runtime/node-v$node_version-linux-arm64"
if [[ ! -x "$node_dir/bin/node" ]] || [[ $("$node_dir/bin/node" --version 2>/dev/null || true) != "v$node_version" ]]; then
  /usr/bin/curl --fail --location --silent --show-error "https://nodejs.org/dist/v$node_version/$node_archive" -o "$tmp/$node_archive"
  printf '%s  %s\n' "$node_sha256" "$tmp/$node_archive" | /usr/bin/sha256sum --check --status
  mkdir -p "$tmp/node"
  tar -xJf "$tmp/$node_archive" --strip-components=1 -C "$tmp/node"
  [[ $("$tmp/node/bin/node" --version) == "v$node_version" ]]
  node_sqlite=$("$tmp/node/bin/node" -p 'process.versions.sqlite')
  [[ $node_sqlite == 3.54.1 ]]
  chown -R root:root "$tmp/node"
  chmod -R a+rX,u+w,go-w "$tmp/node"
  rm -rf -- "$node_dir"
  mv "$tmp/node" "$node_dir"
fi

if [[ ! -x "$runtime/bin/pnpm" ]] || [[ $("$runtime/bin/pnpm" --version 2>/dev/null || true) != "$pnpm_version" ]]; then
  /usr/bin/curl --fail --location --silent --show-error "https://github.com/pnpm/pnpm/releases/download/v$pnpm_version/$pnpm_asset" -o "$tmp/$pnpm_asset"
  printf '%s  %s\n' "$pnpm_sha256" "$tmp/$pnpm_asset" | /usr/bin/sha256sum --check --status
  install -o root -g root -m 0755 "$tmp/$pnpm_asset" "$runtime/bin/pnpm"
  [[ $("$runtime/bin/pnpm" --version) == "$pnpm_version" ]]
fi

ln -sfn "$node_dir/bin/node" "$runtime/bin/node.new"
mv -Tf "$runtime/bin/node.new" "$runtime/bin/node"
chown -h root:root "$runtime/bin/node"
chown -R root:root "$runtime" "$base/releases"
chmod 0755 "$runtime" "$runtime/bin" "$base/releases"

if [[ ! -e "$envfile" ]]; then
  env_tmp=$(mktemp /etc/studypath.env.XXXXXX)
  cat >"$env_tmp" <<'EOF'
NODE_ENV=production
HOST=127.0.0.1
PORT=3003
DATABASE_PATH=/opt/studypath/backend/data/studypath.sqlite
APP_ORIGIN=https://alotwunpad-nine.vercel.app
COOKIE_SECURE=true
SESSION_DAYS=7
EOF
  chown root:root "$env_tmp"
  chmod 0600 "$env_tmp"
  mv "$env_tmp" "$envfile"
else
  [[ -f "$envfile" && ! -L "$envfile" && $(stat -c '%u:%a' "$envfile") == 0:600 ]] || { echo "$envfile exists with unsafe ownership or permissions; inspect it manually." >&2; exit 1; }
fi

if [[ ! -e "$unit" ]]; then
  install -o root -g root -m 0644 "$unit_source" "$unit"
else
  cmp -s "$unit_source" "$unit" || { echo "$unit already exists and differs; inspect it manually." >&2; exit 1; }
fi
systemctl daemon-reload
printf 'StudyPath bootstrap ready. Runtime: %s, pnpm %s. No service was started.\n' "$node_version" "$pnpm_version"
