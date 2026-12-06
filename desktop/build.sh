#!/bin/bash
# Builds "Trader Workstation.app" into trader-workstation/dist. Run again after changing any page file.
set -euo pipefail
cd "$(dirname "$0")/.."
APP="dist/Trader Workstation.app"
TMP="desktop/.build"
rm -rf "$APP" "$TMP"; mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/web" "$TMP"

echo "→ copying pages"
cp index.html app.js pulse.html pulse.js theme.css tron.css nav.js session.js simple.js helper.js broker.js broker-ui.js robinhood-ui.js quant.html quant.js terminal.html terminal.js autopilot.js feeds.js live.js ledger.js book.html book.js trading.html trading.js agents.js agents-ui.js research.js memory.js targets.json serve.js "$APP/Contents/Resources/web/"

echo "→ compiling app"
NODE="$(command -v node || true)"
sed "s#__BUILD_NODE__#${NODE}#" desktop/main.swift > "$TMP/main.swift"
swiftc -O -swift-version 5 "$TMP/main.swift" -o "$APP/Contents/MacOS/TraderWorkstation" \
  -framework Cocoa -framework WebKit -framework UserNotifications

echo "→ drawing icon"
swift desktop/icon.swift "$TMP/icon.png"
mkdir -p "$TMP/AppIcon.iconset"
for s in 16 32 128 256 512; do
  sips -z $s $s "$TMP/icon.png" --out "$TMP/AppIcon.iconset/icon_${s}x${s}.png" >/dev/null
  sips -z $((s*2)) $((s*2)) "$TMP/icon.png" --out "$TMP/AppIcon.iconset/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$TMP/AppIcon.iconset" -o "$APP/Contents/Resources/AppIcon.icns"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Trader Workstation</string>
  <key>CFBundleDisplayName</key><string>Trader Workstation</string>
  <key>CFBundleIdentifier</key><string>local.traderworkstation.app</string>
  <key>CFBundleExecutable</key><string>TraderWorkstation</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.finance</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSPrincipalClass</key><string>NSApplication</string>
  <key>NSHumanReadableCopyright</key><string>Paper trading only. Not financial advice.</string>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST

echo "→ signing (ad-hoc, for this Mac)"
codesign --force --deep -s - "$APP" >/dev/null
rm -rf "$TMP"
echo "✓ built $APP"
