#!/usr/bin/env bash
set -euo pipefail

# The Linux full suite exercises X11 input, screenshots, video output and office-document conversion.
sudo apt-get update
sudo apt-get install --yes --no-install-recommends bubblewrap xdotool imagemagick ffmpeg libreoffice-writer

command -v bwrap
command -v xdotool
command -v import
command -v ffmpeg
command -v soffice
