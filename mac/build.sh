#!/bin/bash
# Builds "Orologio di Onda.app" in out/, on a Mac: mac/build.sh <version> <font.woff2>
set -euo pipefail
cd "$(dirname "$0")"
app="out/Orologio di Onda.app/Contents"
rm -rf out && mkdir -p "$app/MacOS" "$app/Resources" out/icon.iconset
swiftc -O -swift-version 5 -target arm64-apple-macos13.3 main.swift -o "$app/MacOS/OrologioOnda"
sed "s/VERSION/$1/" Info.plist > "$app/Info.plist"
cp clock.html "$app/Resources/"
cp "$2" "$app/Resources/font.woff2"
for side in 16 32 128 256 512; do
  sips -z $side $side ../public/icon-512.png --out "out/icon.iconset/icon_${side}x$side.png" > /dev/null
done
iconutil -c icns out/icon.iconset -o "$app/Resources/icon.icns"
rm -r out/icon.iconset
# Signed by nobody in particular: enough for the Mac to run it, not for it to know who made it.
codesign --force --sign - "out/Orologio di Onda.app"
codesign --verify --strict "out/Orologio di Onda.app"
ditto -c -k --keepParent "out/Orologio di Onda.app" out/OrologioOnda.zip
