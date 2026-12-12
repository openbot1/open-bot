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
  mapfile -t microsoft_sources < <(
    find /etc/apt/sources.list.d -maxdepth 1 -type f \\
      \\( -iname '*microsoft*.list' -o -iname '*microsoft*.sources' \\) -print
  )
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

if (("${#disabled_source_paths[@]}" > 0)); then
  echo "Temporarily disabled dedicated Microsoft apt source(s); restoring them on exit."
fi

sudo apt-get update
sudo apt-get install --yes --no-install-recommends bubblewrap xdotool imagemagick ffmpeg libreoffice-writer

command -v bwrap
command -v xdotool
command -v import
command -v ffmpeg
command -v soffice
