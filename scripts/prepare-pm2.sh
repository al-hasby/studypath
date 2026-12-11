#!/usr/bin/env bash
# Run only after review. Installs from a reviewed lockfile; starts no process.
set -Eeuo pipefail
umask 077
[[ $EUID -eq 0 ]] || { echo 'Run through sudo.' >&2; exit 1; }
base=/opt/studypath
node="$base/runtime/bin/node"
pnpm="$base/runtime/bin/pnpm"
source_dir=${1:?Usage: prepare-pm2.sh /path/to/reviewed/pm2-manifest-directory}
[[ -d "$source_dir" && ! -L "$source_dir" ]]
for file in package.json pnpm-lock.yaml; do
  [[ -f "$source_dir/$file" && ! -L "$source_dir/$file" ]]
done
. /etc/os-release
[[ ${ID:-} == debian && ${VERSION_ID:-} == 13 && $(dpkg --print-architecture) == arm64 ]]
[[ $("$node" --version) == v22.23.5 ]]
[[ $(env -i HOME=/nonexistent PATH="$base/runtime/bin:/usr/bin:/bin" "$pnpm" --version) == 10.28.2 ]]
"$node" -e '
  const manifest = require(process.argv[1]);
  if (manifest.dependencies?.pm2 !== "7.1.2" || Object.keys(manifest.dependencies).length !== 1 || manifest.scripts) {
    throw new Error("Expected reviewed PM2-only manifest without lifecycle scripts.");
  }
' "$source_dir/package.json"
id studypath >/dev/null
[[ $(id -gn studypath) == studypath ]]
[[ $(getent passwd studypath | cut -d: -f7) == /usr/sbin/nologin ]]
[[ ! -L "$base" && ! -L "$base/runtime" && ! -e "$base/runtime/pm2" && ! -L "$base/runtime/pm2" ]]
exec 9>/run/lock/studypath-deploy.lock
flock -n 9
tmp=$(mktemp -d "$base/runtime/.pm2-install.XXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
install -o studypath -g studypath -m 0600 "$source_dir/package.json" "$source_dir/pnpm-lock.yaml" "$tmp/"
chown studypath:studypath "$tmp"
install -d -o studypath -g studypath -m 0700 "$tmp/.home"
runuser -u studypath -- env -i HOME="$tmp/.home" PATH="$base/runtime/bin:/usr/bin:/bin" \
  NODE_OPTIONS=--max-old-space-size=128 "$pnpm" --dir "$tmp" install \
  --prod --frozen-lockfile --ignore-scripts --verify-store-integrity \
  --store-dir "$tmp/.store" --registry=https://registry.npmjs.org
cmp -s "$source_dir/pnpm-lock.yaml" "$tmp/pnpm-lock.yaml"
[[ $("$node" -p 'require(process.argv[1]).version' "$tmp/node_modules/pm2/package.json") == 7.1.2 ]]
"$node" --check "$tmp/node_modules/pm2/bin/pm2-runtime"
chown -R root:root "$tmp"
chmod -R u+rwX,go+rX,go-w "$tmp"
chmod 0755 "$tmp"
mv -T -- "$tmp" "$base/runtime/pm2"
trap - EXIT
printf 'PM2 7.1.2 installed with locked integrity in root-owned runtime. No process started.\n'
