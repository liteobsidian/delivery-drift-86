#!/usr/bin/env bash
set -euo pipefail

dist_dir="${1:?Provide a path to the verified build}"
key_file="${2:?Provide a path to the SFTP private key}"
# Resolve both arguments before changing directory so CDPATH cannot redirect a relative build.
if [[ $dist_dir != /* ]]; then dist_dir="$PWD/$dist_dir"; fi
if [[ $key_file != /* ]]; then key_file="$PWD/$key_file"; fi
node "${BASH_SOURCE[0]%/*}/verify-production-boundary.mjs" "$dist_dir" --allow-legacy-marker
deploy_host=77.91.79.89
site=https://drift-game.liteobsidian.ru
umask 077
export LC_ALL=C

# Keep local directory names out of the SFTP command language.
cd -- "$dist_dir"
temp_dir="$(mktemp -d)"
trap 'rm -rf "$temp_dir"' EXIT

shopt -s nullglob dotglob
assets=(assets/*)
root_files=(asset-worker.js)
for name in ASSET-CREDITS.txt Rubik-OFL.txt dependency-licenses.md delivery-drift.svg; do
  if [[ -s "$name" ]]; then root_files+=("$name"); fi
done
for name in index.html "${root_files[@]}"; do
  if [[ ! -f "$name" || ! -s "$name" ]]; then
    echo "Expected a nonempty production file: $name" >&2
    exit 1
  fi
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

# Stage and rename each file in its own directory. Keep older assets for old HTML.
publish() {
  local file staged
  {
    echo 'cd /public'
    if [[ $1 == assets/* ]]; then echo '-mkdir assets'; fi
    for file in "$@"; do
      staged=".${file##*/}.upload"
      if [[ $file == assets/* ]]; then staged="assets/$staged"; fi
      printf 'put "%s" "%s"\n' "$file" "$staged"
      printf 'rename "%s" "%s"\n' "$staged" "$file"
    done
  } > "$temp_dir/upload.sftp"

  sftp -b "$temp_dir/upload.sftp" -P 22 -F /dev/null \
    -oBatchMode=yes -oConnectTimeout=10 -oIdentitiesOnly=yes \
    -oHostKeyAlgorithms=ssh-ed25519 -oStrictHostKeyChecking=yes \
    -oUserKnownHostsFile="$temp_dir/known_hosts" -oGlobalKnownHostsFile=/dev/null \
    -i "$key_file" "drift-game-deploy@$deploy_host"
}

https=(-q -sS --compressed --header 'Cache-Control: no-cache' --connect-timeout 10 --max-time 90)
retry=(--retry 3 --retry-max-time 150)
mkdir -p "$temp_dir/served/assets"
declare -A verified=()

# One curl per phase reuses connections and keeps up to eight downloads in flight.
# Parallel transfers finish out of order. Check each result against its own input.
verify_files() {
  local mode="$1" file path i status result
  shift
  local -a files=("$@") requests=()
  for file in "$@"; do
    path="$file"
    if [[ $file == index.html ]]; then path=""; fi
    requests+=(--url "$site/$path" --output "$temp_dir/served/$file")
  done
  # A retry pending after the last parallel transfer can stall curl on CI.
  # Collect every result first, then retry only the failed URLs individually.
  curl "${https[@]}" --parallel --parallel-max 8 \
    --write-out '%{urlnum} %{response_code} %{exitcode}\n' "${requests[@]}" > "$temp_dir/results" || {
      # Transport failures have their own exitcode row. Missing rows fail below.
      [[ -s "$temp_dir/results" ]] || return 1
    }
  while read -r i status result; do
    file="${files[i]}"
    unset 'files[i]'
    if [[ $result != 0 || $status =~ ^(408|429|500|502|503|504)$ ]]; then
      path="$file"
      if [[ $file == index.html ]]; then path=""; fi
      status="$(curl "${https[@]}" --retry 2 --retry-max-time 150 --write-out '%{response_code}' \
        --output "$temp_dir/served/$file" "$site/$path")"
      result=0
    fi
    if [[ $result == 0 && $status == 200 ]] && cmp -s "$file" "$temp_dir/served/$file"; then
      verified["$file"]=1
    elif [[ $mode == probe && $result == 0 && $status =~ ^(200|404|410)$ ]]; then
      echo "Will repair $file"
    else
      echo "HTTPS verification failed for $file (HTTP $status, curl $result)." >&2
      exit 1
    fi
  done < "$temp_dir/results"
  if (( ${#files[@]} )); then
    echo "Incomplete HTTPS verification." >&2
    exit 1
  fi
}

# Older artifacts without SHA256SUMS always take the full upload path.
candidates=()
if [[ -e SHA256SUMS ]]; then
  # Require exact coverage of the files we publish, including optional legacy roots.
  sha256sum -- "${assets[@]}" | sort > "$temp_dir/assets"
  { cat "$temp_dir/assets"; sha256sum -- "${root_files[@]}" index.html; } | sort > "$temp_dir/expected"
  sort SHA256SUMS > "$temp_dir/release"
  if ! cmp -s "$temp_dir/expected" "$temp_dir/release"; then
    echo "SHA256SUMS does not match the verified build." >&2
    exit 1
  fi
  root_files+=(SHA256SUMS)

  # The public manifest is only a hint. Intersect complete digest/path lines with
  # the local allowlist so remote input can never introduce paths into a batch.
  status="$(curl "${https[@]}" "${retry[@]}" --max-filesize 1048576 --write-out '%{response_code}' \
    --output "$temp_dir/live" "$site/SHA256SUMS")"
  case "$status" in
    200)
      sort -u "$temp_dir/live" > "$temp_dir/live.sorted"
      comm -12 "$temp_dir/assets" "$temp_dir/live.sorted" > "$temp_dir/matches"
      while read -r _ file; do candidates+=("$file"); done < "$temp_dir/matches"
      ;;
    404|410) echo "No live manifest. Uploading all assets." ;;
    *) echo "Cannot read live manifest (HTTP $status)." >&2; exit 1 ;;
  esac
fi

if (( ${#candidates[@]} )); then verify_files probe "${candidates[@]}"; fi
uploads=()
for asset in "${assets[@]}"; do
  if [[ -z ${verified[$asset]:-} ]]; then uploads+=("$asset"); fi
done
printf 'Reusing %d verified assets, uploading %d.\n' "${#verified[@]}" "${#uploads[@]}"
if (( ${#uploads[@]} )); then
  publish "${uploads[@]}"
  verify_files required "${uploads[@]}"
fi

# Only switch the entry page once all assets and the worker are publicly readable.
publish "${root_files[@]}"
verify_files required "${root_files[@]}"
publish index.html
verify_files required index.html
printf 'Verified %d files over HTTPS.\n' "${#verified[@]}"
