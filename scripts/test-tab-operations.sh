#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build/module-cache
swiftc -swift-version 5 -module-cache-path .build/module-cache src/native/FileStore.swift src/native/SessionArchive.swift src/native/DiskMergeSnapshot.swift src/native/DocumentSession.swift src/native/TabOperations.swift tests/tab-operations/main.swift -o .build/test-tab-operations
.build/test-tab-operations
