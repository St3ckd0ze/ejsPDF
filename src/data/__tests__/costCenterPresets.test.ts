import { describe, expect, it } from 'vitest';
import { COST_CENTER_PRESETS, suggestCostCenterForYear } from '../costCenterPresets';

describe('costCenterPresets', () => {
  it('enthält die 2026er und 2027er Kostenstellen-Vorlagen', () => {
    const for2026 = COST_CENTER_PRESETS.filter((p) => p.year === '2026');
    const for2027 = COST_CENTER_PRESETS.filter((p) => p.year === '2027');
    expect(for2026).toHaveLength(8);
    expect(for2027).toHaveLength(8);
  });

  it('passt 11706xxx automatisch auf 11707xxx für 2027 an', () => {
    expect(suggestCostCenterForYear('11706005', '2027')).toBe('11707005');
    expect(suggestCostCenterForYear('11706007', '2027')).toBe('11707007');
    expect(suggestCostCenterForYear('4387598', '2027')).toBe('4387598');
  });
});
