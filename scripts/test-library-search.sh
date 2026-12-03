#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build/module-cache
swiftc -module-cache-path .build/module-cache src/native/WorkspaceDirectory.swift src/native/WorkspaceSearchPattern.swift src/native/WorkspaceSearchLibrary.swift tests/library-search/main.swift -o .build/test-library-search
.build/test-library-search
