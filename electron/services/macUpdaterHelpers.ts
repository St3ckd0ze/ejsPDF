import * as path from 'node:path';

export interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
}

export interface MacAppBundleTarget {
  targetAppPath: string;
  isTranslocatedOrReadOnlyVolume: boolean;
}

export interface ResolvedMacZipAsset {
  url: string;
  size: number;
  name: string;
}

export function resolveMacAppBundlePath(
  execPath: string,
  homeDir: string,
): MacAppBundleTarget | null {
  if (!execPath) return null;
  const bundlePath = path.posix.resolve(execPath, '..', '..', '..');
  if (!bundlePath.toLowerCase().endsWith('.app')) {
    return null;
  }

  if (
    bundlePath.startsWith('/Volumes/') ||
    bundlePath.includes('/AppTranslocation/')
  ) {
    return {
      targetAppPath: path.posix.join(homeDir, 'Applications', 'ejsPDF.app'),
      isTranslocatedOrReadOnlyVolume: true,
    };
  }

  return {
    targetAppPath: bundlePath,
    isTranslocatedOrReadOnlyVolume: false,
  };
}

export function findMacZipAsset(
  assets: GitHubReleaseAsset[] | undefined,
  arch: string,
): ResolvedMacZipAsset | null {
  if (!Array.isArray(assets) || assets.length === 0) return null;

  const zipAssets = assets.filter((asset) => {
    const name = (asset.name ?? '').trim();
    const url = (asset.browser_download_url ?? '').trim();
    if (!name || !url) return false;
    const lower = name.toLowerCase();
    return lower.endsWith('.zip') && !lower.endsWith('.blockmap');
  });

  if (zipAssets.length === 0) return null;

  const archLower = arch.toLowerCase();
  const exactName = `ejspdf-mac-${archLower}.zip`;

  const exactMatch = zipAssets.find((a) => (a.name ?? '').toLowerCase() === exactName);
  const archMatch = zipAssets.find((a) => {
    const lower = (a.name ?? '').toLowerCase();
    return lower.includes('mac') && lower.includes(archLower);
  });
  const genericMatch = zipAssets.find((a) => /^ejsPDF-mac-.*\.zip$/i.test(a.name ?? ''));

  const chosen = exactMatch ?? archMatch ?? genericMatch;
  if (!chosen || !chosen.browser_download_url || !chosen.name) {
    return null;
  }

  return {
    url: chosen.browser_download_url,
    size: typeof chosen.size === 'number' && Number.isFinite(chosen.size) ? chosen.size : 0,
    name: chosen.name,
  };
}

export function buildMacSwapScript(): string {
  return `#!/bin/sh
set -u

PID="$1"
STAGED="$2"
TARGET="$3"
WORKDIR="$4"

# Warten bis die laufende ejsPDF-Instanz sauber beendet wurde (max. 25s)
i=0
while kill -0 "$PID" 2>/dev/null && [ "$i" -lt 125 ]; do
  sleep 0.2
  i=$((i + 1))
done

PARENT="$(dirname "$TARGET")"
BACKUP="\${TARGET}.ejspdf-backup"
FINAL_TARGET="$TARGET"

mkdir -p "$PARENT" 2>/dev/null || true

if [ -w "$PARENT" ] && { [ ! -e "$TARGET" ] || [ -w "$TARGET" ]; }; then
  rm -rf "$BACKUP"
  if [ -e "$TARGET" ]; then
    mv "$TARGET" "$BACKUP" || exit 1
  fi
  if mv "$STAGED" "$TARGET"; then
    rm -rf "$BACKUP"
  else
    [ -e "$BACKUP" ] && mv "$BACKUP" "$TARGET"
    exit 1
  fi
  xattr -cr "$TARGET" 2>/dev/null || true
else
  # Standard-Benutzer ohne Schreibrechte auf /Applications -> macOS Admin-Dialog, sonst ~/Applications
  if osascript - "$STAGED" "$TARGET" "$BACKUP" <<'APPLESCRIPT'
on run argv
  set stagedApp to item 1 of argv
  set targetApp to item 2 of argv
  set backupApp to item 3 of argv
  set cmd to "rm -rf " & quoted form of backupApp & " && (if [ -e " & quoted form of targetApp & " ]; then mv " & quoted form of targetApp & " " & quoted form of backupApp & "; fi) && (if mv " & quoted form of stagedApp & " " & quoted form of targetApp & "; then rm -rf " & quoted form of backupApp & "; else [ -e " & quoted form of backupApp & " ] && mv " & quoted form of backupApp & " " & quoted form of targetApp & "; exit 1; fi) && xattr -cr " & quoted form of targetApp & " 2>/dev/null || true && chmod -R a+rX " & quoted form of targetApp
  do shell script cmd with administrator privileges
end run
APPLESCRIPT
  then
    FINAL_TARGET="$TARGET"
  else
    FALLBACK="$HOME/Applications/ejsPDF.app"
    mkdir -p "$HOME/Applications"
    rm -rf "$FALLBACK"
    if mv "$STAGED" "$FALLBACK"; then
      xattr -cr "$FALLBACK" 2>/dev/null || true
      FINAL_TARGET="$FALLBACK"
    else
      exit 1
    fi
  fi
fi

rm -rf "$WORKDIR" 2>/dev/null || true
open "$FINAL_TARGET"
`;
}
