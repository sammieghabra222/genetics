// The 3D engine. World units are CSS pixels, origin in the middle of the uncovered area, y up.
// All base-pair maths happens here in doubles; the GPU only ever sees positions relative to the view.
//
// Depth is ONE number, `d`:  0 grid of skeins, 1 one coiled chromosome, 2 whole thread, >2 zoom: span = length * e^(-4(d-2)).
import '@fontsource/bagel-fat-one/latin-400.css';
import '@fontsource-variable/figtree';
import { ColorManagement, LinearSRGBColorSpace, Scene, Camera, WebGLRenderer } from 'three';
import type { Base, ChromId, Engine, EngineData, Gene, GeneModel, Level, Pin, View } from '../types';
import { BASE_COLORS, GENE_COLORS, GROUND, INK, bandTexture, chromColor, css, deepen, hex, mix, toLab, type RGB } from './color';
import { HALF_W, R as SK_R, YARN, buildCoil, clamp, heightOf, lerp, smooth, type Coil } from './skein';
import { Yarn, bandsTex, letterAtlas, makeBeads, makeGround, makePins, makeSleeves, shared, xfTex } from './gfx';
import { Labels, injectCSS } from './labels';

export { chromColor };
export interface EngineOptions { quality?: 'high' | 'low' | 'auto'; }

const TAU = Math.PI * 2;
const COMP: Record<string, Base> = { A: 'T', T: 'A', C: 'G', G: 'C', N: 'N' };
const BI: Record<string, number> = { A: 0, C: 1, G: 2, T: 3, N: 4 };
const CHUNK = 4096;
const DUSK = hex('#276F80');
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

interface Spring { x: number; v: number; }
const step = (s: Spring, to: number, k: number, c: number, dt: number) => { s.v += ((to - s.x) * k - s.v * c) * dt; s.x += s.v * dt; };
interface GeneVis { g: Gene; i: number; x0: number; x1: number; grow: number; want: number; layer: number; exon: number; y: number; r: number; on: boolean; labelled: boolean; }
interface Flight { dur: number; t: number; at(p: number): void; done(): void; }
type Hit = { kind: 'chrom'; i: number } | { kind: 'gene'; v: GeneVis } | { kind: 'pin'; id: string; ids: string[] } | { kind: 'base'; pos: number } | { kind: 'thread' } | null;

export function createEngine(el: HTMLElement, data: EngineData, opts: EngineOptions = {}): Engine {
  injectCSS();
  const host = document.createElement('div');
  host.className = 'ug'; host.tabIndex = 0;
  host.setAttribute('role', 'application');
  host.setAttribute('aria-label', 'Interactive genome. Arrow keys move, plus and minus zoom, Enter opens, Escape steps back out.');
  if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
  el.append(host);

  // ---------- renderer ----------
  ColorManagement.enabled = false; // colours are authored and blended in display space
  let gl: WebGLRenderer;
  try {
    const cv = document.createElement('canvas'), ctx = cv.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!ctx) throw new Error('no webgl2');
    gl = new WebGLRenderer({ canvas: cv, context: ctx, antialias: true });
  } catch {
    host.innerHTML = '<div class="ug-msg" role="alert"><b>We can’t draw the thread here</b><span>This browser has 3D graphics (WebGL 2) switched off or unavailable. Try another browser, or turn on hardware acceleration in its settings. Search and stories still work.</span></div>';
    return nullEngine(host);
  }
  gl.outputColorSpace = LinearSRGBColorSpace;
  host.append(gl.domElement);
  const labels = new Labels(host);
  const scene = new Scene(), cam = new Camera();

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const phone = matchMedia('(max-width: 700px)').matches || (matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 700);
  const low = opts.quality === 'low' || (opts.quality !== 'high' && phone);

  // ---------- static geometry: every skein ----------
  const chroms = data.chromosomes, NC = chroms.length;
  const perTurn = low ? 13 : 18, TWIST = 8.5; // samples per turn; yarn radii per full two-ply twist
  const U = shared();
  const bands = bandsTex(bandTexture(chroms), NC);
  const xf = xfTex(NC * 3);
  const coilsA = chroms.map(c => buildCoil(c, 1, 0, perTurn)), coilsB = chroms.map(c => buildCoil(c, -1, 0, perTurn));
  const WRAP = 90;
  const total = coilsA.reduce((n, c) => n + c.n, 0) + coilsB.reduce((n, c) => n + c.n, 0) + NC * WRAP;
  /** Writes both chromatids and the waist thread of chromosome i; returns the next free sample. */
  function writeSkein(a: Float32Array, o: number, i: number, A: Coil, B: Coil): number {
    const c = chroms[i];
    const put = (x: number, y: number, z: number, r: number, nx: number, ny: number, nz: number, tw: number, u: number, row: number, ao: number, al: number) => { a.set([x, y, z, r, nx, ny, nz, tw, u, row, ao, al], o * 12); o++; };
    for (const [co, part] of [[A, 0], [B, 1]] as [Coil, number][])
      for (let k = 0; k < co.n; k++) {
        const cs = Math.cos(co.ang[k]), sn = Math.sin(co.ang[k]), tail = k >= co.nCoil;
        put(co.ax[k] + co.rad[k] * cs + co.tx[k], co.ay[k] + co.ty[k], co.rad[k] * sn, k === 0 || k === co.n - 1 ? 0 : YARN * (k > co.n - 4 ? 0.8 : 1),
          cs, tail ? 0.6 : 0, sn, (co.along[k] / TWIST) * TAU, co.su[k], i + part * NC, tail ? 0.3 : 1, co.along[k]);
      }
    const cy = heightOf(c) / 2 - (c.centromere[0] + c.centromere[1]) / 2e6; // ink thread wrapped round the waist
    for (let k = 0; k < WRAP; k++) {
      const t = k / (WRAP - 1), an = t * TAU * 3.0 + 2.4, cs = Math.cos(an), sn = Math.sin(an);
      put(SK_R * 1.42 * cs, cy + (0.5 - t) * 6.8, SK_R * 1.02 * sn, k === 0 || k === WRAP - 1 ? 0 : 1.6, cs, 0, sn, t * 60, 0.5, i + 2 * NC, 0.35, t * 160);
    }
    return o;
  }
  const skeins = new Yarn(scene, U, total + 4, low ? 7 : 8, bands, NC, xf.tex, 0, 5);
  skeins.u.uPly.value = 0.45;
  { let o = 0; chroms.forEach((_, i) => { o = writeSkein(skeins.data, o, i, coilsA[i], coilsB[i]); }); skeins.upload(o); }
  // the chosen chromosome gets a finer copy of itself
  const hero = new Yarn(scene, U, 6400, low ? 10 : 16, bands, NC, xf.tex, 0, 9);
  let heroFor = -1, heroN = 0;
  function buildHero(i: number) {
    if (heroFor === i) return; heroFor = i;
    const pt = Math.min(low ? 26 : 44, 2800 / (heightOf(chroms[i]) / 5.6));
    heroN = writeSkein(hero.data, 0, i, buildCoil(chroms[i], 1, 0, pt), buildCoil(chroms[i], -1, 0, pt)); hero.upload(heroN); hero.range(0, heroN - 1);
  }

  // ---------- the live thread ----------
  const NS = low ? 760 : 1300;
  const thread = new Yarn(scene, U, NS * 2 + 4, low ? 10 : 14, bands, NC, null, 1);
  const sleeves = makeSleeves(scene, U, 1400, low ? 20 : 32, low ? 16 : 26);
  const atlas = letterAtlas();
  const beads = makeBeads(scene, U, 4200, atlas.tex);
  const pinB = makePins(scene, U, 400);
  const ground = makeGround(scene);
  let live: Coil | null = null, liveFor = -1; // high resolution coil of the chosen chromosome

  // ---------- state ----------
  let W = 1, H = 1, dpr = 1;
  const ins = { left: 0, right: 0, top: 0, bottom: 0 }; let insT = { ...ins };
  let d = 0, td = 0, ci = -1, center = 0;             // the whole camera
  let anchor: { bp: number; px: number } | null = null; // keep this base under the pointer while zooming
  let vel = 0, lastDir = 1, lastInput = -1e9, energy = 0;
  let flight: Flight | null = null;
  let hoverChrom = -1, kbChrom = -1, hot: Hit = null, ptr = { x: 0, y: 0, in: false };
  let time = 0, phase = 0, lastCenter = 0, flatF = 0;
  let pins: { p: Pin; born: number; col: RGB }[] = [];
  let hoverPin = '', hoverBase = 0, hoverGene = '';
  let edit: { pos: number; to: Base; from: Base | null; born: number } | null = null;
  let undo: { pos: number; from: Base; born: number } | null = null;
  const sk = chroms.map(() => ({ bend: { x: 0, v: 0 }, str: { x: 0, v: 0 }, lift: { x: 0, v: 0 } }));
  let tug: { i: number; dx: number; dy: number } | null = null;
  const subs: Record<string, Set<(a: never) => void>> = { view: new Set(), pickChrom: new Set(), pickGene: new Set(), pickPin: new Set(), pickBase: new Set() };
  const emit = (ev: string, a: unknown) => subs[ev].forEach(f => (f as (x: unknown) => void)(a));
  let dead = false, raf = 0, awakeUntil = 0;

  // ---------- derived layout ----------
  const uw = () => Math.max(120, W - ins.left - ins.right - (W < 700 ? 48 : 130));
  const uh = () => Math.max(120, H - ins.top - ins.bottom);
  const cx = () => ins.left + (W - ins.left - ins.right) / 2;
  const cy = () => ins.top + (H - ins.top - ins.bottom) / 2;
  const K = () => clamp(Math.min(W / 900, H / 700), 0.74, 1.12);
  const len = () => (ci < 0 ? 1 : chroms[ci].length);
  const maxPpb = () => clamp(uw() / 30, 26, 58);
  const spanOf = (dd: number) => len() * Math.exp(-4 * Math.max(0, dd - 2));
  const dOf = (span: number) => 2 + Math.max(0, Math.log(len() / span)) / 4;
  const dMax = () => dOf(Math.min(len(), uw() / maxPpb()));
  const ppb = () => uw() / spanOf(d);
  const X = (bp: number) => (bp - center) * ppb();
  const clampC = (c: number, dd = d) => { const s = spanOf(dd) / 2; return clamp(c, Math.min(s, len() / 2), Math.max(len() - s, len() / 2)); };
  const curSpan = () => spanOf(d);

  interface Slot { x: number; y: number; row: number; col: number; }
  let slots: Slot[] = [], gridScale = 1, cols = 12;
  function layoutGrid() {
    const w = uw() + (W < 700 ? 32 : 64), h = uh() - (W < 700 ? 20 : 56), lab = W < 700 ? 27 : 40;
    let best = 0;
    for (const c of W < 700 && H > W ? (w > h ? [12, 8, 6] : [6, 4]) : [12, 8, 6]) {
      const rows = Math.ceil(NC / c), mh: number[] = [];
      for (let r = 0; r < rows; r++) mh.push(Math.max(...chroms.slice(r * c, r * c + c).map(heightOf)));
      const sum = mh.reduce((a, b) => a + b, 0) + rows * 13; // + room for tails
      const s = Math.min(w / c / (HALF_W * 2 + 15), (h - rows * lab) / sum);
      if (s > best) {
        best = s; cols = c; gridScale = s; slots = [];
        const cw = Math.min(w / c, s * 100), extra = Math.max(0, Math.min(h - rows * lab - sum * s, rows * 26)) / rows;
        let y = (sum * s + rows * lab + extra * (rows - 1)) / 2;
        mh.forEach((m, r) => {
          y -= lab;
          for (let k = 0; k < c && r * c + k < NC; k++) slots[r * c + k] = { x: (k - (c - 1) / 2) * cw - s * 1.5, y: y - (heightOf(chroms[r * c + k]) / 2) * s, row: r, col: k };
          y -= (m + 13) * s + extra;
        });
      }
    }
  }
  const bigScale = (i: number) => { const h = heightOf(chroms[i]); return Math.min((uh() * (W < 700 ? 0.7 : 0.74)) / (h + 12), (uw() * (W < 700 ? 0.6 : 0.3)) / (HALF_W * 2), 7.5); };

  /** Where skein i sits at focus f (0 grid .. 1 selected one fills the stage). */
  function place(i: number, f: number) {
    const g = slots[i];
    if (ci < 0 || f <= 0) return { x: g.x, y: g.y, s: gridScale };
    const c = slots[ci], s = gridScale * Math.pow(bigScale(ci) / gridScale, f);
    const px = c.x * (1 - f), py = c.y * (1 - f) + (f * 6 * s) * 0.6;
    if (i === ci) return { x: px, y: py, s };
    const zoom = s / gridScale, push = zoom * (1 + 7 * f * f), far = (W * 0.75) * f * f;
    const dx = g.x - c.x, dy = g.y - c.y, l = Math.hypot(dx, dy) || 1;
    return { x: px + dx * push + (dx / l) * far, y: py + dy * push + (dy / l) * far, s: lerp(gridScale, s, 0.5) };
  }

  const wave = (x: number) => { const w = U.uWave.value; return w.x * (Math.sin(x * 0.0042 + w.y * 0.5) + 0.5 * Math.sin(x * 0.0091 - w.y * 0.37 + 1.3)) + w.z * 22 * Math.sin(x * 0.019 - w.y * 13) * Math.cos(clamp(x / w.w, -0.5, 0.5) * Math.PI); };

  // ---------- view ----------
  const view = (): View => {
    if (ci < 0 || d < 0.5) return { level: 'all', chrom: null, center: 0, span: 0, unravel: 0 };
    const span = curSpan();
    const level: Level = d < 1.5 ? 'chromosome' : span <= 1500 ? 'letters' : span <= 3e6 ? 'gene' : 'thread';
    return { level, chrom: chroms[ci].id, center: Math.round(d <= 2 ? len() / 2 : center), span: Math.round(span), unravel: clamp(d - 1) };
  };
  let lastView = '';
  function emitView() { const v = view(), k = JSON.stringify(v); if (k !== lastView) { lastView = k; emit('view', v); } }

  // ---------- flights ----------
  function cancelFlight() { if (flight) { const f = flight; flight = null; f.done(); } td = d; }
  function takeOver() { cancelFlight(); vel = 0; lastInput = performance.now(); wake(); }
  function setChrom(i: number) { if (i !== ci) { ci = i; live = null; liveFor = -1; genes.clear(); geneList = null; pinsDirty(); } }
  const cost = (a: number, b: number) => { // seconds between two depths
    const G = (x: number) => 0.8 * Math.min(x, 1) + 1.15 * clamp(x - 1) + 0.46 * Math.max(0, x - 2);
    return Math.abs(G(b) - G(a));
  };
  const depthAt = (a: number, b: number, p: number) => { // walk depth so each stage gets its share of time
    const G = (x: number) => 0.8 * Math.min(x, 1) + 1.15 * clamp(x - 1) + 0.46 * Math.max(0, x - 2);
    const g = lerp(G(a), G(b), p);
    return g < 0.8 ? g / 0.8 : g < 1.95 ? 1 + (g - 0.8) / 1.15 : 2 + (g - 1.95) / 0.46;
  };
  function leg(d0: number, d1: number, focus: number, sF: number): (p: number) => void {
    const L = len();
    return p => {
      d = depthAt(d0, d1, p);
      const s = spanOf(d); // zooming about a fixed point: centre is linear in span
      center = d <= 2 ? L / 2 : clampC(sF >= L * 0.999 ? L / 2 : focus + ((L / 2 - focus) * (s - sF)) / (L - sF));
    };
  }
  function run(dur: number, at: (p: number) => void): Promise<void> {
    if (flight) { const f = flight; flight = null; f.done(); }
    anchor = null; vel = 0;
    if (reduced.matches) {
      host.style.transition = 'none'; host.style.opacity = '0.25'; at(1); td = d; lastCenter = center; wake();
      requestAnimationFrame(() => { host.style.transition = 'opacity .28s'; host.style.opacity = '1'; });
      return Promise.resolve();
    }
    wake();
    return new Promise(res => { flight = { dur, t: 0, at, done: res }; });
  }
  function flyTo(t: { chrom: ChromId; center?: number; span?: number } | 'all'): Promise<void> {
    tug = null; hoverChrom = kbChrom = -1;
    if (t === 'all') {
      if (ci < 0) return Promise.resolve();
      const go = leg(d, 0, center, curSpan());
      return run(clamp(cost(d, 0) * 0.75, 0.5, 2.6), p => { go(ease(p)); if (p >= 1) setChrom(-1); });
    }
    const i = chroms.findIndex(c => c.id === t.chrom);
    if (i < 0) return Promise.resolve();
    const L = chroms[i].length;
    let span = t.span ?? (t.center === undefined ? Infinity : 2e5);
    const coiled = t.span === undefined && t.center === undefined;
    span = clamp(span, uw() / maxPpb(), L);
    const read = W < 700 ? 22 : 17; if (uw() / span > 8.5 && uw() / span < read) span = uw() / read; // close enough to read: make sure the letters show
    const c = clamp(t.center ?? L / 2, span / 2, L - span / 2);
    const prev = ci;
    if (prev >= 0 && prev !== i) { // back to the rack, across, and in again
      const out = leg(d, 0, center, curSpan()), cOut = cost(d, 0) * 0.55;
      setChrom(i); const dT = coiled ? 1 : 2 + Math.log(L / span) / 4; const into = leg(0, dT, c, span); setChrom(prev);
      const cIn = cost(0, dT), k = Math.min(1, 4.4 / (cOut + cIn)), tot = cOut + cIn, cut = cOut / tot;
      let crossed = false;
      return run(Math.max(1.6, tot * k), p => {
        if (p < cut) out(ease(p / cut));
        else { if (!crossed) { crossed = true; setChrom(i); } into(ease((p - cut) / (1 - cut))); }
      });
    }
    setChrom(i);
    const dT = coiled ? 1 : dOf(span);
    if (d < 2.001 || dT < 2.001) {
      const deep = dT > d ? leg(d, dT, c, span) : leg(d, dT, center, curSpan());
      return run(clamp(cost(d, dT), 0.6, 4.2), p => deep(ease(p)));
    }
    // same thread: the smooth zoom-and-pan path of van Wijk & Nuij
    const w0 = curSpan(), w1 = span, u0 = center, du = c - u0, rho = 1.35, r2 = rho * rho, ad = Math.abs(du);
    let S: number, at: (s: number) => [number, number];
    if (ad < w0 * 1e-4 || ad < 0.5) { const k = w1 < w0 ? -1 : 1; S = Math.abs(Math.log(w1 / w0)) / rho; at = s => [u0 + du * (S ? s / S : 1), w0 * Math.exp(k * rho * s)]; }
    else {
      const b0 = (w1 * w1 - w0 * w0 + r2 * r2 * ad * ad) / (2 * w0 * r2 * ad), b1 = (w1 * w1 - w0 * w0 - r2 * r2 * ad * ad) / (2 * w1 * r2 * ad);
      const r0 = -Math.asinh(b0), r1 = -Math.asinh(b1); S = (r1 - r0) / rho;
      at = s => { const q = rho * s + r0; return [u0 + Math.sign(du) * (w0 / r2) * (Math.cosh(r0) * Math.tanh(q) - Math.sinh(r0)), (w0 * Math.cosh(r0)) / Math.cosh(q)]; };
    }
    return run(clamp(S * 0.3, 0.55, 3.4), p => {
      if (p >= 1) { d = dT; center = clampC(c); return; }
      const [u, w] = at(ease(p) * S); d = dOf(Math.min(w, L)); center = clampC(u);
    });
  }
  const geneSpan = (g: Gene) => Math.max(3200, (g.end - g.start + 1) * 1.35);
  const flyGene = (g: Gene) => flyTo({ chrom: g.chrom, center: (g.start + g.end) / 2, span: geneSpan(g) });

  function zoomStep(dir: 1 | -1) {
    const v = view(), id = ci >= 0 ? chroms[ci].id : null; lastDir = dir;
    if (dir > 0) {
      if (v.level === 'all' || !id) { const i = kbChrom >= 0 ? kbChrom : hoverChrom >= 0 ? hoverChrom : 0; void flyTo({ chrom: chroms[i].id }); }
      else if (v.level === 'chromosome') void flyTo({ chrom: id, span: len() });
      else if (v.level === 'thread') {
        const half = v.span / 2; let best: Gene | null = null, bs = -1;
        for (const g of gl_()) { const m = (g.start + g.end) / 2, o = Math.abs(m - center) / half; if (o < 1) { const s = g.score * (1.2 - o * 0.5); if (s > bs) { bs = s; best = g; } } }
        void (best ? flyGene(best) : flyTo({ chrom: id, center, span: 3e5 }));
      } else if (v.level === 'gene') {
        const near = pins.map(p => p.p.pos).filter(p => Math.abs(p - center) < v.span / 2).sort((a, b) => Math.abs(a - center) - Math.abs(b - center))[0];
        void flyTo({ chrom: id, center: near ?? center, span: 40 });
      } else void flyTo({ chrom: id, center, span: uw() / maxPpb() });
    } else if (id) {
      if (v.level === 'letters') {
        const g = gl_().filter(q => q.start <= center && q.end >= center).sort((a, b) => b.score - a.score)[0];
        void (g ? flyGene(g) : flyTo({ chrom: id, center, span: 6e4 }));
      } else if (v.level === 'gene') void flyTo({ chrom: id, span: len() });
      else if (v.level === 'thread') void flyTo(v.span < len() * 0.98 ? { chrom: id, span: len() } : { chrom: id });
      else void flyTo('all');
    }
  }
  function panBy(f: number) {
    if (d < 1.9 || ci < 0) return;
    if (flight) cancelFlight(); anchor = null; lastInput = performance.now();
    const c0 = center, c1 = clampC(center + f * curSpan());
    void run(0.42, p => { center = lerp(c0, c1, 1 - (1 - p) ** 3); });
  }

  // ---------- genes ----------
  const genes = new Map<string, GeneVis>();
  let geneList: Gene[] | null = null, rank: Int32Array = new Int32Array(0);
  const gl_ = (): Gene[] => {
    if (!geneList && ci >= 0) {
      geneList = data.genesOn(chroms[ci].id);
      const l = geneList; rank = Int32Array.from(l.keys()).sort((a, b) => l[b].score - l[a].score);
    }
    return geneList ?? [];
  };
  const models = new Map<string, { m: GeneModel | null; t: number }>();
  function model(g: Gene) {
    const k = g.chrom + g.symbol; let e = models.get(k);
    if (!e) { const n = { m: null as GeneModel | null, t: 0 }; e = n; models.set(k, n); data.model(g.chrom, g.symbol).then(m => { n.m = m; n.t = performance.now(); wake(); }, () => {}); }
    return e;
  }
  const occ = new Uint8Array(8192);
  function layoutGenes(dt: number, grow: number) {
    const list = gl_(), p = ppb(), half = W / 2 + 60 + Math.abs(cx() - W / 2), kk = K();
    for (const v of genes.values()) { v.want = 0; v.on = false; }
    if (grow > 0.01) {
      occ.fill(0); const off = 4096, minW = 18 * kk, gap = 9 * kk; let n = 0;
      for (const i of rank) {
        const g = list[i]; let x0 = X(g.start - 0.5), x1 = X(g.end + 0.5);
        if (x1 < -half || x0 > half) continue;
        const w = x1 - x0;
        if (w < minW) { // too small to see at true size: famous ones get a minimum width, if there is room
          const m = (x0 + x1) / 2; x0 = m - minW / 2; x1 = m + minW / 2;
          const a = Math.max(0, Math.round((m - minW / 2 - gap) + off)), b = Math.min(8191, Math.round((m + minW / 2 + gap) + off));
          let hit = false; for (let q = a; q <= b; q++) if (occ[q]) { hit = true; break; }
          if (hit) continue;
        }
        if (++n > 420) break;
        const a = Math.max(0, Math.round(x0 + off)), b = Math.min(8191, Math.round(x1 + off));
        occ.fill(1, a, b + 1);
        let v = genes.get(g.symbol);
        if (!v) { v = { g, i, x0, x1, grow: 0, want: 1, layer: 0, exon: 0, y: 0, r: 0, on: true, labelled: false }; genes.set(g.symbol, v); }
        v.want = 1; v.on = true;
      }
    }
    const k = 1 - Math.exp(-dt * 11);
    const out: GeneVis[] = [];
    for (const [s, v] of genes) {
      const a = X(v.g.start - 0.5), b = X(v.g.end + 0.5), m = (a + b) / 2, mw = Math.max(b - a, 18 * kk) / 2;
      v.x0 = m - mw; v.x1 = m + mw;
      v.grow += (v.want * grow - v.grow) * k; if (Math.abs(v.want * grow - v.grow) < 0.004) v.grow = v.want * grow; else busy = true;
      if (v.grow < 0.01 && !v.want) { genes.delete(s); continue; }
      out.push(v);
    }
    // nested and overlapping genes sit on top of the longer ones, one layer of knitting each
    out.sort((a, b) => (b.g.end - b.g.start) - (a.g.end - a.g.start));
    out.forEach((v, j) => {
      let l = 0; for (let q = 0; q < j; q++) { const o = out[q]; if (o.x1 - o.x0 > 14 && o.x0 < v.x1 - 1 && o.x1 > v.x0 + 1) l = Math.max(l, o.layer + 1); }
      v.layer = Math.min(l, 4);
    });
    return out;
  }

  // ---------- sequence ----------
  const seq = new Map<string, string | null>(); let seqTimer = 0, seqWant = '';
  function needSeq() {
    if (ci < 0 || d < 2 || curSpan() > 2400) return;
    const id = chroms[ci].id, a = Math.max(0, Math.floor((center - curSpan() * 0.9) / CHUNK)), b = Math.floor(Math.min(len() - 1, center + curSpan() * 0.9) / CHUNK);
    const miss: number[] = []; for (let k = a; k <= b; k++) if (!seq.has(id + ':' + k)) miss.push(k);
    const key = id + miss.join();
    if (!miss.length || key === seqWant) return;
    seqWant = key; clearTimeout(seqTimer);
    seqTimer = window.setTimeout(() => {
      seqWant = '';
      for (const k of miss) {
        const q = id + ':' + k; if (seq.has(q)) continue; seq.set(q, null);
        const s = k * CHUNK + 1, e = Math.min(chroms.find(c => c.id === id)!.length, s + CHUNK - 1);
        data.sequence(id, s, e).then(t => { seq.set(q, t.toUpperCase()); wake(); }, () => { seq.set(q, 'N'.repeat(e - s + 1)); wake(); setTimeout(() => seq.delete(q), 8000); });
      }
    }, 110);
  }
  /** Reference base on the forward strand; null while it is still loading. */
  const refAt = (pos: number): Base | null => { const s = seq.get(chroms[ci].id + ':' + Math.floor((pos - 1) / CHUNK)); return s ? ((s[(pos - 1) % CHUNK] ?? 'N') as Base) : null; };

  // ---------- drawing ----------
  let busy = false, hits: { x: number; y: number; r: number; w: number; h: Hit }[] = [], geneVis: GeneVis[] = [];
  let helixR = 0, beadRows: { pos: number; x: number; y1: number; y2: number }[] = [];
  let groundNow: RGB = GROUND.all;

  function groundAt(): RGB {
    if (d <= 1) return mix(GROUND.all, GROUND.chromosome, smooth(0.1, 0.95, d));
    if (d <= 2) return mix(GROUND.chromosome, GROUND.thread, smooth(0.15, 0.9, d - 1));
    const l = Math.log(curSpan());
    if (l > Math.log(2500)) return mix(GROUND.thread, GROUND.gene, 1 - smooth(Math.log(1.6e6), Math.log(9e6), l));
    const dusk = 1 - smooth(Math.log(750), Math.log(2500), l); // by way of deep teal, so the dive never turns grey
    return dusk < 0.5 ? mix(GROUND.gene, DUSK, dusk * 2) : mix(DUSK, GROUND.letters, dusk * 2 - 1);
  }

  function drawSkeins(f: number, u: number) {
    const X_ = xf.data, n4 = NC * 3 * 4;
    const sway = reduced.matches ? 0 : 1;
    for (let i = 0; i < NC; i++) {
      const p = place(i, f), h = heightOf(chroms[i]), s = sk[i];
      const own = i === ci, quiet = own ? 1 - u : 1;
      const bend = (s.bend.x + sway * (0.8 + h * 0.012) * Math.sin(time * 0.95 + i * 1.7)) * quiet, rot = sway * 0.012 * Math.sin(time * 0.7 + i * 2.3) * quiet;
      const lift = 1 + s.lift.x * 0.07;
      for (let part = 0; part < 3; part++) {
        const o = (i + part * NC) * 4; let x = p.x, y = p.y, sc = p.s * lift, r = rot;
        if (own && u > 0) {
          if (part === 0) sc = 0;
          else { // the sister and the waist thread fall away to the side
            const e = smooth(0, 0.55, u), e2 = e * e; x -= e2 * (W * 0.62 + 120) + e * 30; y -= e2 * H * 0.42 - Math.sin(e * Math.PI) * 24; r = e * (part === 1 ? 0.9 : -1.8); sc *= 1 - 0.25 * e;
            if (e >= 1) sc = 0;
          }
        }
        X_[o] = x; X_[o + 1] = y; X_[o + 2] = sc; X_[o + 3] = r;
        X_[n4 + o] = bend; X_[n4 + o + 1] = s.str.x; X_[n4 + o + 2] = h / 2; X_[n4 + o + 3] = 0;
      }
    }
    xf.tex.needsUpdate = true;
    skeins.range(0, total - 1); skeins.visible(f < 0.995, gridScale * YARN > 7); skeins.u.uSkip.value = ci;
    if (ci >= 0) buildHero(ci);
    hero.visible(ci >= 0 && u < 0.6);
  }

  const strandR = () => K() * lerp(17, 21, smooth(2, 3, d));
  const plyLambda = () => Math.max(82 * K(), 10.5 * ppb());

  function drawUnravel(u: number) {
    if (liveFor !== ci) { live = buildCoil(chroms[ci], 1, NS - Math.ceil(NS * 0.07), 1); liveFor = ci; }
    const c = live!, a = thread.data, n = Math.min(c.n, NS), last = c.nCoil - 1;
    const p = place(ci, 1), rc = YARN * p.s, rs = strandR(), shrink = lerp(1, rs / rc, smooth(0.05, 0.95, u)), sc = p.s * shrink;
    const f = 1 - smooth(0, 0.96, u) * (1 - 1e-6), fi = f * last, i0 = Math.min(last - 1, Math.floor(fi)), ft = fi - i0;
    const at = (arr: Float32Array) => lerp(arr[i0], arr[i0 + 1], ft);
    const sf = at(c.s), spin = c.ang[last] - at(c.ang);
    const cxr = at(c.ax), cyr = at(c.ay), rr = at(c.rad);           // release point in skein units (angle always faces us)
    const e = smooth(0, 1, u), LW = uw(), x0 = -LW / 2, x1 = LW / 2;
    const roof = uh() / 2 - 26 - (c.ay[0] - cyr) * sc;                 // what is left of the skein must stay on stage
    const relX = lerp(p.x + cxr * p.s, x0, e * e * 0.4 + e * 0.6), relY = Math.min(lerp(p.y + cyr * p.s, wave(x0), smooth(0.35, 1, u)), Math.max(roof, p.y + c.ay[last] * p.s));
    const relTw = (at(c.along) / TWIST) * TAU; let arc = 0, px = relX, py = relY;
    const g = 1 - (1 - clamp(u * 1.55)) ** 3;
    const endX = lerp(p.x + c.ax[last] * p.s, x1, g), endY = lerp(p.y + c.ay[last] * p.s, wave(x1), g);
    const lam = plyLambda(), sag = Math.sin(Math.PI * clamp(u * 1.08)) * uh() * 0.2;
    for (let i = 0; i < n; i++) {
      const o = i * 12; let x, y, z, nx, ny, nz, ao;
      const cs = Math.cos(c.ang[i] + spin), sn = Math.sin(c.ang[i] + spin);
      if (i <= fi) {
        x = relX + (c.ax[i] + c.rad[i] * cs - cxr) * sc; y = relY + (c.ay[i] - cyr) * sc; z = c.rad[i] * sn * sc;
        nx = cs; ny = 0; nz = sn; ao = 1;
      } else {
        const tail = i > last, q = tail ? 1 : (c.s[i] - sf) / Math.max(1e-9, 1 - sf), qi = 1 - q;
        x = lerp(relX, endX, q);
        const flat = wave(x), hang = lerp(relY, endY, smooth(0, 1, q)) - sag * 16 * q * q * qi * qi + Math.sin(q * 13 - time * 9) * 14 * 16 * q * q * qi * qi * Math.sin(Math.PI * u);
        y = lerp(hang, flat, smooth(0.72, 1, u)); z = lerp(rr * sc, 0, Math.min(1, q * 5 + smooth(0.6, 1, u)));
        if (tail) { const st = smooth(0, 0.5, u), qt = c.s[i] - 1; x += lerp(c.tx[i] * p.s, (W < 700 ? 26 : 40) * K() * qt, st); y += lerp(c.ty[i] * p.s, -9 * qt * qt, st); }
        const w = smooth(0, 0.12, q); nx = 0; ny = w; nz = 1 - w + 0.001; ao = 1 - w;
      }
      a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = i === 0 || i === n - 1 ? 0 : rc * shrink * (i > n - 4 || i < 3 ? 0.8 : 1);
      a[o + 4] = nx; a[o + 5] = ny; a[o + 6] = nz;
      if (i > fi) { arc += Math.hypot(x - px, y - py); px = x; py = y; }
      a[o + 7] = i <= fi ? (c.along[i] / TWIST) * TAU : lerp(relTw + (arc / lam) * TAU, phase + (x / lam) * TAU, smooth(0.6, 1, u));
      a[o + 8] = lerp(c.su[i], c.s[i], smooth(0.3, 0.9, u)); a[o + 9] = ci; a[o + 10] = ao; a[o + 11] = lerp(c.along[i], x / rs, smooth(0.9, 1, u));
    }
    thread.u.uLobe.value = 1; thread.u.uPlyTint.value = 0;
    thread.range(0, n - 1); thread.upload(n); thread.visible(true);
    helixR = 0;
  }

  /** Twist angle of the thread at screen x. A calm, flat reading window opens in the middle when letters are readable. */
  function twistAt(x: number, lam: number) {
    if (flatF <= 0) return phase + (x / lam) * TAU;
    const x0 = flatF * uw() * 0.375, w = flatF * 90, soft = (q: number) => 0.5 * (q - x0 + Math.sqrt((q - x0) ** 2 + w * w));
    const v = Math.sign(x) * (soft(Math.abs(x)) - soft(0));
    return phase * (1 - flatF) + (v / lam) * TAU + flatF * 0.2 * Math.sin(x * 0.006 + time * 0.5) + (W < 700 ? 0 : 0);
  }

  function drawThread(open: number) {
    const a = thread.data, lam = plyLambda(), rs = strandR(), p = ppb(), half = W / 2 + 80 + Math.abs(cx() - W / 2);
    const xa = X(0.5), xb = X(len() + 0.5), tail = (W < 700 ? 26 : 40) * K();
    const x0 = Math.max(-half, xa), x1 = Math.min(half, xb + tail);
    const two = open > 0.0001, rmax = Math.min(100, uh() * 0.17) * (W < 700 ? 0.92 : 1);
    helixR = lerp(0.46 * rs, clamp(lam * 0.45, 30 * K(), rmax), open);
    const pr = lerp(0.54 * rs, clamp(helixR * 0.13, 4.2, 10), open), beta = lerp(Math.PI, lerp(0.8 * Math.PI, Math.PI, flatF), open);
    const n = two ? Math.min(NS, Math.ceil((x1 - x0) / (low ? 4.5 : 3.2))) : Math.min(NS, Math.ceil((x1 - x0) / (low ? 5 : 3.2)));
    const start = xa > -half, stop = xb + tail < half;
    const write = (i: number, x: number, off: number, th: number, tint: number) => {
      const o = i * 12, q = (x - xb) / tail, c = Math.cos(th), s = Math.sin(th), k = i - (off ? n : 0);
      const cap = (k === 0 && start) || (k === n - 1 && stop) ? 0 : (k < 3 && start) || (k > n - 4 && stop) ? 0.82 : 1;
      a[o] = x; a[o + 1] = wave(x) + (two ? helixR * c : 0) - (q > 0 ? 9 * q * q : 0); a[o + 2] = two ? helixR * s : 0;
      a[o + 3] = (two ? pr : rs) * (off && k === 0 || (k === n - 1 && two) ? 0 : cap);
      a[o + 4] = 0; a[o + 5] = two ? c : 1; a[o + 6] = two ? s : 0; a[o + 7] = two ? 0 : th;
      a[o + 8] = (center + x / p) / len(); a[o + 9] = ci; a[o + 10] = tint; a[o + 11] = (x + ((center * p) % 8000)) / rs;
    };
    // `along` anchors the fibres to the bases while panning; keep it out of the way of zoom flicker by using phase instead
    const fibre = (phase / TAU) * lam;
    for (let i = 0; i < n; i++) { const x = lerp(x0, x1, i / (n - 1)), th = twistAt(x, lam); write(i, x, 0, th, 0); a[i * 12 + 11] = (x + fibre) / rs; }
    if (two) for (let i = 0; i < n; i++) { const x = lerp(x0, x1, i / (n - 1)), th = twistAt(x, lam) + beta; write(n + i, x, 1, th, -1); a[(n + i) * 12 + 11] = (x + fibre) / rs + 37; }
    thread.u.uLobe.value = two ? 0 : 1; thread.u.uPlyTint.value = open;
    thread.range(0, (two ? 2 * n : n) - 1); thread.upload(two ? 2 * n : n); thread.visible(true, open < 0.3);
    return { lam, beta, pr };
  }

  function drawSleeves(list: GeneVis[], open: number) {
    const { a0, a1, a2 } = sleeves.arr; let n = 0; hits = [];
    const kk = K(), rs = strandR(), half = W / 2 + 40 + Math.abs(cx() - W / 2), rail = -(helixR + 44 * kk) * smooth(0, 0.5, open), rk = lerp(1, 0.42, open);
    const now = performance.now();
    const push = (x0: number, x1: number, r: number, y: number, c: RGB, kind: number, g: GeneVis, hv: number) => {
      if (x1 < -half || x0 > half || n >= sleeves.cap || r < 0.5) return;
      const st = Math.max(3, r * 0.72), base = x0; x0 = Math.max(x0, -half - 30); x1 = Math.min(x1, half + 30);
      const o = n * 4; n++;
      a0[o] = x0; a0[o + 1] = x1; a0[o + 2] = r; a0[o + 3] = y; a1[o] = c[0]; a1[o + 1] = c[1]; a1[o + 2] = c[2]; a1[o + 3] = kind;
      a2[o] = (x0 - base) % (st * 64); a2[o + 1] = g.g.strand === '-' ? -1 : 1; a2[o + 2] = hv; a2[o + 3] = st;
    };
    for (const v of list) {
      const w = v.x1 - v.x0; if (v.x1 < -half || v.x0 > half) continue;
      const col = v.g.coding ? GENE_COLORS[(v.i * 3) % GENE_COLORS.length] : mix(GENE_COLORS[(v.i * 3) % GENE_COLORS.length], [0.93, 0.91, 0.95], 0.45);
      const hv = hoverGene === v.g.symbol ? 1 : 0, bounce = v.grow < 1 && v.want ? v.grow * (1 + Math.sin(v.grow * Math.PI) * 0.35) : v.grow;
      let ex = 0, m: GeneModel | null = null;
      if (w > 90 && v.on) { const e = model(v.g); m = e.m; if (m) ex = smooth(100, 240, w) * smooth(0, 420, now - e.t); if (m && now - e.t < 450) busy = true; }
      v.exon = ex;
      const lay = v.layer * 3.2 * kk * rk, y = rail - v.layer * 19 * kk * smooth(0, 0.5, open);
      const rS = (rs * 1.1 + 6 * kk) * rk + lay, rI = (rs * 1.05 + 2.4 * kk) * rk + lay, rE = (rs + 22 * kk) * rk + lay, rU = (rs + 12.5 * kk) * rk + lay;
      v.r = lerp(rS, rE, ex) * bounce; v.y = y;
      const mw = v.x1 - v.x0;
      push(v.x0, v.x1, lerp(rS, rI, ex) * bounce, y, ex > 0.5 ? mix(col, [1, 0.98, 0.94], 0.12) : col, ex > 0.5 ? 1 : 0, v, hv);
      if (m && ex > 0.02) {
        for (const [s, e] of m.exons) {
          let a = X(s - 0.5), b = X(e + 0.5); if (b < -half || a > half) continue;
          if (b - a < 7) { const q = (a + b) / 2; a = q - 3.5; b = q + 3.5; }
          const fat = ex * lerp(0.34, 1, smooth(6, 26, b - a)); // slivers stay modest, so crowded exons read as beads, not blades
          const cds = m.cds, ca = cds ? X(cds[0] - 0.5) : 1, cb = cds ? X(cds[1] + 0.5) : 0;
          const i0 = Math.max(a, ca), i1 = Math.min(b, cb);
          if (!cds || i1 - i0 < 0.4) push(a, b, lerp(rI, rU, fat) * bounce, y, col, 2, v, hv);
          else {
            if (i0 - a > 0.5) push(a, i0 + 1, lerp(rI, rU, fat) * bounce, y, col, 2, v, hv);
            if (b - i1 > 0.5) push(i1 - 1, b, lerp(rI, rU, fat) * bounce, y, col, 2, v, hv);
            push(i0, Math.max(i1, i0 + 3), lerp(rI, rE, fat) * bounce, y, col, 0, v, hv);
          }
        }
      }
      if (v.grow > 0.5) hits.push({ x: (v.x0 + v.x1) / 2, y, r: v.r + 6, w: Math.max(mw / 2, 9), h: { kind: 'gene', v } });
    }
    sleeves.count = n; sleeves.flush();
  }

  function drawBeads(open: number, lam: number, beta: number, pr: number) {
    beadRows = [];
    const p = ppb(), show = open * smooth(0.8, 1.7, p);
    if (show <= 0.01) { beads.count = 0; beads.flush(); return; }
    const half = W / 2 + 30 + Math.abs(cx() - W / 2), now = performance.now();
    const a = Math.max(1, Math.floor(center - half / p)), b = Math.min(len(), Math.ceil(center + half / p));
    const glyph = smooth(11, 15, p), hw = Math.min(p * 0.435, 23);
    type Bd = [x: number, y: number, z: number, hw: number, hh: number, ci: number, gl: number, kind: number, br: number, al: number, rot: number, end: number];
    const out: Bd[] = [];
    const pair = (pos: number, f: Base | null, o: { dy1?: number; dy2?: number; rot?: number; al?: number; k?: number; z?: number } = {}) => {
      const x = X(pos), th = twistAt(x, lam), y = wave(x), al = (o.al ?? 1) * show, k = o.k ?? 1;
      const p1 = [helixR * Math.cos(th), helixR * Math.sin(th)], p2 = [helixR * Math.cos(th + beta), helixR * Math.sin(th + beta)], m = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
      const lift = hoverBase === pos ? 1.1 : 1;
      const half2 = (q: number[], base: Base | null, dy: number, sgn: number) => {
        const L = Math.abs(q[0] - m[0]), hh = Math.max(Math.min(hw * 0.95, helixR * 0.42), (L - pr * 0.1) / 2), z = (q[1] + m[1]) / 2 - pr * 1.3;
        const load = base === null, shim = load ? 0.9 + 0.16 * Math.sin(time * 3 - x * 0.012) : 1;
        const mid = (q[0] - m[0]) / 2, need = hw * 0.8 * glyph, my = need > Math.abs(mid) ? need * Math.tanh(mid / 1.5) : mid;
        out.push([x, y + m[0] + my + dy, z + (o.z ?? 0), hw * k * lift, hh * k * lift, BI[base ?? 'N'], load ? 0 : base === 'N' ? glyph * 0.45 : glyph,
          load ? 2 : 0, (0.76 + 0.24 * clamp((z / Math.max(1, helixR) + 0.75) / 1)) * shim, al, (o.rot ?? 0) * sgn, q[0] >= m[0] ? -1 : 1]);
      };
      half2(p1, f, o.dy1 ?? 0, 1); half2(p2, f && COMP[f], o.dy2 ?? 0, -1);
      if (!o.al && !o.z) beadRows.push({ pos, x, y1: y + (p1[0] + m[0]) / 2, y2: y + (p2[0] + m[0]) / 2 });
    };
    const drop = (t: number) => { if (t >= 1) return 0; const q = 1 - t; return Math.abs(Math.cos(t * t * 9.2)) * q * q * q; }; // falls, bounces, settles
    for (let pos = a; pos <= b; pos++) {
      const r = refAt(pos);
      if (r === null) busy = true;
      const active = edit?.pos === pos ? { to: edit.to as Base | null, from: edit.from ?? r, t: (now - edit.born) / 1000 } : undo?.pos === pos ? { to: r, from: undo.from, t: (now - undo.born) / 1000 } : null;
      if (!active || reduced.matches || active.t > 1.5) { pair(pos, active ? active.to : r); continue; }
      busy = true;
      const t = active.t, up = helixR * 2.6 + 60;
      if (t < 0.75) { // out: hop up and tumble away
        const q = t / 0.75, y = up * (2.1 * q - 1.1 * q * q); pair(pos, active.from, { dy1: y, dy2: -y, rot: q * 2.2, al: 1 - smooth(0.55, 1, q), k: 1 + 0.12 * Math.sin(q * Math.PI), z: 90 });
      }
      if (t > 0.28) { const q = clamp((t - 0.28) / 1.15), h = up * 1.25 * drop(q); pair(pos, active.to, { dy1: h, dy2: -h, al: smooth(0, 0.12, q) || 0.01, k: 1 + 0.1 * Math.sin(clamp(q * 1.4) * Math.PI), z: h > 1 ? 80 : 0 }); }
    }
    if (undo && now - undo.born > 1600) undo = null;
    out.sort((q, r) => q[2] - r[2]);
    const mark = edit?.pos ?? 0;
    if (mark && mark >= a && mark <= b) { const x = X(mark); out.unshift([x, wave(x), -200, Math.max(hw + 7, 10), helixR + pr + 26, 0, 0, 1, 1, show, 0, 1]); }
    const { b0, b1, b2 } = beads.arr; let n = 0;
    for (const q of out) { if (n >= beads.cap) break; const o = n++ * 4; b0[o] = q[0]; b0[o + 1] = q[1]; b0[o + 2] = q[2]; b0[o + 3] = q[3]; b1[o] = q[4]; b1[o + 1] = q[5]; b1[o + 2] = q[6]; b1[o + 3] = q[7]; b2[o] = q[8]; b2[o + 1] = q[9]; b2[o + 2] = q[10]; b2[o + 3] = q[11]; }
    beads.count = n; beads.flush();
  }

  // ---------- pins ----------
  interface PinVis { id: string; ids: string[]; x: number; hx: number; hy: number; tip: number; n: number; label: string; col: RGB; r: number; hv: number; lab: boolean; lo: number; hi: number; }
  let pinVis: PinVis[] = [];
  const pinsDirty = () => { pinVis = []; };
  type Rect = [number, number, number, number];
  const overlaps = (r: Rect, list: Rect[], pad = 3) => list.some(q => r[0] < q[2] + pad && r[2] > q[0] - pad && r[1] < q[3] + pad && r[3] > q[1] - pad);
  function drawPins(show: number, open: number, rects: Rect[]) {
    const { p0, p1, p2 } = pinB.arr; let n = 0; pinVis = [];
    if (pins.length && ci >= 0 && show > 0.01) {
      const kk = K(), half = W / 2 + 40 + Math.abs(cx() - W / 2), now = performance.now(), merge = 25 * kk;
      for (const q of pins) {
        const x = X(q.p.pos); if (x < -half || x > half) continue;
        const l = pinVis[pinVis.length - 1];
        if (l && x - l.x < merge) { l.ids.push(q.p.id); l.n++; l.hi = q.p.pos; continue; }
        pinVis.push({ id: q.p.id, ids: [q.p.id], x, hx: 0, hy: 0, tip: 0, n: 1, label: q.p.label, col: q.col, r: 0, hv: 0, lab: false, lo: q.p.pos, hi: q.p.pos });
      }
      const top = strandR() + helixR * open, font = '650 13px "Figtree Variable"', tiers = [66, 100, 134].map(t => t * kk);
      const taken: Rect[] = [];
      for (const v of pinVis) v.x += v.n > 1 ? 0 : 0;
      for (const v of pinVis) {
        const born = pins.find(q => q.p.id === v.id)!.born, t = clamp((now - born) / 620), fall = reduced.matches ? 0 : (1 - t) ** 3 * Math.abs(Math.cos(t * 7.5)) * 190; if (t < 1) busy = true;
        v.hv = v.ids.includes(hoverPin) ? 1 : 0; v.r = (v.n > 1 ? 13.5 : 10.5) * kk;
        v.tip = wave(v.x) + top * 0.72; const lean = 9 * kk;
        const text = v.n > 1 ? '' : v.label, w = Math.min(230, labels.width(text, font) + 20) / 2;
        let tier = tiers[0];
        for (const q of tiers) {
          const y = v.tip + q, x = v.x + lean, rh: Rect = [x - v.r, y - v.r, x + v.r, y + v.r], rl: Rect = [x - w, y + v.r + 4, x + w, y + v.r + 32];
          const stem: Rect = [v.x - 1, v.tip, x + 2, y];
          if (overlaps(rh, taken, 5) || overlaps(stem, taken, 1)) continue;
          const next: Rect[] = pinVis.filter(o => o.x > v.x && o.x < v.x + 260).map(o => [o.x + lean - v.r, v.tip + tiers[0] - v.r - 6, o.x + lean + v.r, v.tip + tiers[0] + v.r + 6]);
          if (text && show > 0.9 && !overlaps(rl, taken, 5) && !overlaps(rl, next, 2) && Math.abs(x) + w < W / 2 + 10) { tier = q; v.lab = true; taken.push(rh, rl); break; }
          if (!text) { tier = q; taken.push(rh); break; }
        }
        if (!v.lab && text) taken.push([v.x + lean - v.r, v.tip + tier - v.r, v.x + lean + v.r, v.tip + tier + v.r]);
        v.hx = v.x + lean; v.hy = v.tip + tier; v.tip += fall; v.hy += fall;
        const o = n * 4; if (n >= pinB.cap) break;
        p0[o] = v.x; p0[o + 1] = v.tip; p0[o + 2] = v.hx; p0[o + 3] = v.hy; p1[o] = v.col[0]; p1[o + 1] = v.col[1]; p1[o + 2] = v.col[2]; p1[o + 3] = v.r * show; p2[n] = v.hv + (v.n > 1 ? 2 : 0); n++;
        rects.push([Math.min(v.x, v.hx) - 2, v.tip - 4, v.hx + 2, v.hy], [v.hx - v.r, v.hy - v.r, v.hx + v.r, v.hy + v.r]);
        if (v.lab || v.hv) rects.push([v.hx - w, v.hy + v.r + 4, v.hx + w, v.hy + v.r + 32]);
      }
    }
    pinB.count = n; pinB.flush();
  }

  // ---------- labels ----------
  const labRow = new Map<string, number>();
  function drawLabels(f: number, u: number, open: number, rects: Rect[], now: number) {
    const ox = cx(), oy = cy(), PX = (x: number) => x + ox, PY = (y: number) => oy - y;
    labels.begin();
    if (f < 0.35) { // the rack
      host.style.setProperty('--ug-num', clamp(gridScale * 17, 16, 27) + 'px');
      for (let i = 0; i < NC; i++) {
        const p = place(i, f), on = hoverChrom === i || kbChrom === i;
        labels.put('c' + i, { x: PX(p.x), y: PY(p.y + (heightOf(chroms[i]) / 2) * p.s * (1 + sk[i].lift.x * 0.07) + (W < 700 ? 12 : 20)), cls: 'ug-chrom' + (on ? ' hot' : ''), text: chroms[i].id, button: `Chromosome ${chroms[i].id}, ${fmt(chroms[i].geneCount)} genes. Open.` });
      }
      const h = hoverChrom >= 0 && !tug ? hoverChrom : kbChrom;
      if (h >= 0 && f < 0.05) {
        const p = place(h, f), low_ = p.y - (heightOf(chroms[h]) / 2 + 17) * p.s;
        labels.put('ctip', { x: clamp(PX(p.x), 112, W - 112), y: Math.min(PY(low_) + 14, H - 26), cls: 'ug-tip', text: `Chromosome ${chroms[h].id}`, sub: `${fmt(chroms[h].geneCount)} genes, ${Math.round(heightOf(chroms[h]))} million letters` });
      }
    }
    if (f > 0.93 && u < 0.03 && ci >= 0) {
      const p = place(ci, f), h = heightOf(chroms[ci]) / 2;
      labels.put('pull', { x: Math.min(PX(p.x + (coilsA[ci].ax[coilsA[ci].nCoil - 1] + 27) * p.s) + 74, W - 78), y: PY(p.y - (h + 4) * p.s) + (W < 700 ? 13 * p.s + 26 : 0), cls: 'ug-hint', text: 'Pull the thread' });
    }
    if (u > 0.93) {
      const kk = K();
      for (const v of pinVis) {
        if (v.n > 1) labels.put('pc' + v.id, { x: PX(v.hx), y: PY(v.hy), cls: 'ug-count', text: String(v.n) });
        if (v.lab || v.hv) labels.put('p' + v.id, { x: PX(v.hx), y: PY(v.hy + v.r + 18), cls: 'ug-pin', text: v.n > 1 ? `${v.n} pins close together` : v.label, button: `Pin: ${v.label}` });
      }
      // genes: most famous first; forward-strand names above the thread, reverse-strand names below
      const rs = strandR(), halfW = W / 2, cand: { v: GeneVis; p: number }[] = [];
      for (const v of geneVis) if (v.want && v.grow > 0.4) {
        const w = Math.min(v.x1, halfW) - Math.max(v.x0, -halfW); if (w <= 0) continue;
        cand.push({ v, p: v.g.score + (w > 40 ? 0.5 : 0) + Math.min(0.6, w / 900) + (v.labelled ? 0.07 : 0) + (hoverGene === v.g.symbol ? 9 : 0) });
      }
      cand.sort((a, b) => b.p - a.p);
      const L = -PXinv(ins.left + 8), Rr = PXinv(W - ins.right - 8), shown = new Set<string>();
      for (const v of geneVis) v.labelled = false;
      for (const { v } of cand.slice(0, 160)) {
        const hotG = hoverGene === v.g.symbol, wide = Math.min(v.x1, Rr) - Math.max(v.x0, -L), big = wide > 160, font = big ? '750 17px "Figtree Variable"' : '650 14px "Figtree Variable"';
        const w = labels.width(v.g.symbol, font) / 2 + (hotG ? 8 : 0), h = big ? 22 : 18;
        let ax = clamp((Math.max(v.x0, -L) + Math.min(v.x1, Rr)) / 2, v.x0, v.x1);
        const lx = clamp(ax, -L + w, Rr - w); if (Math.abs(lx - ax) > 40) continue;
        const railMode = open > 0.3, side = railMode ? -1 : v.g.strand === '-' ? -1 : 1, wy = wave(ax) + v.y;
        const prefer = labRow.get(v.g.symbol) ?? 0, rows = [prefer, 0, 1, 2, 3, 4];
        for (const row of rows) {
          const base = (rs + 22 * kk) * (railMode ? 0.42 : 1) + 15 * kk + row * 21, y = wy + side * base, line = row > 0 ? base - h / 2 - v.r - 1 : 0;
          const r: Rect = [lx - w, y - h / 2, lx + w, y + h / 2];
          const lr: Rect | null = line > 4 ? [lx - 1, Math.min(wy + side * v.r, y - side * h / 2), lx + 1, Math.max(wy + side * v.r, y - side * h / 2)] : null;
          if (overlaps(r, rects, 4) || (lr && overlaps(lr, rects, 2))) continue;
          rects.push(r); if (lr) rects.push(lr);
          labRow.set(v.g.symbol, row); v.labelled = true; shown.add(v.g.symbol);
          labels.put('g' + v.g.symbol, { x: PX(lx), y: PY(y), cls: 'ug-gene' + (big ? ' big' : '') + (hotG ? ' hot' : '') + (v.g.coding ? '' : ' soft'), text: v.g.symbol, button: `Gene ${v.g.symbol}, ${v.g.name}`, line: line > 4 ? side * (line) : 0 });
          break;
        }
      }
      for (const k of labRow.keys()) if (!shown.has(k)) labRow.delete(k);
      if (hoverBase && open > 0.5) {
        const r = beadRows.find(q => q.pos === hoverBase), b = edit?.pos === hoverBase ? edit.to : refAt(hoverBase);
        if (r) labels.put('btip', { x: clamp(PX(r.x), 90, W - 90), y: PY(wave(r.x) + helixR + 46), cls: 'ug-tip', text: b && b !== 'N' ? `${b} pairs with ${COMP[b]}` : b ? 'Not known' : 'Loading', sub: `letter ${fmt(hoverBase)}` });
      }
    }
    if (labels.end(now)) busy = true;
  }
  const PXinv = (sx: number) => sx - cx();

  // ---------- frame ----------
  let prev = 0, slow = 0, frames = 0, sluggish = false, sharp = false, tried: { dpr: number; ms: number } | null = null;
  const stats = { ms: 0, cpu: 0 };
  function wake() { awakeUntil = Math.max(awakeUntil, performance.now() + 7000); if (!raf && !dead && !document.hidden) { prev = performance.now(); raf = requestAnimationFrame(frame); } }
  function frame(now: number) {
    raf = 0; if (dead || document.hidden) return;
    const t0 = performance.now(), rawDt = (now - prev) / 1000, dt = clamp(rawDt, 0.001, 0.05); prev = now; busy = false;
    if (!reduced.matches) time += dt * smooth(0, 1500, awakeUntil - now); // sway fades out before we stop drawing
    // insets glide
    let insMoving = false;
    for (const k of ['left', 'right', 'top', 'bottom'] as const) { const g = insT[k] - ins[k]; if (Math.abs(g) > 0.3) { ins[k] += g * (reduced.matches ? 1 : 1 - Math.exp(-dt * 10)); insMoving = true; } else ins[k] = insT[k]; }
    if (insMoving) { busy = true; layoutGrid(); }
    motion(clamp(rawDt, 0.001, 0.3), now); // slow machines still arrive on time
    // springs
    sk.forEach((s, i) => {
      const hv = (hoverChrom === i || kbChrom === i) && d < 0.3, tg = tug?.i === i ? tug : null, h = heightOf(chroms[i]);
      step(s.bend, tg ? clamp(tg.dx, -60, 60) : 0, tg ? 260 : 170, tg ? 26 : 7, dt); step(s.str, tg ? clamp(tg.dy, -h * 0.1, 26) : 0, tg ? 260 : 190, tg ? 26 : 8, dt); step(s.lift, hv ? 1 : 0, 260, 15, dt);
      if (Math.abs(s.bend.v) + Math.abs(s.str.v) + Math.abs(s.lift.v) > 0.05) busy = true;
    });
    energy *= Math.exp(-dt * 2.4); if (energy < 0.004) energy = 0; else busy = true;

    const f = clamp(d), u = clamp(d - 1), span = curSpan(), p = ppb();
    const open = d > 2 ? 1 - smooth(Math.log(Math.min(480, uw() / 0.9)), Math.log(1500), Math.log(span)) : 0;
    const wantFlat = d > 2 ? smooth(12, 18, p) : 0; if (flatF > 0 && wantFlat === 0) phase = 0; flatF = wantFlat;
    // twist rides along with the bases when panning
    const dx = (center - lastCenter) * p; lastCenter = center;
    if (d > 2 && Math.abs(dx) < 3000) phase += (dx / plyLambda()) * TAU * (1 - flatF);
    phase = ((phase + Math.PI) % TAU + TAU) % TAU - Math.PI;

    U.uVP.value.set(2 / W, 2 / H, cx() - W / 2, H / 2 - cy());
    U.uWave.value.set(lerp(19, 3.2, smooth(2, 4, d)) * K(), time, reduced.matches ? 0 : energy, uw());
    const so = d < 1 ? lerp(5.5, 15, f) : lerp(lerp(15, 9, u), 8, open); U.uShOff.value.set(so * 0.85, -so);
    groundNow = groundAt();
    ground.u.uG.value.set(...groundNow);
    const shc = open > 0.5 ? deepen(groundNow, -0.085) : deepen(groundNow, -0.125, 1.25); U.uShCol.value.set(...shc);
    labels.root.style.setProperty('--ug-ink', css(toLab(groundNow)[0] < 0.64 ? hex('#FFF6E9') : INK));

    drawSkeins(f, u);
    let lam = 1, beta = 0, pr = 0;
    if (d > 1.0001 && d < 2) drawUnravel(u); else if (d >= 2) ({ lam, beta, pr } = drawThread(open)); else thread.visible(false);
    if (ci >= 0 && d > 1.8) { geneVis = layoutGenes(dt, smooth(0.86, 1, u)); drawSleeves(geneVis, open); } else if (sleeves.count) { geneVis = []; genes.clear(); hits = []; sleeves.count = 0; sleeves.flush(); }
    if (d >= 2) { needSeq(); drawBeads(open, lam, beta, pr); } else if (beads.count) { beads.count = 0; beads.flush(); }
    const rects: Rect[] = [];
    if (open > 0.05) rects.push([-W, -helixR - pr - 8, W, helixR + pr + 8]);
    drawPins(ci >= 0 ? smooth(0.9, 1, u) : 0, open, rects);
    drawLabels(f, u, open, rects, now);
    const cpu = performance.now() - t0;
    gl.render(scene, cam);
    emitView();
    stats.cpu = lerp(stats.cpu, cpu, 0.1); stats.ms = lerp(stats.ms, rawDt * 1000, 0.1);
    // adaptive resolution if a machine cannot keep up
    if (opts.quality !== 'high' && rawDt < 0.3) {
      slow = frames++ ? lerp(slow, rawDt * 1000, 0.04) : rawDt * 1000;
      const setDpr = (v: number) => { dpr = v; gl.setPixelRatio(dpr); gl.setSize(W, H, false); frames = 0; };
      if (tried && frames > 80) { if (slow > tried.ms * 0.88) { sharp = true; setDpr(tried.dpr); } tried = null; } // fewer pixels did not help: the browser is capping frames, so stay sharp
      else if (!tried && !sharp && frames > 80 && slow > 27 && dpr > 1) { tried = { dpr, ms: slow }; setDpr(Math.max(1, dpr - 0.35)); }
      if (slow > 70 && frames > 80) sluggish = true;
    } // no real graphics card: stop swaying when nobody is touching it
    if (flight || busy || Math.abs(td - d) > 1e-5 || Math.abs(vel) > 2 || (!reduced.matches && !sluggish && now < awakeUntil) || (reduced.matches && now < lastInput + 900)) raf = requestAnimationFrame(frame);
  }

  function motion(dt: number, now: number) {
    const d0 = d;
    if (flight) {
      const fl = flight; fl.t += dt / fl.dur; const p = Math.min(1, fl.t); fl.at(p); td = d; lastInput = now;
      if (p >= 1) { flight = null; fl.done(); }
    } else {
      const idle = now - lastInput;
      if (!drag && !pinch && idle > 420 && td < 1.999 && td > 0.001 && Math.abs(td - Math.round(td)) > 0.001) { // never rest half way
        const fr = td - Math.floor(td); td = lastDir > 0 ? (fr > 0.12 ? Math.ceil(td) : Math.floor(td)) : fr < 0.88 ? Math.floor(td) : Math.ceil(td);
      }
      td = clamp(td, 0, ci >= 0 ? dMax() : 0);
      const settle = idle > 420 && td < 2.001 ? 5.5 : 14;
      if (Math.abs(td - d) > 1e-5) { d += (td - d) * (reduced.matches ? 1 : 1 - Math.exp(-dt * settle)); if (Math.abs(td - d) < 1e-5) d = td; busy = true; }
      if (d <= 2) { center = len() / 2; if (td <= 2) anchor = null; }
      else {
        if (anchor) center = anchor.bp - anchor.px / ppb();
        if (Math.abs(vel) > 2 && !drag) { center -= (vel * dt) / ppb(); vel *= Math.exp(-dt * 4.2); anchor = null; } else if (!drag) vel = 0;
        const c = clampC(center); if (c !== center && Math.abs(vel) > 200) energy = Math.min(1, energy + 0.3); if (c !== center) vel = 0; center = c;
      }
      if (d < 0.004 && td === 0 && ci >= 0) { setChrom(-1); d = 0; }
    }
    if (d > 1 && d0 > 1 && d < 2.4) energy = Math.min(1.1, energy + Math.abs(d - d0) * (d0 < 2 && d >= 2 ? 26 : 0.35));
  }

  // ---------- picking ----------
  function pick(sx: number, sy: number): Hit {
    const x = sx - cx(), y = cy() - sy;
    if (d < 0.5) {
      for (let i = 0; i < NC; i++) { const p = place(i, clamp(d)); if (Math.abs(x - p.x) < (HALF_W + 4) * p.s && Math.abs(y - p.y - 8) < (heightOf(chroms[i]) / 2 + 4) * p.s + 16) return { kind: 'chrom', i }; }
      return null;
    }
    if (d < 1.5) { const p = place(ci, clamp(d)); return Math.abs(x - p.x) < (HALF_W + 14) * p.s && Math.abs(y - p.y) < (heightOf(chroms[ci]) / 2 + 16) * p.s ? { kind: 'chrom', i: ci } : null; }
    for (const v of [...pinVis].reverse()) if (Math.hypot(x - v.hx, y - v.hy) < v.r + (phone ? 10 : 5)) return { kind: 'pin', id: v.id, ids: v.ids };
    if (beadRows.length && ppb() > 5) {
      const w = wave(x); if (Math.abs(y - w) < helixR + 16) { const pos = clamp(Math.round(center + x / ppb()), 1, len()); return { kind: 'base', pos }; }
    }
    for (let i = hits.length - 1; i >= 0; i--) { const h = hits[i]; if (Math.abs(x - h.x) < h.w + 3 && Math.abs(y - wave(x) - h.y) < h.r) return h.h; }
    return Math.abs(y - wave(x)) < 34 && x > X(0) && x < X(len()) ? { kind: 'thread' } : null;
  }
  const fromLabel = (t: EventTarget | null): Hit => {
    const key = (t as HTMLElement | null)?.closest?.('[data-key]')?.getAttribute('data-key'); if (!key) return null;
    if (/^c\d+$/.test(key)) return { kind: 'chrom', i: +key.slice(1) };
    if (key[0] === 'g') { const v = genes.get(key.slice(1)); return v ? { kind: 'gene', v } : null; }
    if (key[0] === 'p' && key !== 'pull') { const v = pinVis.find(q => q.id === key.slice(1)); return v ? { kind: 'pin', id: v.id, ids: v.ids } : null; }
    return null;
  };
  function activate(h: Hit, sx: number): boolean {
    if (!h) return false;
    if (h.kind === 'chrom') {
      if (d < 0.5) { const id = chroms[h.i].id; void flyTo({ chrom: id }); emit('pickChrom', id); } else void flyTo({ chrom: chroms[ci].id, span: len() });
    } else if (h.kind === 'gene') { void flyGene(h.v.g); emit('pickGene', h.v.g); }
    else if (h.kind === 'pin') {
      const v = pinVis.find(q => q.id === h.id);
      if (v && v.n > 1 && v.hi - v.lo > 2 && d < dMax() - 0.05) void flyTo({ chrom: chroms[ci].id, center: (v.lo + v.hi) / 2, span: Math.max(60, (v.hi - v.lo) * 1.8) });
      else emit('pickPin', h.id);
    } else if (h.kind === 'base') { const r = edit?.pos === h.pos ? edit.to : refAt(h.pos); emit('pickBase', { pos: h.pos, base: r ?? 'N' }); }
    else { const bp = center + (sx - cx()) / ppb(); void flyTo({ chrom: chroms[ci].id, center: bp, span: Math.max(uw() / maxPpb(), curSpan() / 7) }); }
    return true;
  }
  function hover(h: Hit) {
    hot = h; hoverChrom = h?.kind === 'chrom' && d < 0.5 ? h.i : -1; if (hoverChrom >= 0) kbChrom = -1;
    hoverGene = h?.kind === 'gene' ? h.v.g.symbol : ''; hoverPin = h?.kind === 'pin' ? h.id : ''; hoverBase = h?.kind === 'base' ? h.pos : 0;
    host.classList.toggle('is-hot', !!h && !drag);
  }

  // ---------- input ----------
  let drag: { x: number; y: number; d: number; moved: boolean; hit: Hit; t: number; lx: number; touch: boolean } | null = null;
  let pinch: { dist: number; d: number; bp: number } | null = null;
  const ptrs = new Map<number, { x: number; y: number }>();
  let lastTap = { t: 0, x: 0, y: 0, miss: false };
  const local = (e: MouseEvent) => { const r = host.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const zoomAt = (sx: number, dd: number) => { // change depth while keeping the base under the pointer still
    if (ci < 0 && dd > 0) { let b = 1e9, bi = 0; slots.forEach((s, i) => { const q = Math.hypot(s.x - (ptr.x - cx()), (s.y - (cy() - ptr.y)) * 0.6); if (q < b) { b = q; bi = i; } }); setChrom(bi); hoverChrom = -1; emit('pickChrom', chroms[bi].id); }
    lastDir = dd > 0 ? 1 : -1; td = clamp(td + dd, 0, ci >= 0 ? dMax() : 0);
    const px = clamp(sx - cx(), -uw() / 2, uw() / 2);
    anchor = td > 2 ? { bp: center + px / ppb(), px } : null; if (d <= 2 && td > 2) anchor = { bp: len() / 2 + px / (uw() / len()), px };
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault(); if (flight) cancelFlight(); vel = 0; lastInput = performance.now(); wake();
    const m = local(e); ptr = { ...m, in: true };
    const unit = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? 400 : 1; let dy = clamp((e.ctrlKey ? 1 : -1) * e.deltaY * unit, -180, 180) /* scroll down dives in; pinch keeps its usual sense */; const wx = e.deltaX * unit;
    if (d >= 1.98 && (Math.abs(wx) > Math.abs(dy) * 1.2 || e.shiftKey)) { anchor = null; center = clampC(center + (Math.abs(wx) > Math.abs(dy) ? wx : dy) / ppb()); return; }
    if (e.ctrlKey) dy *= 5;
    const rate = td < 2 && !(td === 2 && dy < 0) ? 0.0024 : 0.00125; zoomAt(m.x, -dy * (td <= 2 && dy > 0 ? 0.0024 : rate)); hover(null);
  };
  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const m = local(e); ptrs.set(e.pointerId, m); ptr = { ...m, in: true }; host.setPointerCapture(e.pointerId);
    takeOver(); anchor = null;
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, d, bp: center + ((a.x + b.x) / 2 - cx()) / ppb() }; if (drag) drag.moved = true; tug = null; return; }
    drag = { ...m, d, moved: false, hit: fromLabel(e.target) ?? pick(m.x, m.y), t: performance.now(), lx: m.x, touch: e.pointerType === 'touch' };
    if (drag.hit?.kind === 'chrom' && d < 0.1) hover(drag.hit);
    host.focus({ preventScroll: true });
  };
  const onMove = (e: PointerEvent) => {
    const m = local(e), was = ptr; ptr = { ...m, in: true };
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, m);
    awakeUntil = Math.max(awakeUntil, performance.now() + 7000);
    if (pinch && ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()], r = Math.log((Math.hypot(a.x - b.x, a.y - b.y) || 1) / pinch.dist), mx = (a.x + b.x) / 2; ptr = { x: mx, y: (a.y + b.y) / 2, in: true };
      let nd = pinch.d; let left = r; // coiled stages take a bigger pinch per step than the deep zoom
      if (left > 0 && nd < 2) { const use = Math.min(left, (2 - nd) / 1.25); nd += use * 1.25; left -= use; }
      if (left > 0 || nd > 2) { const zz = nd + left / 4; if (zz >= 2) { nd = zz; left = 0; } else { left += (nd - 2) * 4; nd = 2; } }
      if (left < 0) nd += left * 1.25;
      lastInput = performance.now(); if (ci < 0 && nd > 0) zoomAt(mx, 0.001); lastDir = nd > d ? 1 : -1; td = clamp(nd, 0, ci >= 0 ? dMax() : 0);
      anchor = td > 2 && d > 2 ? { bp: pinch.bp, px: mx - cx() } : null; wake(); return;
    }
    if (drag) {
      const dx = m.x - drag.x, dy = m.y - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > (drag.touch ? 9 : 5)) { drag.moved = true; host.classList.add('is-drag'); if (d >= 0.1) hover(null); }
      if (drag.moved) {
        lastInput = performance.now();
        if (d < 0.1 && ci < 0) { if (drag.hit?.kind === 'chrom') tug = { i: drag.hit.i, dx: dx / gridScale * 0.8, dy: dy / gridScale * 0.5 }; }
        else if (drag.d < 1.9) { const pull = (dx + dy * 0.8) / (Math.min(uw(), 900) * 0.62), nd = clamp(drag.d + pull, 0.6, 2); lastDir = nd > td ? 1 : nd < td ? -1 : lastDir; td = nd; }
        else {
          const mv = m.x - drag.lx, now = performance.now(), q = Math.max(1, now - drag.t); center = clampC(center - mv / ppb());
          vel = lerp(vel, (mv / q) * 1000, 0.35); drag.t = now; drag.lx = m.x;
        }
      }
      wake(); return;
    }
    // brushing across the thread plucks it
    if (d >= 2 && curSpan() > 3000 && was.in && e.pointerType === 'mouse') { const a = cy() - was.y - wave(was.x - cx()), b = cy() - m.y - wave(m.x - cx()); if (a * b < 0) energy = Math.min(0.7, energy + clamp(Math.abs(m.y - was.y) / 70, 0.05, 0.4)); }
    hover(fromLabel(e.target) ?? pick(m.x, m.y)); wake();
  };
  const onUp = (e: PointerEvent) => {
    ptrs.delete(e.pointerId); host.classList.remove('is-drag');
    if (pinch) { if (ptrs.size < 2) pinch = null; if (!ptrs.size) drag = null; else { const p = [...ptrs.values()][0]; drag = { ...p, d, moved: true, hit: null, t: performance.now(), lx: p.x, touch: true }; } anchor = null; td = d; lastInput = performance.now(); wake(); return; }
    const g = drag; drag = null; tug = null; lastInput = performance.now(); wake();
    if (!g || e.type === 'pointercancel') return;
    if (g.moved) { if (d >= 1.95 && g.d >= 1.9) { if (performance.now() - g.t > 90) vel = 0; vel = clamp(vel, -4500, 4500); } else vel = 0; return; }
    vel = 0; const now = performance.now(), dbl = now - lastTap.t < 340 && Math.hypot(g.x - lastTap.x, g.y - lastTap.y) < 26;
    if (dbl && lastTap.miss) { lastTap.t = 0; zoomStep(-1); return; } // double click on empty space steps out
    const did = dbl ? true : activate(g.hit, g.x); lastTap = { t: now, x: g.x, y: g.y, miss: !did };
  };
  const onLeave = () => { ptr.in = false; if (!drag) { hover(null); wake(); } };
  const onClick = (e: MouseEvent) => { if (e.detail === 0) { const h = fromLabel(e.target); if (h) { activate(h, W / 2); host.focus({ preventScroll: true }); } } }; // keyboard activation of labels
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement; if (t !== document.body && !host.contains(t)) return; // leave the page's own controls alone
    const k = e.key; let used = true;
    if (k === 'Escape') zoomStep(-1);
    else if (k === '+' || k === '=' || k === '-' || k === '_') {
      const s = k === '+' || k === '=' ? 1 : -1; if (flight) cancelFlight(); lastInput = performance.now(); if (!ptr.in) ptr = { x: cx(), y: cy(), in: false };
      if (d < 1.99 || (d < 2.02 && s < 0)) zoomStep(s as 1 | -1); else zoomAt(cx(), s * 0.24);
    } else if (k.startsWith('Arrow')) {
      if (d < 0.5) { const c = kbChrom < 0 ? (hoverChrom < 0 ? 0 : hoverChrom) : clamp(kbChrom + ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[k] ?? 0), 0, NC - 1); if (c !== kbChrom) sk[c].bend.v += 50; kbChrom = c; hoverChrom = -1; }
      else if (k === 'ArrowLeft' || k === 'ArrowRight') { const s = k === 'ArrowRight' ? 1 : -1; if (d < 1.9) { if (s > 0) zoomStep(1); } else panBy(s * 0.35); }
      else zoomStep(k === 'ArrowDown' ? 1 : -1);
    } else if (k === 'Enter' && t.tagName !== 'BUTTON') zoomStep(1);
    else used = false;
    if (used) { e.preventDefault(); wake(); }
  };
  const onVis = () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else wake(); };
  host.addEventListener('wheel', onWheel, { passive: false }); host.addEventListener('pointerdown', onDown); host.addEventListener('pointermove', onMove);
  host.addEventListener('pointerup', onUp); host.addEventListener('pointercancel', onUp); host.addEventListener('pointerleave', onLeave); host.addEventListener('click', onClick);
  const noGesture = (e: Event) => e.preventDefault(); host.addEventListener('gesturestart', noGesture);
  window.addEventListener('keydown', onKey); document.addEventListener('visibilitychange', onVis);
  const lost = (e: Event) => e.preventDefault(); gl.domElement.addEventListener('webglcontextlost', lost); gl.domElement.addEventListener('webglcontextrestored', wake);

  function resize() {
    W = Math.max(1, host.clientWidth); H = Math.max(1, host.clientHeight);
    dpr = Math.min(2, window.devicePixelRatio || 1); if (low) dpr = Math.min(dpr, 1.75);
    gl.setPixelRatio(dpr); gl.setSize(W, H, false); layoutGrid(); d = td = Math.min(d, ci >= 0 ? dMax() : 0); wake();
  }
  const ro = new ResizeObserver(resize); ro.observe(host);
  resize();
  void atlas.ready.then(wake);
  void Promise.all([document.fonts.load('650 14px "Figtree Variable"'), document.fonts.load('24px "Bagel Fat One"')]).then(() => { labels.clearWidths(); wake(); }, () => {});

  const api: Engine & { stats: typeof stats } = {
    stats, view, flyTo, zoomStep, panBy,
    setPins(list) {
      const now = performance.now(), old = new Map(pins.map(p => [p.p.id, p.born]));
      const s = [...list].sort((a, b) => a.pos - b.pos);
      pins = s.map((p, i) => ({ p, born: old.get(p.id) ?? now + Math.min(700, i * 26), col: hex(/^#[0-9a-f]{6}$/i.test(p.color ?? '') ? p.color! : '#E8325A') })); wake();
    },
    setEdit(e) {
      const now = performance.now();
      if (e && edit && e.pos === edit.pos) { if (e.to !== edit.to) edit = { ...e, from: edit.to, born: now }; }
      else { undo = edit ? { pos: edit.pos, from: edit.to, born: now } : null; edit = e ? { ...e, from: null, born: now } : null; }
      wake();
    },
    setInsets(px) { insT = { ...px }; if (frames < 3 && !raf) Object.assign(ins, px); layoutGrid(); wake(); },
    on(ev: string, cb: (a: never) => void) { subs[ev].add(cb); return () => { subs[ev].delete(cb); }; },
    destroy() {
      dead = true; cancelAnimationFrame(raf); clearTimeout(seqTimer); if (flight) { flight.done(); flight = null; } ro.disconnect();
      window.removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', onVis);
      scene.traverse(o => { const m = o as unknown as { geometry?: { dispose(): void }; material?: { dispose(): void } }; m.geometry?.dispose(); m.material?.dispose(); });
      [skeins.tex, thread.tex, bands, xf.tex, atlas.tex].forEach(t => t.dispose()); gl.dispose(); host.remove();
    },
  };
  return api;
}

/** Keeps the rest of the site working when there is no WebGL. */
function nullEngine(host: HTMLElement): Engine {
  return {
    view: () => ({ level: 'all', chrom: null, center: 0, span: 0, unravel: 0 }), flyTo: () => Promise.resolve(), zoomStep() {}, panBy() {}, setPins() {}, setEdit() {}, setInsets() {},
    on: () => () => {}, destroy() { host.remove(); },
  };
}
