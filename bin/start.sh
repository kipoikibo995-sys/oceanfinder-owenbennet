#!/bin/bash
# OceanFinder launcher (macOS / Linux). Run via "START (Mac).command".
# Gets a private Node.js and Claude Code if missing, then hands over to launch.js.
set -e
NODE_VERSION=v22.14.0
HOME2="$HOME/.oceanfinder"
APP_SRC="$(cd "$(dirname "$0")/.." && pwd)"
APP="$HOME2/app"
NODE_DIR="$HOME2/node-$NODE_VERSION"
mkdir -p "$HOME2"
say() { printf "  %s\n" "$1"; }
printf "\n  OCEANFINDER - your AI KDP research team\n\n"

if [ ! -x "$NODE_DIR/bin/node" ]; then
  say "Downloading the runtime (one time, ~40 MB)..."
  case "$(uname -s)-$(uname -m)" in
    Darwin-arm64) P=darwin-arm64 ;; Darwin-*) P=darwin-x64 ;; Linux-aarch64) P=linux-arm64 ;; *) P=linux-x64 ;;
  esac
  curl -fsSL "https://nodejs.org/dist/$NODE_VERSION/node-$NODE_VERSION-$P.tar.gz" -o "$HOME2/node.tgz"
  tar -xzf "$HOME2/node.tgz" -C "$HOME2" && mv "$HOME2/node-$NODE_VERSION-$P" "$NODE_DIR" && rm "$HOME2/node.tgz"
fi
export PATH="$NODE_DIR/bin:$HOME/.local/bin:$PATH"

if ! command -v claude >/dev/null 2>&1; then
  say "Installing Claude Code (official installer)..."
  curl -fsSL https://claude.ai/install.sh | bash
fi

# stop a previous OceanFinder office (so the new version starts fresh)
pkill -f '[.]oceanfinder/app/office/dist/server/index.js' 2>/dev/null || true

# keep the app in a fixed place (the zip can be deleted afterwards); keep installed tools between updates
if [ "$APP_SRC" != "$APP" ]; then
  mkdir -p "$APP"
  for d in "$APP_SRC"/* "$APP_SRC"/.claude-plugin; do
    n="$(basename "$d")"
    if [ "$n" = engine ] || [ "$n" = office ]; then mkdir -p "$APP/$n"; (cd "$d" && tar cf - --exclude=node_modules .) | (cd "$APP/$n" && tar xf -)
    else rm -rf "$APP/$n"; cp -R "$d" "$APP/$n"; fi
  done
fi
# macOS: NO app and NO double-click script. Both ways we tried (an app whose program is a shell script, then an
# AppleScript applet) were stopped by macOS with "A script was blocked because it contains malware": an unsigned
# launcher that starts a downloader script looks like malware to it. Until the launcher is signed with an Apple
# Developer ID, the Mac way is Terminal. Here: remove what the earlier versions made, and leave a plain web
# shortcut on the Desktop (not a script) that opens the office while it is running.
mac_app() {
  rm -rf "$HOME/Applications/OceanFinder.app" 2>/dev/null
  rm -f "$HOME/Desktop/OceanFinder" "$HOME/Desktop/OceanFinder.command" 2>/dev/null
  rm -f "$HOME/Desktop/OceanFinder office.webloc" 2>/dev/null
  cat > "$HOME/Desktop/OceanFinder.webloc" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>URL</key><string>http://localhost:4849</string></dict></plist>
PLIST
  # The office starts by itself each time the customer logs in to the Mac (a LaunchAgent: macOS's own way to start
  # a program at login), so the Desktop shortcut above always opens a running office and Terminal is only needed
  # once, for the install. It is NOT loaded now (this script is the one running); macOS loads it at the next login.
  # To stop it: delete ~/Library/LaunchAgents/com.oceanfinder.office.plist
  mkdir -p "$HOME/Library/LaunchAgents" || return 0
  cat > "$HOME/Library/LaunchAgents/com.oceanfinder.office.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>com.oceanfinder.office</string>
<key>ProgramArguments</key><array><string>/bin/bash</string><string>$HOME/.oceanfinder/app/bin/start.sh</string></array>
<key>EnvironmentVariables</key><dict>
<key>OCEANFINDER_NO_BROWSER</key><string>1</string>
<key>OCEANFINDER_AUTOSTART</key><string>1</string>
<key>HOME</key><string>$HOME</string>
<key>PATH</key><string>$HOME/.local/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
</dict>
<key>RunAtLoad</key><true/>
<key>AbandonProcessGroup</key><true/>
<key>StandardOutPath</key><string>$HOME/.oceanfinder/autostart.log</string>
<key>StandardErrorPath</key><string>$HOME/.oceanfinder/autostart.log</string>
</dict></plist>
PLIST
  return 0
}
if [ "$(uname -s)" = Darwin ]; then mac_app >/dev/null 2>&1 || true; fi
# friendly progress (the noisy tool output goes to ~/.oceanfinder/setup.log)
clear 2>/dev/null || true; printf "\n  \033[1;33mOCEANFINDER\033[0m - your KDP niche research team is moving in\n\n"
node "$APP/bin/launch.js" 2>>"$HOME2/setup.log" | while IFS= read -r line; do
  case "$line" in
    "@@ done|"*) t="${line#@@ done|}"; printf "\r\033[K  \033[1;32m✓ %s\033[0m\n  You can close this window.\n" "${t%%|*}" ;;
    "@@ error|"*) t="${line#@@ error|}"; printf "\r\033[K  \033[1;31m✗ %s\033[0m\n  %s\n" "${t%%|*}" "${t#*|}" ;;
    "@@ "*) r="${line#@@ }"; p="${r%%|*}"; r="${r#*|}"; printf "\r\033[K  [%3s%%] %s  \033[2m%s\033[0m" "$p" "${r%%|*}" "${r#*|}" ;;
    *) echo "$line" >> "$HOME2/setup.log" ;;
  esac
done
