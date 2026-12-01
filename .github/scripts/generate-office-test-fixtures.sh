#!/usr/bin/env bash
set -euo pipefail

# The office-document tests consume generated fixtures from tests/fixtures.
# The generator needs LibreOffice plus isolated Python libraries.
sudo apt-get update
sudo apt-get install --yes --no-install-recommends libreoffice-writer

venv="${RUNNER_TEMP:-/tmp}/open-bot-office-fixtures"
python -m venv "$venv"
"$venv/bin/python" -m pip install --disable-pip-version-check --no-cache-dir \
  "openpyxl==3.1.5" \
  "Pillow==11.0.0" \
  "pikepdf==9.5.2" \
  "msoffcrypto-tool==5.4.2"

"$venv/bin/python" tests/fixtures/gen-office-v087.py

for fixture in \
  read-file-v087-sample.docx \
  read-file-v087-sample.pdf \
  read-file-v087-sample.xlsx \
  read-file-v087-scanned.pdf \
  read-file-v087-corrupt.pdf \
  read-file-v087-corrupt.docx \
  read-file-v087-corrupt.xlsx \
  read-file-v087-encrypted.pdf \
  read-file-v087-encrypted.docx \
  read-file-v087-encrypted.xlsx
do
  test -s "tests/fixtures/$fixture" || {
    printf 'Missing generated office fixture: %s\n' "$fixture" >&2
    exit 1
  }
done
