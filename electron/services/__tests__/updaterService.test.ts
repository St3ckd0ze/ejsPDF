import { describe, expect, it } from 'vitest';
import {
  buildMacSwapScript,
  findMacZipAsset,
  resolveMacAppBundlePath,
} from '../macUpdaterHelpers';
import { compareSemver } from '../versionUtils';

describe('versionUtils compareSemver', () => {
  it('vergleicht Semver-Strings mit und ohne führendes v korrekt', () => {
    expect(compareSemver('0.2.0', '0.1.0')).toBe(1);
    expect(compareSemver('v0.2.1', '0.2.0')).toBe(1);
    expect(compareSemver('1.0.0', '0.9.9')).toBe(1);
    expect(compareSemver('0.2.0', 'v0.2.0')).toBe(0);
    expect(compareSemver('0.1.0', '0.2.0')).toBe(-1);
  });
});

describe('macUpdaterHelpers', () => {
  it('ermittelt das Ziel-.app-Bundle auf macOS inkl. DMG-/AppTranslocation-Fallback', () => {
    expect(
      resolveMacAppBundlePath('/Applications/ejsPDF.app/Contents/MacOS/ejsPDF', '/Users/ejs'),
    ).toEqual({
      targetAppPath: '/Applications/ejsPDF.app',
      isTranslocatedOrReadOnlyVolume: false,
    });

    expect(
      resolveMacAppBundlePath(
        '/Users/ejs/Applications/ejsPDF.app/Contents/MacOS/ejsPDF',
        '/Users/ejs',
      ),
    ).toEqual({
      targetAppPath: '/Users/ejs/Applications/ejsPDF.app',
      isTranslocatedOrReadOnlyVolume: false,
    });

    expect(
      resolveMacAppBundlePath('/Volumes/ejsPDF/ejsPDF.app/Contents/MacOS/ejsPDF', '/Users/ejs'),
    ).toEqual({
      targetAppPath: '/Users/ejs/Applications/ejsPDF.app',
      isTranslocatedOrReadOnlyVolume: true,
    });

    expect(
      resolveMacAppBundlePath(
        '/private/var/folders/xx/T/AppTranslocation/123/d/ejsPDF.app/Contents/MacOS/ejsPDF',
        '/Users/ejs',
      ),
    ).toEqual({
      targetAppPath: '/Users/ejs/Applications/ejsPDF.app',
      isTranslocatedOrReadOnlyVolume: true,
    });

    expect(
      resolveMacAppBundlePath('/Users/thomas/repo/node_modules/electron/dist/Electron', '/Users/thomas'),
    ).toBeNull();
  });

  it('wählt das passende macOS-.zip-Asset statt .dmg oder .blockmap', () => {
    const assets = [
      {
        name: 'ejsPDF-mac-arm64.dmg',
        browser_download_url: 'https://example.com/ejsPDF-mac-arm64.dmg',
        size: 139000000,
      },
      {
        name: 'ejsPDF-mac-arm64.zip.blockmap',
        browser_download_url: 'https://example.com/ejsPDF-mac-arm64.zip.blockmap',
        size: 140000,
      },
      {
        name: 'ejsPDF-mac-arm64.zip',
        browser_download_url: 'https://example.com/ejsPDF-mac-arm64.zip',
        size: 133000000,
      },
    ];

    expect(findMacZipAsset(assets, 'arm64')).toEqual({
      name: 'ejsPDF-mac-arm64.zip',
      url: 'https://example.com/ejsPDF-mac-arm64.zip',
      size: 133000000,
    });
  });

  it('erzeugt ein macOS-Swap-Skript mit Warte-Schleife, Admin-/Home-Fallback, xattr und Neustart', () => {
    const script = buildMacSwapScript();
    expect(script).toContain('#!/bin/sh');
    expect(script).toContain('kill -0 "$PID"');
    expect(script).toContain('osascript');
    expect(script).toContain('with administrator privileges');
    expect(script).toContain('$HOME/Applications/ejsPDF.app');
    expect(script).toContain('xattr -cr');
    expect(script).toContain('open "$FINAL_TARGET"');
  });
});
