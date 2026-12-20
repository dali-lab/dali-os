#!/usr/bin/env bash
# Builds the zip to share: dist/ems-extension-<version>.zip
# Only ships what the extension loads: no docs, tests, dist or dotfiles.
# --store builds the Chrome Web Store zip: production DALI OS only, no staging or localhost access.
set -euo pipefail
cd "$(dirname "$0")"

store=false
[[ "${1:-}" == "--store" ]] && store=true

version=$(node -p "require('./manifest.json').version")
suffix=$($store && echo "-store" || echo "")
out="dist/ems-extension-${version}${suffix}.zip"

rm -rf dist && mkdir -p dist/build
cp -R manifest.json background.js content.js popup.html popup.js lib icons dist/build/

if $store; then
  node -e '
    const fs = require("fs");
    const p = "dist/build/manifest.json";
    const m = JSON.parse(fs.readFileSync(p, "utf8"));
    m.host_permissions = m.host_permissions.filter((h) => !/localhost|os-staging\./.test(h));
    fs.writeFileSync(p, JSON.stringify(m, null, 2) + "\n");
  '
fi

(cd dist/build && zip -qr "../$(basename "$out")" . -x '.*' -x '__MACOSX/*')
rm -rf dist/build

echo "$out"
unzip -l "$out"
