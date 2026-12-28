#!/bin/zsh
# Builds Eiderdown.app. No Xcode project.
#   ./build.sh          build into build/ and run the checks
#   ./build.sh install  the same, then install in ~/Applications and start it
set -e
cd "${0:a:h}"
VERSION=$(<VERSION)
SIGN=${EIDERDOWN_SIGN:--}  # ad hoc unless a code-signing identity is named
APP=$PWD/build/Eiderdown.app
EXT=$APP/Contents/PlugIns/EiderdownQuickLook.appex
OS=14.0
SPARKLE=2.10.1
SPARKLE_SHA256=1a856d2a9edb8e628de88121d7be04cf0e2167f8641650b78fca00b14244cf27
# public half of the EdDSA key that signs updates (Tuck's too); the private half stays in the release Mac's keychain
SPARKLE_KEY=VVO1Zog4lXRIJHnrTrgTSM64fNzeDbpacTxqhLxY564=
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" "$EXT/Contents/MacOS"

[ -d web/node_modules ] || (cd web && npm ci --ignore-scripts --no-fund --no-audit)
if [ ! -f vendor/LICENSE ]; then  # pinned to one release and checked against its published SHA-256
  mkdir -p vendor
  [ -f vendor/Sparkle.tar.xz ] || curl -fsSL -o vendor/Sparkle.tar.xz "https://github.com/sparkle-project/Sparkle/releases/download/$SPARKLE/Sparkle-$SPARKLE.tar.xz"
  echo "$SPARKLE_SHA256  vendor/Sparkle.tar.xz" | shasum -a 256 -c --quiet
  tar -xf vendor/Sparkle.tar.xz -C vendor Sparkle.framework bin LICENSE
fi
flags=(-O -parse-as-library -swift-version 5 -target "$(uname -m)-apple-macosx$OS")
pids=()
(cd web && node build.mjs && node test.mjs && node ../format/check.mjs) & pids+=$!
swiftc $flags -module-name Eiderdown app/{App,Export,Files,Graph,Index,Library,Menu,Selftest,Settings,Sidebar,Web}.swift -F vendor -framework Sparkle -Xlinker -rpath -Xlinker @executable_path/../Frameworks -o "$APP/Contents/MacOS/Eiderdown" & pids+=$!
swiftc $flags -module-name EiderdownQuickLook -application-extension app/{QuickLook,Web}.swift -Xlinker -e -Xlinker _NSExtensionMain -o "$EXT/Contents/MacOS/EiderdownQuickLook" & pids+=$!
if [ ! -f build/Eiderdown.icns ] || [ res/icon.svg -nt build/Eiderdown.icns ]; then
  (S=build/Eiderdown.iconset; mkdir -p $S; sips -s format png res/icon.svg --out build/icon.png >/dev/null
   # no 16 and 32: macOS puts a grey frame around pictures that small, but scales the large ones down without one
   for s in 128 256 512; do sips -z $s $s build/icon.png --out $S/icon_${s}x$s.png; sips -z $((s * 2)) $((s * 2)) build/icon.png --out $S/icon_${s}x$s@2x.png; done >/dev/null
   iconutil -c icns $S -o build/Eiderdown.icns) & pids+=$!
fi
for p in $pids; do wait $p; done
cp -R web/dist "$APP/Contents/Resources/web"
cp build/Eiderdown.icns res/Welcome.md res/eiderdown "$APP/Contents/Resources/"
{ echo "Sparkle\n"; cat vendor/LICENSE; } >> "$APP/Contents/Resources/web/licenses.txt"
FW=$APP/Contents/Frameworks/Sparkle.framework
mkdir -p "$APP/Contents/Frameworks"
ditto vendor/Sparkle.framework "$FW"
rm -rf "$FW"/{,Versions/B/}{Headers,PrivateHeaders,Modules}  # only needed to compile
# only release.sh names a feed: a copy you build yourself neither looks for updates nor gets replaced by one
FEED=${EIDERDOWN_FEED:+"<key>SUFeedURL</key><string>$EIDERDOWN_FEED</string><key>SUPublicEDKey</key><string>$SPARKLE_KEY</string><key>SUEnableAutomaticChecks</key><true/><key>SUAutomaticallyUpdate</key><true/>"}

plist() { print -r -- '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict>'"<key>CFBundleShortVersionString</key><string>$VERSION</string><key>CFBundleVersion</key><string>$VERSION</string><key>LSMinimumSystemVersion</key><string>$OS</string><key>CFBundleInfoDictionaryVersion</key><string>6.0</string>$1</dict></plist>" | plutil -convert xml1 - -o "$2"; }
MD='<string>net.daringfireball.markdown</string>' OWN='<string>com.isoglu.eiderdown.document</string>'
plist "<key>CFBundleIdentifier</key><string>com.isoglu.eiderdown</string><key>CFBundleName</key><string>Eiderdown</string><key>CFBundleExecutable</key><string>Eiderdown</string>
<key>CFBundleIconFile</key><string>Eiderdown</string><key>CFBundlePackageType</key><string>APPL</string><key>NSPrincipalClass</key><string>NSApplication</string><key>NSHighResolutionCapable</key><true/>
<key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>$FEED
<key>CFBundleURLTypes</key><array><dict><key>CFBundleURLName</key><string>Eiderdown</string><key>CFBundleURLSchemes</key><array><string>eiderdown</string></array></dict></array>
<key>CFBundleDocumentTypes</key><array>
<dict><key>CFBundleTypeName</key><string>TextBundle</string><key>CFBundleTypeRole</key><string>Editor</string><key>LSHandlerRank</key><string>Alternate</string><key>LSItemContentTypes</key><array><string>org.textbundle.package</string></array></dict>
<dict><key>CFBundleTypeName</key><string>Markdown</string><key>CFBundleTypeRole</key><string>Editor</string><key>LSHandlerRank</key><string>Default</string><key>LSItemContentTypes</key><array>$MD</array><key>NSDocumentClass</key><string>Document</string></dict>
<dict><key>CFBundleTypeName</key><string>Eiderdown</string><key>CFBundleTypeRole</key><string>Editor</string><key>LSHandlerRank</key><string>Owner</string><key>LSItemContentTypes</key><array>$OWN</array><key>NSDocumentClass</key><string>Document</string></dict>
<dict><key>CFBundleTypeName</key><string>Plain text</string><key>CFBundleTypeRole</key><string>Editor</string><key>LSHandlerRank</key><string>None</string><key>LSItemContentTypes</key><array><string>public.plain-text</string></array><key>NSDocumentClass</key><string>Document</string></dict>
<dict><key>CFBundleTypeName</key><string>Folder</string><key>CFBundleTypeRole</key><string>Viewer</string><key>LSHandlerRank</key><string>None</string><key>LSItemContentTypes</key><array><string>public.folder</string></array></dict></array>
<key>UTExportedTypeDeclarations</key><array><dict><key>UTTypeIdentifier</key>$OWN<key>UTTypeDescription</key><string>Eiderdown document</string><key>UTTypeConformsTo</key><array><string>public.plain-text</string></array><key>UTTypeTagSpecification</key><dict><key>public.filename-extension</key><array><string>eider</string></array></dict></dict></array>
<key>UTImportedTypeDeclarations</key><array><dict><key>UTTypeIdentifier</key><string>org.textbundle.package</string><key>UTTypeDescription</key><string>TextBundle</string><key>UTTypeConformsTo</key><array><string>com.apple.package</string></array><key>UTTypeTagSpecification</key><dict><key>public.filename-extension</key><array><string>textbundle</string></array></dict></dict><dict><key>UTTypeIdentifier</key>$MD<key>UTTypeDescription</key><string>Markdown</string><key>UTTypeConformsTo</key><array><string>public.plain-text</string></array><key>UTTypeTagSpecification</key><dict><key>public.filename-extension</key><array><string>md</string><string>markdown</string><string>mdown</string><string>mkd</string><string>mdx</string></array></dict></dict></array>" "$APP/Contents/Info.plist"
plist "<key>CFBundleIdentifier</key><string>com.isoglu.eiderdown.quicklook</string><key>CFBundleName</key><string>EiderdownQuickLook</string><key>CFBundleDisplayName</key><string>Eiderdown</string><key>CFBundleExecutable</key><string>EiderdownQuickLook</string><key>CFBundlePackageType</key><string>XPC!</string>
<key>NSExtension</key><dict><key>NSExtensionPointIdentifier</key><string>com.apple.quicklook.preview</string><key>NSExtensionPrincipalClass</key><string>PreviewController</string>
<key>NSExtensionAttributes</key><dict><key>QLSupportedContentTypes</key><array>$MD$OWN</array><key>QLSupportsSearchableItems</key><false/></dict></dict>" "$EXT/Contents/Info.plist"

codesign --force -s "$SIGN" --options runtime --entitlements res/QuickLook.entitlements "$EXT"
# the hardened runtime only loads a framework signed by the same Apple team, which takes a Developer ID
[[ $SIGN == "Developer ID"* ]] && RUN=(--options runtime --timestamp) || RUN=()
for code in "$FW"/Versions/B/{XPCServices/*.xpc,Autoupdate,Updater.app} "$FW" "$APP"; do codesign --force --preserve-metadata=entitlements -s "$SIGN" $RUN "$code"; done
codesign --verify --deep --strict "$APP"
OUT=$(mktemp -d)
cp -R test/notes "$OUT/live" # the live test writes into its notes
mkdir "$OUT/own-page"; cp format/example.eider "$OUT/own-page"
"$APP/Contents/MacOS/Eiderdown" --selftest "$OUT" --js test/live.js "$OUT/live/All.md" & live=$!
"$APP/Contents/MacOS/Eiderdown" --selftest "$OUT/own-page" --js test/eider.js "$OUT/own-page/example.eider" & own=$!
"$APP/Contents/MacOS/Eiderdown" --selftest "$OUT" "$APP/Contents/Resources/Welcome.md" test/notes/All.md format/example.eider
wait $live; wait $own
[ "$1" = install ] || { echo "built: $APP"; exit 0; }

INSTALLED=~/Applications/Eiderdown.app
# the app in place goes to the Trash, never rm
if [ -e "$INSTALLED" ]; then
  osascript -e 'quit app id "com.isoglu.eiderdown"' 2>/dev/null || true
  mv "$INSTALLED" ~/.Trash/"Eiderdown $(date +%Y%m%d-%H%M%S).app"
fi
ditto "$APP" "$INSTALLED"
open "$INSTALLED"
echo "installed: $INSTALLED"
