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
  local exit_status=$?
  local restore_failed=0
  local index

  # Cleanup must attempt every restore even when one sudo mv fails under set -e.
  trap - EXIT
  set +e
  for ((index=${#disabled_source_paths[@]} - 1; index >= 0; index--)); do
    if [[ -f "${backup_source_paths[$index]}" ]]; then
      if ! sudo mv "${backup_source_paths[$index]}" "${disabled_source_paths[$index]}"; then
        echo "ERROR: could not restore apt source ${disabled_source_paths[$index]}." >&2
        restore_failed=1
      fi
    fi
  done

  if [[ "$restore_failed" -eq 0 ]]; then
    rmdir "$backup_dir" 2>/dev/null || true
  else
    echo "ERROR: apt source backup retained at $backup_dir; restore it manually." >&2
    # A successful install must not hide a failed source restoration.
    if [[ "$exit_status" -eq 0 ]]; then exit_status=1; fi
  fi

  exit "$exit_status"
}
trap restore_apt_sources EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

source_list_dir="${OPENBOT_APT_SOURCE_LIST_DIR:-/etc/apt/sources.list.d}"
if [[ -d "$source_list_dir" ]]; then
  mapfile -t microsoft_sources < <(find "$source_list_dir" -maxdepth 1 -type f -iname '*microsoft*' -print | sort)
  source_index=0
  for source_file in "${microsoft_sources[@]}"; do
    if grep -Fq 'packages.microsoft.com' "$source_file"; then
      backup_file="$backup_dir/$source_index-$(basename "$source_file")"
      # Register the restore pair before moving the source: EXIT may run after any command.
      disabled_source_paths+=("$source_file")
      backup_source_paths+=("$backup_file")
      sudo mv "$source_file" "$backup_file"
      source_index=$((source_index + 1))
    fi
  done
fi

if [[ ${#disabled_source_paths[@]} -gt 0 ]]; then
  echo "Temporarily disabled dedicated Microsoft apt source(s); restoring them on exit."
fi

sudo apt-get update
sudo apt-get install --yes --no-install-recommends bubblewrap xdotool imagemagick ffmpeg libreoffice-writer

command -v xdotool
command -v import
command -v ffmpeg
command -v soffice
command -v bwrap
