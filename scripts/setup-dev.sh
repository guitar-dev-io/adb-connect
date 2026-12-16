#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

echo "Bootstrap: install root dependencies"
npm install

echo "Build core and the VS Code extension"
npm run build

echo "Done. Open the repo in VS Code and launch extensions/vscode in an Extension Development Host."
