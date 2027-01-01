#!/bin/bash
# Build and pack a zip that Decky can install (Developer > Install plugin from ZIP file).
set -euo pipefail
cd "$(dirname "$0")"
npm run --silent build
name=skydeck; tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/$name/dist" out
cp main.py hand.py plugin.json package.json LICENSE README.md "$tmp/$name/"
cp dist/index.js "$tmp/$name/dist/"
cp node_modules/@fontsource/smiley-sans/LICENSE "$tmp/$name/LICENSE-SmileySans"
rm -f "out/$name.zip"
(cd "$tmp" && python3 -m zipfile -c "$OLDPWD/out/$name.zip" "$name")
python3 -m zipfile -l "out/$name.zip"
