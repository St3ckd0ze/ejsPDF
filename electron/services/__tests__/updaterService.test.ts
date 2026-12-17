import { describe, expect, it } from 'vitest';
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
