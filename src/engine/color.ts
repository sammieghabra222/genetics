// Colour helpers. Everything is display sRGB (0..1); blending happens in OKLab so ramps stay clean.
import type { Chromosome, ChromId, Stain } from '../types';

export type RGB = [number, number, number];
export const CHROM_IDS: ChromId[] = [...Array.from({ length: 22 }, (_, i) => String(i + 1)), 'X', 'Y'];

export const hex = (h: string): RGB => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255) as RGB;
export const css = (c: RGB) => '#' + c.map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');
const toLin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toS = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

export function toLab([r, g, b]: RGB): RGB {
  const R = toLin(r), G = toLin(g), B = toLin(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function labLin([L, a, b]: RGB): RGB {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
export const fromLab = (lab: RGB): RGB => labLin(lab).map(v => toS(Math.min(1, Math.max(0, v)))) as RGB;
export function oklch(L: number, C: number, hDeg: number): RGB {
  const h = (hDeg * Math.PI) / 180;
  for (let c = C; c > 0; c -= 0.004) {
    const lin = labLin([L, c * Math.cos(h), c * Math.sin(h)]);
    if (lin.every(v => v >= -0.0005 && v <= 1.0005)) return lin.map(v => toS(Math.min(1, Math.max(0, v)))) as RGB;
  }
  return [L, L, L];
}
export function mix(a: RGB, b: RGB, t: number): RGB {
  const A = toLab(a), B = toLab(b);
  return fromLab([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]);
}
export function deepen(c: RGB, dL: number, kC = 1): RGB {
  const l = toLab(c);
  return fromLab([l[0] + dL, l[1] * kC, l[2] * kC]);
}

// Dye: hue runs round the wheel; yellows and greens are naturally lighter than blues.
function dye(id: ChromId): { L: number; C: number; h: number } {
  const i = Math.max(0, CHROM_IDS.indexOf(id));
  const h = (28 + i * 15) % 360;
  return { L: 0.69 + 0.075 * Math.cos(((h - 95) * Math.PI) / 180), C: h > 140 && h < 215 ? 0.135 : 0.17, h };
}
export function dyeRGB(id: ChromId): RGB { const d = dye(id); return oklch(d.L, d.C, d.h); }
/** Hex dye colour of a chromosome. */
export const chromColor = (id: ChromId): string => css(dyeRGB(id));

const STAIN: Record<Stain, [dL: number, kC: number]> = {
  gneg: [0.075, 0.8], gpos25: [0.03, 0.95], gpos50: [-0.02, 1], gpos75: [-0.075, 1.05], gpos100: [-0.13, 1.05],
  acen: [-0.16, 1], gvar: [-0.07, 0.8], stalk: [0.06, 0.5],
};
export const BAND_W = 2048;
export function bandTexture(chroms: Chromosome[]): Uint8Array {
  const out = new Uint8Array(BAND_W * chroms.length * 4);
  chroms.forEach((c, row) => {
    const d = dye(c.id);
    const cols = Object.fromEntries(Object.entries(STAIN).map(([k, [dl, kc]]) => [k, oklch(d.L + dl, d.C * kc, d.h + dl * (d.h > 25 && d.h < 125 ? 150 : -40))]));
    let b = 0;
    for (let x = 0; x < BAND_W; x++) {
      const bp = ((x + 0.5) / BAND_W) * c.length;
      while (b < c.bands.length - 1 && c.bands[b][1] < bp) b++;
      const col = cols[c.bands[b]?.[3] ?? 'gneg'];
      const o = (row * BAND_W + x) * 4;
      for (let k = 0; k < 3; k++) out[o + k] = Math.round(col[k] * 255);
      out[o + 3] = 255;
    }
  });
  return out;
}

export const GROUND = { all: hex('#C9D3F7'), chromosome: hex('#FFC9B8'), thread: hex('#F7E08A'), gene: hex('#A9E0CC'), letters: hex('#2B1744') };
export const INK = hex('#2B1744');
export const BASE_COLORS: RGB[] = ['#FF6B4A', '#4C7DFF', '#3DBE8B', '#FFC93C', '#B9B2C6'].map(hex); // A C G T N
export const GENE_COLORS: RGB[] = ['#FF6B4A', '#4C7DFF', '#8B5CF6', '#16A394', '#F2559B', '#FF9417', '#3F6BD8', '#C2418F', '#2FA864', '#6B46D6'].map(hex);
