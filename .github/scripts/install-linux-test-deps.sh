#!/usr/bin/env bash
set -euo pipefail

# The Linux full suite exercises X11 input, screenshots and video output. Office fixtures are generated with ReportLab.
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
run_apt install --yes --no-install-recommends apparmor-profiles apparmor-utils bubblewrap xdotool imagemagick ffmpeg

# Ubuntu 24.04 ships this profile as an extra; newer Ubuntu releases
# install the package-provided profile directly under /etc/apparmor.d.
# Load only the restrictive Bubblewrap profile; never disable the kernel-wide
# unprivileged-userns restriction or grant arbitrary processes user namespaces.
readonly BWRAP_PROFILE_TARGET="${OPENBOT_APPARMOR_BWRAP_PROFILE_TARGET:-/etc/apparmor.d/bwrap-userns-restrict}"
bwrap_profile_source="${OPENBOT_APPARMOR_BWRAP_PROFILE_SOURCE:-}"
if [[ -z "$bwrap_profile_source" ]]; then
  for candidate in \
    /usr/share/apparmor/extra-profiles/bwrap-userns-restrict \
    "$BWRAP_PROFILE_TARGET"; do
    if [[ -s "$candidate" ]]; then
      bwrap_profile_source="$candidate"
      break
    fi
  done
fi

if [[ -z "$bwrap_profile_source" || ! -s "$bwrap_profile_source" ]]; then
  echo "ERROR: AppArmor's bwrap-userns-restrict profile is unavailable in supported Ubuntu package locations." >&2
  exit 1
fi

command -v apparmor_parser
if [[ "$bwrap_profile_source" != "$BWRAP_PROFILE_TARGET" ]]; then
  sudo install -m 0644 "$bwrap_profile_source" "$BWRAP_PROFILE_TARGET"
fi
sudo apparmor_parser -r "$BWRAP_PROFILE_TARGET"

apparmor_userns_restrict="$(sysctl -n kernel.apparmor_restrict_unprivileged_userns 2>/dev/null || echo unavailable)"
echo "AppArmor unprivileged user namespace restriction: $apparmor_userns_restrict (left unchanged)."

# A binary --version probe is not enough: execute a harmless command using
# the same mount/PID namespace shape as BotBoxManager before running tests.
bwrap_probe_root="$(mktemp -d)"
mkdir -p "$bwrap_probe_root/workspace" "$bwrap_probe_root/tmp"
bwrap_probe_output="$(
  bwrap \
    --ro-bind /usr /usr \
    --ro-bind /bin /bin \
    --ro-bind /lib /lib \
    --ro-bind /lib64 /lib64 \
    --ro-bind /etc /etc \
    --dev /dev \
    --tmpfs /tmp \
    --bind "$bwrap_probe_root/workspace" "$bwrap_probe_root/workspace" \
    --bind "$bwrap_probe_root/tmp" "$bwrap_probe_root/tmp" \
    --chdir "$bwrap_probe_root/workspace" \
    --unshare-pid \
    --die-with-parent \
    -- /bin/sh -c 'echo bwrap-userns-ok; pwd'
)"
echo "$bwrap_probe_output"
grep -Fxq "bwrap-userns-ok" <<<"$bwrap_probe_output"
test "$(echo "$bwrap_probe_output" | tail -n 1)" = "$bwrap_probe_root/workspace"
rm -rf "$bwrap_probe_root"

command -v xdotool
command -v import
command -v ffmpeg
command -v bwrap
