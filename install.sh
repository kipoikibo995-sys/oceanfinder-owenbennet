#!/bin/bash
# OceanFinder: one-line install for macOS / Linux. Paste this in Terminal:
#   curl -fsSL https://raw.githubusercontent.com/kipoikibo995-sys/oceanfinder-owenbennet/claude/oceanfinder-plugin/install.sh | bash
# It downloads OceanFinder, then runs the same setup as "START (Mac).command" (no zip to unpack, no "unidentified
# developer" prompt). Nothing is installed outside your home folder.
set -e
REPO=kipoikibo995-sys/oceanfinder-owenbennet
BRANCH=claude/oceanfinder-plugin
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
printf "\n  Downloading OceanFinder...\n"
curl -fsSL "https://codeload.github.com/$REPO/tar.gz/refs/heads/$BRANCH" | tar -xz -C "$TMP"
SRC="$(find "$TMP" -mindepth 1 -maxdepth 1 -type d | head -1)"
[ -f "$SRC/bin/start.sh" ] || { echo "  The download is incomplete. Check your internet connection and try again."; exit 1; }
bash "$SRC/bin/start.sh" </dev/null
