#!/usr/bin/env bash
set -euo pipefail

# The Linux full suite exercises X11 input, screenshots, video output and office-document conversion.
# GitHub-hosted Ubuntu images may include a separate Microsoft package feed that is unrelated
# to these Ubuntu packages and can intermittently return HTTP 403. Hide only that dedicated
# source during this install, then restore it even when apt-get fails or the script is interrupted.
disabled_source_paths=()
backup_source_paths=()
backup_dir="$(mktemp -d)"

restore_apt_sources() {
  local index
  for ((index=${#disabled_source_paths[@]} - 1; index >= 0; index--)); do
    if [[ -f "${backup_source_paths[$index]}" ]]; then
      sudo mv "${backup_source_paths[$index]}" "${disabled_source_paths[$index]}"
    fi
  done
  rmdir "$backup_dir" 2>/dev/null || true
}
trap restore_apt_sources EXIT

if [[ -d /etc/apt/sources.list.d ]]; then
  mapfile -t microsoft_sources < <(find /etc/apt/sources.list.d -maxdepth 1 -type f -iname '*microsoft*' -print)
  source_index=0
  for source_file in "${microsoft_sources[@]}"; do
    if grep -Fq 'packages.microsoft.com' "$source_file"; then
      backup_file="$backup_dir/$source_index-$(basename "$source_file")"
      sudo mv "$source_file" "$backup_file"
      disabled_source_paths+=("$source_file")
      backup_source_paths+=("$backup_file")
      source_index=$((source_index + 1))
    fi
  done
fi

if [[ ${#disabled_source_paths[@]} -gt 0 ]]; then
  echo "Temporarily disabled dedicated Microsoft apt source(s); restoring them on exit."
fi

# Bound each apt invocation and retry once. Acquire retries handle transient mirrors;
# the outer timeout also bounds DNS stalls, lock waits and hangs outside apt's fetch layer.
readonly APT_COMMAND_TIMEOUT_SECONDS=600
readonly APT_MAX_ATTEMPTS=2
readonly APT_RETRY_DELAY_SECONDS=10
APT_OPTIONS=(
  -o Acquire::Retries=3
  -o Acquire::http::Timeout=30
  -o Acquire::https::Timeout=30
  -o DPkg::Lock::Timeout=120
)

run_apt() {
  local attempt=1
  local status=0
  while (( attempt <= APT_MAX_ATTEMPTS )); do
    echo "Running apt-get $* (attempt $attempt/$APT_MAX_ATTEMPTS, timeout ${APT_COMMAND_TIMEOUT_SECONDS}s)."
    if timeout --signal=TERM --kill-after=30s "${APT_COMMAND_TIMEOUT_SECONDS}s" \
      sudo apt-get "${APT_OPTIONS[@]}" "$@"; then
      return 0
    else
      status=$?
    fi

    if (( attempt >= APT_MAX_ATTEMPTS )); then
      echo "apt-get $* failed after $attempt bounded attempt(s) (exit $status)." >&2
      return "$status"
    fi

    echo "apt-get $* failed (exit $status); retrying after ${APT_RETRY_DELAY_SECONDS}s." >&2
    sleep "$((APT_RETRY_DELAY_SECONDS * attempt))"
    attempt=$((attempt + 1))
  done
}

run_apt update
run_apt install --yes --no-install-recommends bubblewrap xdotool imagemagick ffmpeg libreoffice-writer

command -v xdotool
command -v import
command -v ffmpeg
command -v soffice
command -v bwrap
