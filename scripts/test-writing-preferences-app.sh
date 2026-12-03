#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
MOKUNE_QA_DRIVER=tests/writing-preferences-app/driver.swift bash scripts/test-search-app.sh
