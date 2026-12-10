#!/usr/bin/env bash
set -euo pipefail

dist_dir="${1:?Provide a path to the verified build}"
key_file="${2:?Provide a path to the SFTP private key}"
node "${BASH_SOURCE[0]%/*}/verify-production-boundary.mjs" "$dist_dir" --allow-legacy-marker
deploy_host=77.91.79.89
site=https://drift-game.liteobsidian.ru
umask 077
temp_dir="$(mktemp -d)"
trap 'rm -rf "$temp_dir"' EXIT

# Publish the worker and all fingerprinted assets before switching the entry page.
test -s "$dist_dir/index.html"
test -s "$dist_dir/asset-worker.js"
shopt -s nullglob
assets=("$dist_dir"/assets/*)
root_files=(asset-worker.js)
for name in ASSET-CREDITS.txt Rubik-OFL.txt dependency-licenses.md delivery-drift.svg SHA256SUMS; do
  if [[ -s "$dist_dir/$name" ]]; then root_files+=("$name"); fi
done
if (( ${#assets[@]} == 0 )); then
  echo "No Vite assets in $dist_dir." >&2
  exit 1
fi
for asset in "${assets[@]}"; do
  if [[ ! -s "$asset" || ! -f "$asset" || ! "${asset##*/}" =~ ^[a-zA-Z0-9._-]+-[a-zA-Z0-9_-]{8}\.[a-zA-Z0-9]+$ ]]; then
    echo "Expected a fingerprinted Vite asset: $asset" >&2
    exit 1
  fi
done

cat > "$temp_dir/known_hosts" <<'HOST_KEY'
77.91.79.89 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGSTevbhYvJwU14G8b71DE1Th992kQ1cdl9I2USp8p8e
HOST_KEY

# Stage every file before renaming it into place. Publish the index last.
# Older hashed assets stay reachable for any clients that still have old HTML.
{
  printf '%s\n' 'cd /public' '-mkdir assets'
  for asset in "${assets[@]}"; do
    name="${asset##*/}"
    printf 'put "%s" "assets/.%s.upload"\n' "$asset" "$name"
    printf 'rename "assets/.%s.upload" "assets/%s"\n' "$name" "$name"
  done
  for name in "${root_files[@]}"; do
    printf 'put "%s/%s" ".%s.upload"\n' "$dist_dir" "$name" "$name"
    printf 'rename ".%s.upload" "%s"\n' "$name" "$name"
  done
  printf 'put "%s/index.html" ".index.html.upload"\n' "$dist_dir"
  printf '%s\n' 'rename ".index.html.upload" index.html'
} > "$temp_dir/upload.sftp"

sftp -b "$temp_dir/upload.sftp" -P 22 \
  -oBatchMode=yes -oConnectTimeout=10 -oIdentitiesOnly=yes \
  -oHostKeyAlgorithms=ssh-ed25519 -oStrictHostKeyChecking=yes \
  -oUserKnownHostsFile="$temp_dir/known_hosts" -oGlobalKnownHostsFile=/dev/null \
  -i "$key_file" "drift-game-deploy@$deploy_host"

verify_file() {
  local file="$1" url="$2" served="$temp_dir/served-${1##*/}"
  curl -fsS --compressed --connect-timeout 10 --retry 3 --retry-max-time 150 --max-time 90 "$url" -o "$served"
  if ! cmp -s "$file" "$served"; then
    echo "HTTPS response for $url differs from this build." >&2
    exit 1
  fi
  printf 'Verified %s\n' "$url"
}

verify_file "$dist_dir/index.html" "$site/"
for name in "${root_files[@]}"; do verify_file "$dist_dir/$name" "$site/$name"; done
pending=()
wait_pending() {
  local pid
  for pid in "${pending[@]}"; do wait "$pid"; done
  pending=()
}
for asset in "${assets[@]}"; do
  verify_file "$asset" "$site/assets/${asset##*/}" &
  pending+=("$!")
  if (( ${#pending[@]} == 4 )); then wait_pending; fi
done
wait_pending
