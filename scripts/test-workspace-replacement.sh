#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build/module-cache
swiftc -swift-version 5 -module-cache-path .build/module-cache src/native/FileStore.swift src/native/WorkspaceDirectory.swift src/native/WorkspaceIndex.swift src/native/WorkspaceSearchPattern.swift src/native/WorkspaceReplacement.swift tests/workspace-replacement/main.swift -o .build/test-workspace-replacement
.build/test-workspace-replacement
