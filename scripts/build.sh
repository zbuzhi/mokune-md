#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname -s)" == Darwin ]] || { echo 'Native app build requires macOS.' >&2; exit 1; }
command -v node >/dev/null
xcrun --find swiftc >/dev/null
ARCH="${MOKUNE_ARCH:-$(uname -m)}"
case "$ARCH" in arm64|x86_64|universal) ;; *) echo 'MOKUNE_ARCH must be arm64, x86_64 or universal' >&2; exit 1 ;; esac
node scripts/fetch-sparkle.mjs
SPARKLE_VERSION=$(node -p 'JSON.parse(require("fs").readFileSync("legal/sparkle.json")).version')
SPARKLE_ROOT=".build/sparkle-$SPARKLE_VERSION"
node scripts/build-web.mjs
node scripts/third-party.mjs
node scripts/audit-bundle-licenses.mjs
bash scripts/build-icons.sh
FINAL_APP="dist/Mokune MD.app"
mkdir -p dist .build/module-cache
STAGING=$(mktemp -d 'dist/.mokune-build.XXXXXX')
APP="$STAGING/Mokune MD.app"
PUBLISHED=false
cleanup() {
  if [[ "$PUBLISHED" == false ]] && [[ -e "$STAGING/previous.app" || -L "$STAGING/previous.app" ]]; then
    if [[ -e "$FINAL_APP" ]]; then
      mv "$FINAL_APP" "$APP" || return 1
    fi
    mv "$STAGING/previous.app" "$FINAL_APP" || return 1
  fi
  rm -rf "$STAGING"
}
trap cleanup EXIT
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
MINIMUM_OS=$(node -p 'JSON.parse(require("fs").readFileSync("app.build.json")).minimumSystemVersion')
TARGETS=("$ARCH")
if [[ "$ARCH" == universal ]]; then TARGETS=(arm64 x86_64); fi
for TARGET in "${TARGETS[@]}"; do
  swiftc -swift-version 5 -O -target "$TARGET-apple-macosx$MINIMUM_OS" -module-cache-path .build/module-cache -framework AppKit -framework WebKit -framework UniformTypeIdentifiers -F "$SPARKLE_ROOT" -framework Sparkle -Xlinker -rpath -Xlinker @executable_path/../Frameworks src/native/*.swift -o "$STAGING/Mokune-$TARGET"
done
STAGED_BINARY="$APP/Contents/MacOS/Mokune"
if [[ "$ARCH" == universal ]]; then
  lipo -create "$STAGING/Mokune-arm64" "$STAGING/Mokune-x86_64" -output "$STAGED_BINARY"
  lipo "$STAGED_BINARY" -verify_arch arm64
  lipo "$STAGED_BINARY" -verify_arch x86_64
else
  cp "$STAGING/Mokune-$ARCH" "$STAGED_BINARY"
  lipo "$STAGED_BINARY" -verify_arch "$ARCH"
fi
chmod 755 "$STAGED_BINARY"
mkdir -p "$APP/Contents/Resources/web" "$APP/Contents/Resources/legal"
cp -R dist/web/. "$APP/Contents/Resources/web/"
cp THIRD_PARTY_NOTICES.md LICENSE NOTICE PRIVACY.md SOURCE_AVAILABILITY.md "$APP/Contents/Resources/"
cp legal/sbom.cdx.json legal/elk-source.json legal/elk-java-components.json legal/elk-java-build-inputs.md "$APP/Contents/Resources/legal/"
cp assets/icons/Mokune.icns "$APP/Contents/Resources/"
node scripts/write-app-plist.mjs "$APP/Contents/Info.plist"
bash scripts/build-glass-icons.sh "$APP"
bash scripts/verify-app-icon.sh "$APP"
mkdir -p "$APP/Contents/Frameworks"
ditto "$SPARKLE_ROOT/Sparkle.framework" "$APP/Contents/Frameworks/Sparkle.framework"
cp licenses/Sparkle-2.10.1.txt "$APP/Contents/Resources/"
# Keep Sparkle's signed helpers intact. Sign the enclosing framework, then the app.
codesign --force --sign - "$APP/Contents/Frameworks/Sparkle.framework"
codesign --force --sign - "$APP"
codesign --verify --deep --strict "$APP"
node scripts/build-manifest.mjs "$APP" "$ARCH" "$STAGING/build-manifest.json"
[[ ! -d dist/build-manifest.json ]] || { echo 'Invalid manifest destination.' >&2; exit 1; }
if [[ -e "$FINAL_APP" || -L "$FINAL_APP" ]]; then
  mv "$FINAL_APP" "$STAGING/previous.app"
fi
mv "$APP" "$FINAL_APP"
mv -f "$STAGING/build-manifest.json" dist/build-manifest.json
PUBLISHED=true
node scripts/prune-local-packages.mjs
echo "Built local ad-hoc app: $PWD/$FINAL_APP ($ARCH); not notarized or published."
