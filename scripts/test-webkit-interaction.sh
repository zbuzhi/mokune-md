#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build/module-cache output/assets
cp tests/fixtures/assets/preview.svg output/assets/preview.svg
swiftc -swift-version 5 -module-cache-path .build/module-cache -framework AppKit -framework WebKit tests/webkit-interaction/*.swift -o .build/webkit-interaction-tests
click="${MOKUNE_QA_CANDIDATE_CLICK:-0}"
if [[ "$click" != 1 && "$click" != multi ]]; then
  exec .build/webkit-interaction-tests
fi

fixture=$(mktemp -d "$PWD/.build/pinyin-click.XXXXXX")
trap 'rm -rf "$fixture"' EXIT
app="$fixture/Pinyin Acceptance.app"
mkdir -p "$app/Contents/MacOS"
cp .build/webkit-interaction-tests "$app/Contents/MacOS/Probe"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.mokune.qa.candidate</string>
<key>CFBundleName</key><string>Pinyin Acceptance</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleExecutable</key><string>Probe</string>
</dict></plist>
PLIST
codesign --force --sign - "$app"
echo '请在「拼音候选点选验收」窗口中输入 nihao，用鼠标点击「你好」。'
count=10
if [[ "${MOKUNE_QA_CANCEL:-0}" == 1 ]]; then
  echo '待标题变为「取消验收」后，输入 ni，按 Esc 取消。'
  count=15
fi
open -n -W --stdout "$fixture/output" --stderr "$fixture/errors" \
  --env MOKUNE_QA_MULTI_CLICK="$click" \
  --env MOKUNE_QA_CANCEL="${MOKUNE_QA_CANCEL:-0}" \
  --env MOKUNE_QA_CURRENT_PINYIN="${MOKUNE_QA_CURRENT_PINYIN:-0}" \
  --env MOKUNE_QA_CANDIDATE_CLICK=1 --env MOKUNE_QA_ROOT="$PWD" "$app"
cat "$fixture/output" "$fixture/errors"
grep -Fxq "Native Pinyin candidate click checks passed: $count" "$fixture/output"
