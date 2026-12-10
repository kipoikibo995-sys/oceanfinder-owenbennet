#!/bin/bash
# OceanFinder problem report (macOS / Linux): writes OceanFinder-problem-report.txt on your Desktop.
# Use it when the office does not open; inside the office, press "Problem?" instead.
NODE="$(ls -d "$HOME"/.oceanfinder/node-*/bin/node 2>/dev/null | tail -1)"
[ -x "$NODE" ] || NODE="$(command -v node)"
[ -x "$NODE" ] || { echo "  Node.js was not found: the setup did not get that far. Send a screenshot of the setup window instead."; exit 1; }
export PATH="$(dirname "$NODE"):$HOME/.local/bin:$PATH"
"$NODE" "$(cd "$(dirname "$0")" && pwd)/diagnose.js"
