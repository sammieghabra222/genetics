// Geometry of one skein: yarn wound round a pinched capsule. Units: 1 = one million letters of height.
import type { Chromosome } from '../types';

export const R = 11;           // chromatid radius
export const YARN = 3.3;       // yarn radius
const PITCH = 5.9;             // spacing between neighbouring turns
export const HALF_W = 29;      // half width of the finished pair
const TAIL = 0.06;             // share of samples used by the loose end

export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export interface Coil {
  n: number; nCoil: number;    // samples in total / on the coil (the rest is the loose tail)
  ax: Float32Array; ay: Float32Array; rad: Float32Array; ang: Float32Array; // axis x, axis y, winding radius, winding angle
  s: Float32Array;             // position along the chromosome 0..1 (tail: >1)
  su: Float32Array;            // same, but constant over the visible front of each turn: bands read as clean stripes
  along: Float32Array;         // yarn length in yarn radii
  tx: Float32Array; ty: Float32Array; // loose tail offsets from the tip
}

export const heightOf = (c: Chromosome) => c.length / 1e6;

/** side: 1 = the chromatid we unravel (has the tail), -1 = its sister. */
export function buildCoil(c: Chromosome, side: 1 | -1, minSamples: number, perTurn: number): Coil {
  const H = heightOf(c), cen = H / 2 - (c.centromere[0] + c.centromere[1]) / 2e6;
  const rc = Math.min(R, H * 0.3);
  const radius = (y: number) => {
    const e = Math.min(H / 2 - y, y + H / 2);
    const cap = e < rc ? Math.sqrt(Math.max(0, 1 - (1 - e / rc) ** 2)) : 1;
    return Math.max(YARN * 0.3, R * cap * (1 - 0.44 * Math.exp(-(((y - cen) / (R * 0.62)) ** 2))));
  };
  const axis = (y: number) => {
    const d = Math.abs(y - cen);
    return side * (R * 0.63 + R * 0.56 * smooth(0, R * 1.25, d) + 5.5 * Math.pow(d / 125, 1.4));
  };
  // arc length along the profile, so turns stay evenly packed over the rounded ends
  const M = 1600, acc = new Float64Array(M + 1);
  const Y = (i: number) => { const t = i / M; return H / 2 - H * (0.5 - 0.5 * Math.cos(Math.PI * t)); };
  for (let i = 1; i <= M; i++) acc[i] = acc[i - 1] + Math.hypot(Y(i) - Y(i - 1), radius(Y(i)) - radius(Y(i - 1)));
  const L = acc[M], turns = L / PITCH;
  const nCoil = Math.max(minSamples, Math.ceil(turns * perTurn));
  const nTail = side === 1 ? Math.max(14, Math.round(nCoil * TAIL)) : 0;
  const n = nCoil + nTail;
  const f = () => new Float32Array(n);
  const o: Coil = { n, nCoil, ax: f(), ay: f(), rad: f(), ang: f(), s: f(), su: f(), along: f(), tx: f(), ty: f() };
  let j = 0, len = 0;
  for (let i = 0; i < n; i++) {
    if (i < nCoil) {
      const t = i / (nCoil - 1), a = t * L;
      while (j < M - 1 && acc[j + 1] < a) j++;
      const y = Y(j + clamp((a - acc[j]) / Math.max(1e-9, acc[j + 1] - acc[j])));
      o.ay[i] = y; o.ax[i] = axis(y); o.rad[i] = radius(y);
      o.ang[i] = Math.PI / 2 - side * 2 * Math.PI * turns * (t - 1);
      o.s[i] = clamp(0.5 - y / H);
      if (i) len += Math.hypot(o.rad[i] * (o.ang[i] - o.ang[i - 1]), PITCH * turns / nCoil);
    } else {
      const q = (i - nCoil + 1) / nTail, k = nCoil - 1;
      o.ax[i] = o.ax[k]; o.ay[i] = o.ay[k]; o.rad[i] = o.rad[k] * (1 - q); o.ang[i] = o.ang[k];
      o.tx[i] = 24 * q - 1.2 * Math.sin(q * 6); o.ty[i] = -5.5 * (1 - Math.cos(q * 4.6));
      o.s[i] = 1 + q; len += 30 / nTail;
    }
    o.along[i] = len / YARN;
  }
  // colour of a turn = the band at the middle of its front; it changes round the back
  for (let i = 0; i < n; i++) {
    if (i >= nCoil) { o.su[i] = 1; continue; }
    const turn = Math.round((o.ang[i] - Math.PI / 2) / (2 * Math.PI)), k = clamp((1 - (side * turn) / turns) * (nCoil - 1), 0, nCoil - 1);
    o.su[i] = o.s[Math.round(k)];
  }
  return o;
}
