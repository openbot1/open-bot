#!/usr/bin/env bash
set -euo pipefail

# The Linux full suite exercises X11 input, screenshots and video output.
sudo apt-get update
sudo apt-get install --yes --no-install-recommends xdotool imagemagick ffmpeg

command -v xdotool
command -v import
command -v ffmpeg
