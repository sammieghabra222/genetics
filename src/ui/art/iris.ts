// A procedural iris. Fibres are drawn once into an unrolled (angle x radius) texture; each frame the texture is
// wrapped round the current pupil, so fibres really stretch and squash as the pupil reacts.
import { clamp, h, isTouch, mix, reduced, rgb, smooth, ticker } from '../dom';
import type { Art } from './index';

const TW = 1536, TH = 160;
type Tex = { fibre: Uint8ClampedArray; pigment: Uint8ClampedArray };

function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function plane(draw: (g: CanvasRenderingContext2D) => void): Uint8ClampedArray {
  const c = h('canvas', { width: TW, height: TH });
  const g = c.getContext('2d', { willReadFrequently: true })!;
  draw(g);
  const d = g.getImageData(0, 0, TW, TH).data;
  const out = new Uint8ClampedArray(TW * TH);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4];
  return out;
}

function makeTexture(): Tex {
  const r = rng(12913832);
  const wrap = (g: CanvasRenderingContext2D, fn: () => void): void => {
    for (const dx of [-TW, 0, TW]) { g.save(); g.translate(dx, 0); fn(); g.restore(); }
  };
  const collar = (x: number): number => TH * (0.27 + 0.022 * Math.sin((x / TW) * Math.PI * 2 * 5) + 0.016 * Math.sin((x / TW) * Math.PI * 2 * 13 + 1) + 0.012 * Math.sin((x / TW) * Math.PI * 2 * 29));
  const fibre = plane((g) => {
    g.fillStyle = 'rgb(70,70,70)';
    g.fillRect(0, 0, TW, TH);
    g.lineCap = 'round';
    const strand = (x0: number, y0: number, y1: number, w: number, v: number, drift: number): void => {
      const p = new Path2D();
      const ph = r() * 6.3, f = 1 + r() * 2;
      for (let k = 0; k <= 10; k++) {
        const t = k / 10;
        const x = x0 + drift * t + Math.sin(ph + t * f * 3) * w * 1.1, y = mix(y0, y1, t);
        if (k) p.lineTo(x, y); else p.moveTo(x, y);
      }
      wrap(g, () => {
        g.lineWidth = w + 2.4; g.strokeStyle = `rgba(16,16,16,.42)`; g.stroke(p);
        g.lineWidth = w; g.strokeStyle = `rgb(${v},${v},${v})`; g.stroke(p);
      });
    };
    // outer fibres, back to front
    for (let i = 0; i < 520; i++) {
      const front = i / 520;
      const x = r() * TW;
      strand(x, collar(x) - 4 + r() * 6, TH * (0.86 + r() * 0.2), 1.6 + r() * 2.6, mix(80, 215, front) * (0.75 + r() * 0.35), (r() - 0.5) * 34);
    }
    // crypts: lens-shaped gaps just outside the collarette
    for (let i = 0; i < 26; i++) {
      const x = r() * TW, y = TH * (0.36 + r() * 0.16), w = 5 + r() * 11, l = TH * (0.05 + r() * 0.08);
      wrap(g, () => {
        g.beginPath(); g.moveTo(x, y - l); g.quadraticCurveTo(x + w, y, x + 2, y + l * 1.3); g.quadraticCurveTo(x - w, y, x, y - l);
        g.fillStyle = 'rgba(22,22,22,.62)'; g.fill();
        g.lineWidth = 2; g.strokeStyle = 'rgba(225,225,225,.55)'; g.stroke();
      });
    }
    // contraction furrows
    for (const t of [0.6, 0.74, 0.85]) {
      let x = 0;
      while (x < TW) {
        const len = 90 + r() * 190, y = TH * t + (r() - 0.5) * 8;
        const a = x;
        wrap(g, () => { g.beginPath(); g.moveTo(a, y); g.quadraticCurveTo(a + len / 2, y + 5, a + len, y); g.lineWidth = 3; g.strokeStyle = 'rgba(20,20,20,.24)'; g.stroke(); });
        x += len + 30 + r() * 80;
      }
    }
    // inner ring of finer fibres, then the collarette on top
    for (let i = 0; i < 420; i++) {
      const x = r() * TW;
      strand(x, -4, collar(x) + 2, 1.2 + r() * 1.7, 95 + r() * 120, (r() - 0.5) * 10);
    }
    for (let i = 0; i < 230; i++) {
      const x = (i / 230) * TW + r() * 5, y = collar(x);
      wrap(g, () => {
        g.beginPath(); g.moveTo(x - 5, y + (r() - 0.5) * 7); g.quadraticCurveTo(x, y - 5, x + 6, y + (r() - 0.5) * 7);
        g.lineWidth = 3.4; g.strokeStyle = `rgba(${200 + r() * 50},0,0,.75)`; g.stroke();
      });
    }
  });
  const pigment = plane((g) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, TW, TH);
    const grd = g.createLinearGradient(0, 0, 0, TH);
    grd.addColorStop(0, 'rgb(255,0,0)'); grd.addColorStop(0.3, 'rgb(215,0,0)'); grd.addColorStop(0.55, 'rgb(60,0,0)'); grd.addColorStop(1, 'rgb(0,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, TW, TH);
    for (let i = 0; i < 90; i++) {
      const x = r() * TW, l = TH * (0.3 + r() * 0.45), w = 6 + r() * 20;
      wrap(g, () => { g.beginPath(); g.moveTo(x - w, TH * 0.15); g.quadraticCurveTo(x, l * 1.2, x + 2, l + TH * 0.2); g.quadraticCurveTo(x + w * 0.4, l, x + w, TH * 0.15); g.fillStyle = `rgba(230,0,0,${0.12 + r() * 0.3})`; g.fill(); });
    }
  });
  return { fibre, pigment };
}
let texture: Tex | null = null;

// deep = between fibres, mid, light = fibre crests, amber = pigment near the pupil, rim = limbal ring
const EYES = [
  { deep: '#2A1008', mid: '#7A3A14', light: '#C9762F', amber: '#B0581C', rim: '#1F0C0A' },
  { deep: '#23381F', mid: '#6B8442', light: '#C6CE83', amber: '#B9742A', rim: '#1D2B26' },
  { deep: '#123A66', mid: '#4C8FC9', light: '#D3EDFA', amber: '#8FB9CE', rim: '#12284F' },
].map((p) => ({ deep: rgb(p.deep), mid: rgb(p.mid), light: rgb(p.light), amber: rgb(p.amber), rim: rgb(p.rim) }));
const PIGMENT = [0.45, 0.95, 0.16];

export function irisArt(): Art {
  const tex = (texture ??= makeTexture());
  const W = 368, H = 224, R = 92;
  const dpr = Math.min(2, Math.max(1.5, devicePixelRatio || 1));
  const canvas = h('canvas', { width: W * dpr, height: H * dpr, class: 'art-canvas' });
  const el = h('div', { class: 'art art-iris' }, canvas);
  const g = canvas.getContext('2d')!;

  // per-pixel lookup for the iris disc
  const D = Math.ceil(R * 2 * dpr), rad = D / 2;
  const disc = h('canvas', { width: D, height: D });
  const dg = disc.getContext('2d')!;
  const img = dg.createImageData(D, D);
  const angle = new Uint16Array(D * D), radius = new Float32Array(D * D);
  for (let y = 0; y < D; y++) for (let x = 0; x < D; x++) {
    const dx = x + 0.5 - rad, dy = y + 0.5 - rad, i = y * D + x;
    radius[i] = Math.hypot(dx, dy) / rad;
    angle[i] = Math.floor(((Math.atan2(dy, dx) / (Math.PI * 2)) + 1) * TW) % TW;
  }

  let x = 0, target = 0, pupil = 0.36, pupilTo = 0.36, gx = 0, gy = 0, tx = 0, ty = 0, lid = 0, blinkAt = 0, painted = '';
  const lut = new Float32Array(64 * 3);

  function paintDisc(): void {
    const key = `${x.toFixed(3)}|${pupil.toFixed(4)}`;
    if (key === painted) return;
    painted = key;
    const i0 = Math.min(1, Math.floor(x)), t = smooth(x - i0), a = EYES[i0], b = EYES[i0 + 1];
    const m = (k: keyof typeof a, c: number): number => mix(a[k][c], b[k][c], t);
    for (let q = 0; q < 64; q++) for (let c = 0; c < 3; c++) {
      const u = q / 63;
      lut[q * 3 + c] = u < 0.5 ? mix(m('deep', c), m('mid', c), u * 2) : mix(m('mid', c), m('light', c), u * 2 - 1);
    }
    const am = [0, 1, 2].map((c) => m('amber', c)), rim = [0, 1, 2].map((c) => m('rim', c)), pg = mix(PIGMENT[i0], PIGMENT[i0 + 1], t);
    const px = img.data, inv = 1 / (1 - pupil);
    for (let i = 0; i < radius.length; i++) {
      const r = radius[i], o = i * 4;
      if (r > 1.004) { px[o + 3] = 0; continue; }
      const edge = clamp((r - pupil) * rad + 0.5, 0, 1);
      if (edge === 0) { px[o] = 18; px[o + 1] = 9; px[o + 2] = 28; px[o + 3] = 255; continue; }
      const v = clamp((r - pupil) * inv, 0, 0.999), row = Math.floor(v * TH) * TW + angle[i];
      const f = tex.fibre[row], q = (f >> 2) * 3;
      const p = (tex.pigment[row] / 255) * pg * (0.45 + f / 330);
      // limbal ring outside, soft dark ruff inside
      const ring = smooth((v - 0.8) / 0.2) * 0.86, ruff = (1 - smooth(v / 0.07)) * 0.7;
      const dark = Math.max(ring, ruff);
      for (let c = 0; c < 3; c++) {
        let k = lut[q + c];
        k += (am[c] * (0.55 + f / 300) - k) * p;
        k += (rim[c] - k) * dark;
        px[o + c] = k * edge + (c === 2 ? 28 : c ? 9 : 18) * (1 - edge);
      }
      px[o + 3] = 255 * clamp((1 - r) * rad + 0.5, 0, 1);
    }
    dg.putImageData(img, 0, 0);
  }

  const cx = W / 2, cy = 118;
  function almond(close: number): Path2D {
    const top = mix(-104, 46, close), bot = 78, w = 158;
    const p = new Path2D();
    p.moveTo(cx - w, cy + 16);
    p.bezierCurveTo(cx - w * 0.62, cy + top * 0.98, cx + w * 0.5, cy + top * 1.12, cx + w, cy + 2);
    p.bezierCurveTo(cx + w * 0.6, cy + bot * 1.06, cx - w * 0.52, cy + bot * 1.2, cx - w, cy + 16);
    return p;
  }

  function draw(): void {
    paintDisc();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#F4A98F'; g.fillRect(0, 0, W, H);
    // folded paper above the lid
    g.fillStyle = '#EC957A';
    g.beginPath(); g.moveTo(0, 74); g.bezierCurveTo(90, -14, 262, -34, W, 50); g.lineTo(W, 74); g.bezierCurveTo(262, 2, 96, 14, 0, 104); g.fill();
    const eye = almond(lid);
    g.save(); g.translate(0, 5); g.fillStyle = '#D97C62'; g.fill(eye); g.restore();
    g.save();
    g.clip(eye);
    g.fillStyle = '#FFF9F0'; g.fillRect(0, 0, W, H);
    const ix = cx + gx * 26, iy = cy - 8 + gy * 13;
    g.drawImage(disc, ix - R, iy - R, R * 2, R * 2);
    // catchlights move a little less than the eye, like a real reflection
    g.fillStyle = 'rgba(255,255,255,.94)';
    g.save(); g.translate(cx + gx * 14 - 30, cy - 38 + gy * 6); g.rotate(-0.2);
    g.beginPath(); g.ellipse(0, 0, 17, 13, -0.55, 0, 7); g.fill(); g.restore();
    g.beginPath(); g.arc(cx + gx * 14 + 34, cy + 26 + gy * 6, 5.5, 0, 7); g.fillStyle = 'rgba(255,255,255,.6)'; g.fill();
    // hard shadow of the lid across the eye
    g.save(); g.fillStyle = 'rgba(43,23,68,.24)';
    const sh = new Path2D(); sh.rect(-50, -200, W + 100, 700);
    const low = new DOMMatrix().translate(0, 15); sh.addPath(eye, low);
    g.fill(sh, 'evenodd'); g.restore();
    g.restore();
    // upper lash line: one tapered cut of ink paper
    const top = mix(-104, 46, lid), w = 158;
    g.fillStyle = '#2B1744'; g.beginPath();
    g.moveTo(cx - w - 3, cy + 17);
    g.bezierCurveTo(cx - w * 0.62, cy + top * 0.98 - 3, cx + w * 0.5, cy + top * 1.12 - 4, cx + w + 13, cy - 7);
    g.bezierCurveTo(cx + w * 0.52, cy + top * 1.12 + 7, cx - w * 0.6, cy + top * 0.98 + 6, cx - w - 3, cy + 17);
    g.fill();
  }

  const loop = ticker((dt, now) => {
    const k = 1 - Math.exp(-dt * 5), kp = 1 - Math.exp(-dt * 6);
    x += (target - x) * k; pupil += (pupilTo - pupil) * kp;
    gx += (tx - gx) * (1 - Math.exp(-dt * 9)); gy += (ty - gy) * (1 - Math.exp(-dt * 9));
    const b = (now - blinkAt) / 260;
    lid = b >= 0 && b < 1 ? Math.sin(b * Math.PI) : 0;
    const busy = Math.abs(target - x) + Math.abs(pupilTo - pupil) * 4 + Math.abs(tx - gx) + Math.abs(ty - gy) > 0.004 || (b >= 0 && b < 1);
    if (!busy) { x = target; pupil = pupilTo; lid = 0; }
    draw();
    return busy;
  });

  const onMove = (e: PointerEvent): void => {
    const r = canvas.getBoundingClientRect();
    if (!r.width) return;
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy);
    tx = (dx / (d + 160)) * 1.1; ty = (dy / (d + 160)) * 1.1;
    // the pointer behaves like a small lamp: close by, the pupil shrinks
    pupilTo = clamp(0.24 + (d / 520) * 0.24, 0.24, 0.46);
    loop.wake();
  };
  let timer = 0;
  if (!reduced()) {
    addEventListener('pointermove', onMove, { passive: true });
    if (isTouch()) addEventListener('pointerdown', onMove, { passive: true });
    timer = window.setInterval(() => { if (!document.hidden && canvas.isConnected) { blinkAt = performance.now(); loop.wake(); } }, 6200);
  }
  draw();
  return {
    el,
    set(v, jump) { target = v; if (jump || reduced()) x = v; pupilTo = clamp(pupilTo, 0.24, 0.46); loop.wake(); },
    destroy() { loop.stop(); clearInterval(timer); removeEventListener('pointermove', onMove); removeEventListener('pointerdown', onMove); },
  };
}
