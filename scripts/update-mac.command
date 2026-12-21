#!/bin/sh
set -euo pipefail

echo "=== ejsPDF macOS Updater (ohne Browser-Quarantäne) ==="

ARCH="$(uname -m)"
if [ "$ARCH" = "arm64" ]; then
  ASSET="ejsPDF-mac-arm64.zip"
else
  ASSET="ejsPDF-mac-x64.zip"
fi

URL="https://github.com/St3ckd0ze/ejsPDF/releases/latest/download/${ASSET}"
WORKDIR="$(mktemp -d /tmp/ejspdf-update-XXXXXX)"
ZIP_PATH="${WORKDIR}/${ASSET}"
STAGE_DIR="${WORKDIR}/stage"

cleanup() {
  rm -rf "$WORKDIR"
}
trap cleanup EXIT

echo "-> Beende laufende ejsPDF-Instanz..."
killall ejsPDF 2>/dev/null || true
sleep 1

echo "-> Lade ${ASSET} direkt von GitHub..."
curl -fSL --progress-bar -o "$ZIP_PATH" "$URL"

echo "-> Entpacke mit ditto..."
mkdir -p "$STAGE_DIR"
ditto -xk "$ZIP_PATH" "$STAGE_DIR"

STAGED_APP="${STAGE_DIR}/ejsPDF.app"
if [ ! -d "$STAGED_APP" ]; then
  echo "Fehler: ejsPDF.app wurde im Archiv nicht gefunden."
  exit 1
fi

xattr -cr "$STAGED_APP" 2>/dev/null || true

if [ -w "/Applications" ] && { [ ! -e "/Applications/ejsPDF.app" ] || [ -w "/Applications/ejsPDF.app" ]; }; then
  TARGET="/Applications/ejsPDF.app"
else
  mkdir -p "$HOME/Applications"
  TARGET="$HOME/Applications/ejsPDF.app"
fi

echo "-> Installiere nach ${TARGET}..."
rm -rf "$TARGET"
mv "$STAGED_APP" "$TARGET"
xattr -cr "$TARGET" 2>/dev/null || true

echo "-> Fertig! Starte ejsPDF..."
open "$TARGET"
