export function compareSemver(a: string, b: string): number {
  const parse = (raw: string): number[] =>
    raw
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((part) => {
        const num = Number.parseInt(part.replace(/[^\d]/g, ''), 10);
        return Number.isFinite(num) ? num : 0;
      });

  const pa = parse(a);
  const pb = parse(b);
  const maxLen = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < maxLen; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}
