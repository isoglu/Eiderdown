#!/bin/zsh
# Makes a release of the version in VERSION: dist/Eiderdown-<version>.dmg for people, plus Eiderdown-<version>.zip and
# appcast.xml for Sparkle, then asks before publishing them as a GitHub release.
# Needs the public repository $REPO and Sparkle's private EdDSA key in this Mac's keychain.
# shortcut: not notarized, so the first start needs "Open Anyway"; with a Developer ID, set EIDERDOWN_SIGN and add notarytool and stapler here
set -e
cd "${0:a:h}"
REPO=${EIDERDOWN_REPO:-isoglu/Eiderdown}
V=$(<VERSION)
[ -z "$(git status --porcelain)" ] || { echo "commit your changes first"; exit 1; }
! git rev-parse -q --verify "refs/tags/v$V" >/dev/null || { echo "v$V is already tagged: raise VERSION first"; exit 1; }

EIDERDOWN_FEED=${EIDERDOWN_FEED:-https://github.com/$REPO/releases/latest/download/appcast.xml} ./build.sh
TMP=$(mktemp -d)
mkdir -p dist "$TMP/dmg"
ditto -c -k --keepParent build/Eiderdown.app "dist/Eiderdown-$V.zip"
ditto build/Eiderdown.app "$TMP/dmg/Eiderdown.app"
ln -s /Applications "$TMP/dmg/Applications"
hdiutil create -quiet -volname Eiderdown -srcfolder "$TMP/dmg" -ov -format UDZO "dist/Eiderdown-$V.dmg"

# Sparkle reads the newest release's appcast.xml; it names the zip, and the EdDSA signature proves we made it
SIG=$(vendor/bin/sign_update "dist/Eiderdown-$V.zip")
cat > dist/appcast.xml <<EOF
<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
  <channel>
    <title>Eiderdown</title>
    <item>
      <title>Eiderdown $V</title>
      <pubDate>$(LC_ALL=C date -u "+%a, %d %b %Y %H:%M:%S +0000")</pubDate>
      <sparkle:version>$V</sparkle:version>
      <sparkle:shortVersionString>$V</sparkle:shortVersionString>
      <sparkle:minimumSystemVersion>$(plutil -extract LSMinimumSystemVersion raw build/Eiderdown.app/Contents/Info.plist)</sparkle:minimumSystemVersion>
      <sparkle:releaseNotesLink>https://github.com/$REPO/releases/tag/v$V</sparkle:releaseNotesLink>
      <enclosure url="https://github.com/$REPO/releases/download/v$V/Eiderdown-$V.zip" $SIG type="application/octet-stream"/>
    </item>
  </channel>
</rss>
EOF
echo "built: dist/Eiderdown-$V.dmg, dist/Eiderdown-$V.zip, dist/appcast.xml"

read -r "ok?Publish v$V to github.com/$REPO? [y/N] " || true
[ "$ok" = y ] || { echo "not published"; exit 0; }
git push -q origin HEAD  # the release tag goes on GitHub's main, so it must hold what was just built
gh release create "v$V" "dist/Eiderdown-$V.dmg" "dist/Eiderdown-$V.zip" dist/appcast.xml --repo "$REPO" --title "Eiderdown $V" --generate-notes
