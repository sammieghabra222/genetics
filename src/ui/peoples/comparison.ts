import type { Peoples } from './data';

export interface Reference {
  k: number;
  left: number;
  right: number;
  gap: number;
  farther: number;
}

// Keep the decimal precision supplied by each panel when converting to percent.
function fstDigits(d: Peoples) {
  return d.kind === 'regional' ? 3 : d.kind === 'southern' ? 4 : 5;
}

export function fstPercent(d: Peoples, value: number): string {
  return value <= 0 ? '≈0%' : (value * 100).toFixed(fstDigits(d) - 2) + '%';
}

// Compare at the precision displayed, so rounded ties stay tied.
// Negative estimates count as zero, with the raw value on the pair page.
export function compareDistances(d: Peoples, i: number, j: number) {
  const digits = fstDigits(d);
  const scale = 10 ** digits;
  const units = (value: number) => Math.max(0, Math.round(value * scale));
  const distance = d.dist(i, j);
  const value = units(distance);
  let smaller = 0, equal = 0, larger = 0;
  for (let a = 0; a < d.pops.length; a++) {
    for (let b = a + 1; b < d.pops.length; b++) {
      const other = units(d.dist(a, b));
      if (other < value) smaller++;
      else if (other === value) equal++;
      else larger++;
    }
  }
  const references: Reference[] = [];
  d.pops.forEach((_, k) => {
    if (k === i || k === j) return;
    const left = d.dist(i, k), right = d.dist(j, k);
    references.push({ k, left, right, gap: Math.abs(units(left) - units(right)), farther: Math.max(units(left), units(right)) });
  });
  const nearby = (a: Reference, b: Reference) => a.farther - b.farther || a.k - b.k;
  references.sort(nearby);
  // Pick the nearest example in case of equal gaps, independent of pair order.
  const similar = [...references].sort((a, b) => a.gap - b.gap || nearby(a, b))[0];
  const contrast = [...references].sort((a, b) => b.gap - a.gap || nearby(a, b))[0];
  return { digits, distance, smaller, equal, larger, total: smaller + equal + larger, references, similar, contrast };
}
