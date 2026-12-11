#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
[[ $EUID -eq 0 ]] || { echo 'Run through sudo.' >&2; exit 1; }
stage=${1:?Missing upload directory}
release_id=$2
origin=$3
base=/opt/studypath
runtime="$base/runtime"
release="$base/releases/$release_id"
current="$base/current"
envfile=/etc/studypath.env
unit=/etc/systemd/system/studypath-pm2.service
service=studypath-pm2.service
legacy=studypath.service
node="$runtime/bin/node"
pnpm="$runtime/bin/pnpm"
data="$base/backend/data"
backups="$data/backups"
[[ "$stage" =~ ^/tmp/studypath-upload\.[A-Za-z0-9]+$ && "$release_id" =~ ^[A-Za-z0-9-]+$ && -f "$stage/package.tar.gz" ]]
[[ -f "$envfile" && ! -L "$envfile" && $(stat -c '%u:%a' "$envfile") == 0:600 ]]
[[ $("$node" -p 'process.versions.node') == 22.23.5 ]]
data_path=$("$node" -e '
  const {readFileSync} = require("node:fs");
  const {parseEnv} = require("node:util");
  const config = parseEnv(readFileSync(process.argv[1], "utf8"));
  if (Object.keys(config).some(key => /^(PM2_|NODE_OPTIONS$|NODE_PATH$|PATH$|HOME$)/.test(key))) {
    throw new Error("Environment must not override supervisor or runtime settings.");
  }
  if (config.HOST !== "127.0.0.1" || config.PORT !== "3003" ||
      config.NODE_ENV !== "production" || config.COOKIE_SECURE !== "true" ||
      config.APP_ORIGIN !== process.argv[2]) {
    throw new Error("Production configuration does not match the deployment settings.");
  }
  process.stdout.write(config.DATABASE_PATH ?? "");
' "$envfile" "$origin")
[[ "$data_path" == "$data/"* && ! -L "$data_path" ]]
port=3003
id studypath >/dev/null
[[ -f "$runtime/pm2/node_modules/pm2/package.json" && $(stat -c '%U' "$runtime/pm2") == root ]]
[[ $("$node" -p 'require(process.argv[1]).version' "$runtime/pm2/node_modules/pm2/package.json") == 7.1.2 ]]
[[ -f "$data_path" ]] || { echo 'Existing SQLite database required; refusing to create or delete production data.' >&2; exit 1; }
command -v curl >/dev/null
command -v flock >/dev/null
install -d -o root -g root -m 0755 "$base/releases"
exec 9>/run/lock/studypath-deploy.lock
flock -n 9
[[ ! -e "$release" && ! -e "$release.previous-unit" && ! -e "$backups/$release_id.sqlite" ]]
if [[ -e "$current" && ! -L "$current" ]]; then echo "Expected $current to be a symlink." >&2; exit 1; fi
install -d -o studypath -g studypath -m 0700 "$data" "$backups" "$data/.home"
[[ ! -L "$data" ]]
install -d -o studypath -g studypath -m 0755 "$release"
cd -- "$release"
runuser -u studypath -- tar -xzf - --no-same-owner --no-same-permissions -C "$release" < "$stage/package.tar.gz"
pnpm_env=(HOME="$data/.home" PATH="$runtime/bin:/usr/bin:/bin" NODE_OPTIONS=--max-old-space-size=128)
[[ $(runuser -u studypath -- env "${pnpm_env[@]}" "$pnpm" --dir "$release" --version) == 10.28.2 ]]
runuser -u studypath -- env "${pnpm_env[@]}" "$pnpm" --dir "$release" install --prod --frozen-lockfile --ignore-scripts
check_env=(HOME="$data/.home" NODE_ENV=production COOKIE_SECURE=true APP_ORIGIN="$origin" HOST=127.0.0.1 PORT="$port" DATABASE_PATH="$data_path")
runuser -u studypath -- env "${check_env[@]}" "$node" "$release/src/deploy-check.js" "$origin" port >/dev/null
"$node" --check "$release/ecosystem.config.cjs"
# Optional cgroup limits; PM2 works without a memory controller.
if [[ -r /sys/fs/cgroup/cgroup.controllers ]] && grep -qw memory /sys/fs/cgroup/cgroup.controllers; then
  printf '\n[Service]\nMemoryAccounting=true\nMemoryHigh=224M\nMemoryMax=256M\n' >> "$release/studypath-pm2.service"
else
  echo 'Memory controller unavailable; using PM2 max_memory_restart=160M without a cgroup memory cap.'
fi
systemd-analyze verify "$release/studypath-pm2.service"
legacy_active=0
legacy_enabled=0
if systemctl is-active --quiet "$legacy"; then legacy_active=1; fi
if systemctl is-enabled --quiet "$legacy"; then legacy_enabled=1; fi
was_active=0
was_enabled=0
if systemctl is-active --quiet "$service"; then was_active=1; fi
if systemctl is-enabled --quiet "$service"; then was_enabled=1; fi
had_unit=0
if [[ -f "$unit" ]]; then cp -p "$unit" "$release.previous-unit"; had_unit=1; fi
previous=$(readlink "$current" || true)
[[ "$previous" == "$base/releases/"* && -d "$previous" ]]
printf 'previous=%q\nwas_active=%q\nwas_enabled=%q\nlegacy_active=%q\nlegacy_enabled=%q\n' \
  "$previous" "$was_active" "$was_enabled" "$legacy_active" "$legacy_enabled" > "$release.deployment-state"
chmod 0600 "$release.deployment-state"
had_database=0
if [[ -f "$data_path" ]]; then had_database=1; fi
backup_path="$backups/$release_id.sqlite"
migration_path="$data/.migration-$release_id.sqlite"
database_swapped=0
start_attempted=0
changed=0

restore_database() {
  if (( had_database )); then
    cp -- "$backup_path" "$data_path.restore" &&
      chown studypath:studypath "$data_path.restore" &&
      chmod 0600 "$data_path.restore" &&
      rm -f -- "$data_path-wal" "$data_path-shm" &&
      mv -f -- "$data_path.restore" "$data_path"
  fi
}
rollback() {
  code=$?
  trap - EXIT
  if (( code != 0 && changed )); then
    set +e
    if ! systemctl stop "$service"; then
      echo 'ROLLBACK BLOCKED: cannot stop PM2 supervisor; database and release retained. Inspect manually.' >&2
      exit "$code"
    fi
    if (( database_swapped && ! start_attempted )); then
      restore_database || { echo 'ROLLBACK BLOCKED: database restore failed; no supervisor restarted.' >&2; exit "$code"; }
    fi
    rm -f -- "$migration_path" "$migration_path-wal" "$migration_path-shm"
    if (( was_enabled == 0 )); then systemctl disable "$service"; fi
    if [[ -n "$previous" ]]; then
      ln -s "$previous" "$base/.rollback-$release_id" &&
        mv -Tf "$base/.rollback-$release_id" "$current" || { echo 'ROLLBACK BLOCKED: release link restore failed.' >&2; exit "$code"; }
    else
      rm -f -- "$current"
    fi
    if (( had_unit )); then
      install -m 0644 "$release.previous-unit" "$unit" || { echo 'ROLLBACK BLOCKED: previous unit restore failed.' >&2; exit "$code"; }
    else
      rm -f -- "$unit" || exit "$code"
    fi
    systemctl daemon-reload || { echo 'ROLLBACK BLOCKED: daemon reload failed.' >&2; exit "$code"; }
    if (( was_enabled )); then systemctl enable "$service" || exit "$code"; fi
    if (( legacy_enabled )); then systemctl enable "$legacy" || exit "$code"; fi
    if (( was_active )); then systemctl start "$service" || { echo 'ROLLBACK FAILED: previous PM2 supervisor did not start.' >&2; exit "$code"; }; fi
    if (( legacy_active )); then systemctl start "$legacy" || { echo 'ROLLBACK FAILED: legacy supervisor did not start.' >&2; exit "$code"; }; fi
    if (( database_swapped && start_attempted )); then
      echo "Deployment failed after service start. Previous code restored; database and backup retained at $backup_path to avoid losing any new writes." >&2
    else
      echo "Deployment failed. Previous code and database restored where available; backup retained at $backup_path." >&2
    fi
  fi
  exit "$code"
}
trap rollback EXIT
changed=1
if (( was_active )); then systemctl stop "$service"; fi
if (( legacy_active )); then systemctl stop "$legacy"; fi
if (( had_database )); then
  runuser -u studypath -- env "${check_env[@]}" "$node" "$release/src/deploy-check.js" "$origin" backup "$backup_path"
  chmod 0600 "$backup_path"
  cp -- "$backup_path" "$migration_path"
  chown studypath:studypath "$migration_path"
fi
runuser -u studypath -- env HOME="$data/.home" DATABASE_PATH="$migration_path" NODE_OPTIONS=--max-old-space-size=128 "$node" "$release/src/migrate.js" --checkpoint
if [[ -s "$migration_path-wal" ]]; then
  echo "Migration database still has a nonempty WAL." >&2
  exit 1
fi
rm -f -- "$migration_path-wal" "$migration_path-shm"
database_swapped=1
rm -f -- "$data_path-wal" "$data_path-shm"
mv -f -- "$migration_path" "$data_path"
chown studypath:studypath "$data_path"
chmod 0600 "$data_path"
chown -R root:root "$release"
chmod -R a+rX,u+w,go-w "$release"
ln -s "$release" "$base/.current-$release_id"
mv -Tf "$base/.current-$release_id" "$current"
install -m 0644 "$release/studypath-pm2.service" "$unit"
systemctl daemon-reload
systemctl enable "$service"
systemctl disable "$legacy"
start_attempted=1
systemctl start "$service"
for attempt in {1..20}; do
  if systemctl is-active --quiet "$service" && curl -fsS --max-time 2 "http://127.0.0.1:$port/api/health" >/dev/null; then
    database_swapped=0
    changed=0
    printf '\nStudyPath release %s is healthy.\n' "$release_id"
    exit 0
  fi
  sleep 1
done
exit 1
