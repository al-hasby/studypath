#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
stage=$1
release_id=$2
origin=$3
base=/opt/studypath
release="$base/releases/$release_id"
current="$base/current"
envfile=/etc/studypath.env
unit=/etc/systemd/system/studypath.service
service=studypath.service
node=/usr/bin/node
data="$base/backend/data"
backups="$data/backups"
[[ "$stage" =~ ^/tmp/studypath-upload\.[A-Za-z0-9]+$ && "$release_id" =~ ^[A-Za-z0-9-]+$ && -f "$stage/package.tar.gz" ]]
[[ -f "$envfile" && ! -L "$envfile" && $(stat -c '%u:%a' "$envfile") == "0:600" ]]
[[ $("$node" -p 'process.versions.node.split(".")[0]') == 24 ]]
id studypath >/dev/null
command -v pnpm >/dev/null
command -v curl >/dev/null
command -v flock >/dev/null
install -d -m 0755 "$base/releases"
exec 9>/run/lock/studypath-deploy.lock
flock -n 9
[[ ! -e "$release" && ! -e "$release.previous-unit" ]]
if [[ -e "$current" && ! -L "$current" ]]; then
  echo "Expected $current to be a symlink." >&2
  exit 1
fi
if [[ ! -d "$data" ]]; then install -d -m 0700 -o studypath -g studypath "$data"; fi
[[ -d "$data" && ! -L "$data" ]]
install -d -m 0700 -o studypath -g studypath "$backups"
mkdir -m 0755 "$release"
tar -xzf "$stage/package.tar.gz" --no-same-owner --no-same-permissions -C "$release"
chmod -R a+rX "$release"
(
  cd "$release"
  pnpm install --prod --frozen-lockfile --ignore-scripts
  chmod -R a+rX node_modules
)
port=$("$node" --env-file="$envfile" "$release/src/deploy-check.js" "$origin" port)
data_path=$("$node" --env-file="$envfile" -p 'process.env.DATABASE_PATH')
was_active=0
was_enabled=0
if systemctl is-active --quiet "$service"; then was_active=1; fi
if systemctl is-enabled --quiet "$service"; then was_enabled=1; fi
had_unit=0
if [[ -f "$unit" ]]; then
  cp -p "$unit" "$release.previous-unit"
  had_unit=1
fi
previous=$(readlink "$current" || true)
changed=0
rollback() {
  code=$?
  trap - EXIT
  if (( code != 0 && changed )); then
    set +e
    systemctl stop "$service"
    if (( was_enabled == 0 )); then systemctl disable "$service"; fi
    if [[ -n "$previous" ]]; then
      ln -s "$previous" "$base/.rollback-$release_id"
      mv -Tf "$base/.rollback-$release_id" "$current"
    else
      rm -f -- "$current"
    fi
    if (( had_unit )); then install -m 0644 "$release.previous-unit" "$unit"; else rm -f -- "$unit"; fi
    systemctl daemon-reload
    if (( was_active )); then systemctl start "$service"; fi
    echo "Deployment failed. Previous service configuration restored where possible. SQLite backup retained." >&2
  fi
  exit "$code"
}
trap rollback EXIT
changed=1
if (( was_active )); then systemctl stop "$service"; fi
runuser -u studypath -- env NODE_ENV=production COOKIE_SECURE=true APP_ORIGIN="$origin" HOST=127.0.0.1 PORT="$port" DATABASE_PATH="$data_path" \
  "$node" "$release/src/deploy-check.js" "$origin" backup "$backups/$release_id.sqlite"
if [[ -f "$backups/$release_id.sqlite" ]]; then chmod 0600 "$backups/$release_id.sqlite"; fi
runuser -u studypath -- env DATABASE_PATH="$data_path" "$node" "$release/src/migrate.js"
ln -s "$release" "$base/.current-$release_id"
mv -Tf "$base/.current-$release_id" "$current"
install -m 0644 "$release/studypath.service" "$unit"
systemctl daemon-reload
systemctl start "$service"
for attempt in {1..15}; do
  if curl -fsS --max-time 2 "http://127.0.0.1:$port/api/health"; then
    systemctl enable "$service"
    printf '\nStudyPath release %s is healthy.\n' "$release_id"
    changed=0
    exit 0
  fi
  sleep 1
done
exit 1
