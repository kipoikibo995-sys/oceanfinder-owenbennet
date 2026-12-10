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
# macOS: a real "OceanFinder" app (with the logo) in ~/Applications, so it shows in Launchpad and Spotlight, plus a
# shortcut on the Desktop. Made on this Mac, so macOS opens it without asking. Never stops the setup if a step fails.
mac_app() {
  local B="$HOME/Applications/OceanFinder.app" PNG="$APP/.claude-plugin/icon.png" SET
  mkdir -p "$B/Contents/MacOS" "$B/Contents/Resources" || return 0
  printf '#!/bin/bash\nexec /bin/bash "$HOME/.oceanfinder/app/bin/start.sh" >> "$HOME/.oceanfinder/setup.log" 2>&1\n' > "$B/Contents/MacOS/OceanFinder"
  chmod +x "$B/Contents/MacOS/OceanFinder"
  cat > "$B/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>OceanFinder</string>
<key>CFBundleDisplayName</key><string>OceanFinder</string>
<key>CFBundleIdentifier</key><string>com.oceanfinder.launcher</string>
<key>CFBundleExecutable</key><string>OceanFinder</string>
<key>CFBundleIconFile</key><string>icon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>LSUIElement</key><true/>
</dict></plist>
PLIST
  if [ -f "$PNG" ] && command -v sips >/dev/null 2>&1 && command -v iconutil >/dev/null 2>&1; then
    SET="$(mktemp -d)/icon.iconset"; mkdir -p "$SET"
    for s in 16 32 128 256 512; do
      sips -z $s $s "$PNG" --out "$SET/icon_${s}x${s}.png" >/dev/null 2>&1
      sips -z $((s * 2)) $((s * 2)) "$PNG" --out "$SET/icon_${s}x${s}@2x.png" >/dev/null 2>&1
    done
    iconutil -c icns "$SET" -o "$B/Contents/Resources/icon.icns" >/dev/null 2>&1
    rm -rf "$(dirname "$SET")"
  fi
  touch "$B"
  rm -f "$HOME/Desktop/OceanFinder.command" 2>/dev/null
  ln -sfn "$B" "$HOME/Desktop/OceanFinder" 2>/dev/null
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
