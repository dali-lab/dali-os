#!/usr/bin/env bash
# Builds the zip to share: dist/ems-extension-<version>.zip
# Only ships what the extension loads: no docs, tests, dist or dotfiles.
set -euo pipefail
cd "$(dirname "$0")"

version=$(node -p "require('./manifest.json').version")
out="dist/ems-extension-${version}.zip"

rm -rf dist && mkdir -p dist
zip -qr "$out" manifest.json background.js content.js popup.html popup.js lib icons -x '.*' -x '__MACOSX/*'

echo "$out"
unzip -l "$out"
