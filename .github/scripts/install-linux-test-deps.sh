#!/usr/bin/env bash
set -euo pipefail

# The Linux full suite exercises real X11 input, screenshots and video output.
# Install only the host tools directly named by the failing integration tests.
sudo apt-get update
sudo apt-get install --yes --no-install-recommends xdotool imagemagick ffmpeg

# Fail early with a clear setup error if the runner image changes.
command -v xdotool
command -v import
command -v ffmpeg
