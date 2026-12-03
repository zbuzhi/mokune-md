#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build/module-cache
swiftc -swift-version 5 -module-cache-path .build/module-cache -framework AppKit src/native/SpellingIntegration.swift tests/spelling-native/main.swift -o .build/test-spelling-native
.build/test-spelling-native
