// Small paper-and-yarn pictures, drawn as SVG and driven by one number.
import { attr, clamp, mix, ramp, s, smooth } from '../dom';
import type { Picture } from './index';

const INK = '#2B1744';
const n1 = (v: number): string => v.toFixed(1);
const shade = (kids: SVGElement[], cls = 'cut'): SVGGElement => s('g', { class: cls }, ...kids);
const wave = (t: number, sp: number, ph: number): number => Math.sin(t * sp + ph);

/** Milk sugar pairs in a glass, snipped apart (x 0 = joined and fizzing, 1 = snipped). */
export const milk: Picture = (svg) => {
  const glass = 'M96 24 L262 24 L246 192 Q245 202 235 202 L123 202 Q113 202 112 192 Z';
  svg.append(s('defs', null, s('clipPath', { id: 'milk-clip' }, s('path', { d: glass }))));
  svg.append(s('ellipse', { cx: 190, cy: 205, rx: 88, ry: 8, fill: INK, opacity: 0.16 }));
  svg.append(shade([s('path', { d: glass, fill: '#D9E8FF' })]));
  const body = s('path', { fill: '#FFFDF8' });
  const pairs = Array.from({ length: 7 }, (_, i) => {
    const bar = s('line', { stroke: INK, 'stroke-width': 5, 'stroke-linecap': 'round' });
    const a = s('circle', { r: 8.5, fill: '#FFC93C' }), b = s('circle', { r: 8.5, fill: '#FF8A6B' });
    const cutL = s('path', { d: '', fill: 'none', stroke: '#E8325A', 'stroke-width': 3.5, 'stroke-linecap': 'round' });
    return { g: s('g', null, bar, a, b, cutL), bar, a, b, cutL, i };
  });
  const gas = Array.from({ length: 9 }, () => s('circle', { fill: '#A9C8F5' }));
  svg.append(s('g', { 'clip-path': 'url(#milk-clip)' }, body, ...gas, ...pairs.map((p) => p.g)));
  svg.append(s('path', { d: 'M112 40 L123 150', stroke: '#FFFFFF', 'stroke-width': 7, 'stroke-linecap': 'round', opacity: 0.9 }));
  // straw
  svg.append(shade([s('path', { d: 'M216 150 L238 2 L272 -14', fill: 'none', stroke: '#E8325A', 'stroke-width': 11, 'stroke-linejoin': 'round' })], 'cut straw'));
  const POS = [[142, 90], [190, 86], [157, 126], [205, 126], [146, 164], [192, 170], [224, 160]];
  return (x, t) => {
    const top = 58;
    let d = `M84 ${top}`;
    for (let i = 0; i <= 8; i++) d += ` L${84 + i * 24} ${n1(top + wave(t, 1.6, i) * 2.2)}`;
    attr(body, { d: d + ' L280 230 L84 230 Z' });
    for (const p of pairs) {
      const [px, py] = POS[p.i], k = smooth(x * 1.7 - p.i * 0.1);
      const cx = px + wave(t, 0.7, p.i * 2) * 2.5, cy = py + wave(t, 0.9, p.i) * 3;
      const ang = p.i * 1.1 + wave(t, 0.4, p.i) * 0.15, r = mix(10, 15, k);
      const ox = Math.cos(ang) * r, oy = Math.sin(ang) * r;
      attr(p.a, { cx: n1(cx - ox), cy: n1(cy - oy) }); attr(p.b, { cx: n1(cx + ox), cy: n1(cy + oy) });
      attr(p.bar, { x1: n1(cx - ox), y1: n1(cy - oy), x2: n1(cx + ox), y2: n1(cy + oy), opacity: k > 0.35 ? 0 : 1 });
      const nx = -Math.sin(ang) * 6, ny = Math.cos(ang) * 6;
      attr(p.cutL, { d: `M${n1(cx - nx)} ${n1(cy - ny)} L${n1(cx + nx)} ${n1(cy + ny)}`, opacity: n1(k > 0.35 ? 1 : 0) });
    }
    gas.forEach((c, i) => {
      const u = (t * (0.13 + (i % 3) * 0.04) + i * 0.37) % 1;
      attr(c, { cx: n1(126 + ((i * 37) % 112) + wave(t, 2, i) * 3), cy: n1(mix(200, top + 4, u)), r: n1((3 + (i % 3) * 2.4) * (1 - smooth(x * 1.4))) });
    });
  };
};

/** Red cells drifting. x = sickle letters carried (0, 1, 2). With one copy nearly all cells keep their shape. */
export const redCells: Picture = (svg) => {
  svg.append(s('path', { d: 'M-10 30 C80 8 210 52 380 22 L380 200 C250 222 120 178 -10 204 Z', fill: '#FFB8A8' }));
  svg.append(s('path', { d: 'M-10 48 C80 26 210 70 380 40 L380 182 C250 204 120 160 -10 186 Z', fill: '#FFEDE4' }));
  const CELLS = [[44, 84, 0.9, 2], [104, 142, 1, 0], [158, 82, 1.08, 1], [220, 144, 0.94, 3], [276, 88, 1.02, 0.4], [330, 140, 0.92, 2.4]];
  const cells = CELLS.map(() => {
    const body = s('path', { fill: '#E0405A' }), dim = s('path', { fill: '#B92548' }), hi = s('path', { fill: 'none', stroke: '#FF8C93', 'stroke-width': 4, 'stroke-linecap': 'round' });
    const g = shade([body, dim, hi]);
    svg.append(g);
    return { g, body, dim, hi };
  });
  const shape = (rx: number, ry: number, bend: number, taper: number, k: number): string => {
    let d = '';
    for (let i = 0; i < 56; i++) {
      const a = (i / 56) * Math.PI * 2, u = Math.cos(a);
      const xx = u * rx * k, w = Math.pow(Math.max(0, 1 - u * u), 0.5 * taper);
      const yy = Math.sin(a) * ry * k * w + bend * u * u * k - bend * 0.42;
      d += `${i ? 'L' : 'M'}${n1(xx)} ${n1(yy)}`;
    }
    return d + 'Z';
  };
  return (x, t) => {
    cells.forEach((c, i) => {
      const [cx, cy, size, late] = CELLS[i];
      const sick = i === 1 ? 0 : i === 4 ? smooth((x - 1.1) * 1.3) * 0.45 : smooth((x - 1) * 1.8 - late * 0.12);
      const rx = mix(31, 43, sick) * size, ry = mix(29, 12.5, sick) * size, bend = mix(0, 27, sick) * size;
      attr(c.g, { transform: `translate(${n1(cx + wave(t, 0.5, i * 1.7) * 7)} ${n1(cy + wave(t, 0.7, i * 2.3) * 5)}) rotate(${n1(mix(-12 + i * 9, -28 + i * 43, sick) + wave(t, 0.35, i) * 7)})` });
      attr(c.body, { d: shape(rx, ry, bend, sick * 1.5, 1) });
      attr(c.dim, { d: shape(rx, ry, bend, sick * 1.5, 0.5), opacity: n1(1 - sick * 0.75) });
      attr(c.hi, { d: `M${n1(-rx * 0.66)} ${n1(-ry * 0.36)} Q${n1(-rx * 0.5)} ${n1(-ry * 0.72)} ${n1(-rx * 0.12)} ${n1(-ry * 0.82)}`, opacity: n1(1 - smooth(sick * 2.4)) });
    });
  };
};

/** A braid whose dye runs from dark brown to copper. */
export const braid: Picture = (svg) => {
  const lobes: { fill: SVGPathElement; lines: SVGPathElement[]; tone: number }[] = [];
  const root = s('g');
  const N = 11;
  for (let i = 0; i < N; i++) {
    const up = i % 2 === 0, k = 1 - Math.max(0, i - 7) * 0.05, cx = 6 + i * 27, cy = 108 + (up ? -19 : 19) * k;
    const fill = s('path', { d: 'M-42 3 C-34 -24 6 -30 40 -10 C48 -4 47 6 39 11 C10 27 -26 27 -42 3 Z' });
    const lines = [-9, 0, 9].map((o) => s('path', { d: `M${-31 + Math.abs(o) * 0.6} ${o * 0.75 + 3} C-12 ${o * 1.35 - 4} 12 ${o * 1.35 - 5} ${35 - Math.abs(o) * 0.5} ${o * 0.7}`, fill: 'none', 'stroke-width': 3, 'stroke-linecap': 'round' }));
    const g = s('g', { transform: `translate(${cx} ${cy}) rotate(${up ? 38 : -38}) scale(${k})` }, fill, ...lines);
    root.append(shade([g]));
    lobes.push({ fill, lines, tone: (i * 7) % 3 });
  }
  const tuft = Array.from({ length: 9 }, () => s('path', { fill: 'none', 'stroke-width': 7, 'stroke-linecap': 'round' }));
  const tail = shade(tuft);
  root.append(tail);
  root.append(shade([s('rect', { x: 290, y: 90, width: 19, height: 38, rx: 8, fill: '#E8325A' })]));
  svg.append(root);
  const STOPS = ['#5B3327', '#93432A', '#DE6A2C'], DARK = ['#3C1F1B', '#6B2C20', '#B0471C'], LIGHT = ['#7B4A37', '#B35A35', '#F59049'];
  return (x, t) => {
    const u = x * 2;
    lobes.forEach((l) => {
      l.fill.setAttribute('fill', ramp(l.tone === 0 ? STOPS : l.tone === 1 ? LIGHT : STOPS, u));
      l.lines.forEach((p, j) => p.setAttribute('stroke', ramp(j === 1 && l.tone !== 1 ? LIGHT : DARK, u)));
    });
    tuft.forEach((p, i) => {
      const o = i - 4, sway = wave(t, 1.1, i * 0.4) * 4;
      attr(p, { d: `M302 ${109 + o * 2.4} C322 ${109 + o * 4} 334 ${n1(110 + o * 7 + sway * 0.4)} ${350 - Math.abs(o) * 4} ${n1(112 + o * 6 + sway)}`, stroke: ramp([STOPS, DARK, LIGHT][i % 3], u) });
    });
    root.setAttribute('transform', `rotate(${n1(-4 + wave(t, 0.6, 0) * 0.8)} 180 110)`);
  };
};

/** Cotton bud: honey-coloured and sticky (0) or pale and crumbly (1). */
export const earwax: Picture = (svg) => {
  svg.append(shade([s('path', { d: 'M-20 214 L176 118', stroke: '#6F86E8', 'stroke-width': 15, 'stroke-linecap': 'round' })]));
  svg.append(shade([s('path', { d: 'M150 100 C176 66 232 50 256 70 C284 94 262 130 226 144 C190 158 162 158 150 138 C143 126 142 112 150 100 Z', fill: '#FFFDF8' })]));
  svg.append(s('path', { d: 'M168 122 C184 104 206 94 226 90 M176 138 C196 128 212 122 236 116', fill: 'none', stroke: '#DAD6EA', 'stroke-width': 4, 'stroke-linecap': 'round' }));
  const drip = s('path'), bead = s('circle');
  const BITS = [[216, 66, 15], [240, 74, 17], [258, 94, 16], [252, 118, 15], [230, 100, 19], [206, 84, 13], [272, 112, 9], [234, 128, 11], [196, 68, 8]];
  const bits = BITS.map(([, , r], i) => {
    const pts = Array.from({ length: 6 }, (_, k) => {
      const a = (k / 6) * Math.PI * 2 + i, rr = r * (0.72 + (((i * 5 + k * 3) % 5) / 5) * 0.4);
      return `${n1(Math.cos(a) * rr)} ${n1(Math.sin(a) * rr)}`;
    });
    return s('path', { d: `M${pts.join('L')}Z`, 'stroke-linejoin': 'round' });
  });
  svg.append(shade([drip, bead, ...bits]));
  const shine = s('path', { d: 'M222 68 Q240 62 252 76', fill: 'none', stroke: '#FFE3A1', 'stroke-width': 7, 'stroke-linecap': 'round' });
  svg.append(shine);
  const OUT = [[-10, -16], [10, -22], [34, -8], [30, 18], [4, 2], [-20, -4], [52, 26], [14, 52], [-22, -30]];
  return (x, t) => {
    const k = smooth(x);
    bits.forEach((b, i) => {
      const c = ramp(i % 2 ? ['#E39A22', '#CFC3AC'] : ['#D98818', '#E4DAC6'], k), mc = ramp(['#DE9120', c.startsWith('rgb') ? '#D8CCB6' : '#D8CCB6'], k);
      const col = k < 0.5 ? mc : c;
      attr(b, { fill: col, stroke: col, 'stroke-width': n1(mix(17, 1, k)), transform: `translate(${n1(BITS[i][0] + OUT[i][0] * k)} ${n1(BITS[i][1] + OUT[i][1] * k + wave(t, 1.2, i) * 2 * k)}) rotate(${n1(k * (i * 40 - 120))})` });
    });
    const len = (34 + wave(t, 1, 0) * 7) * (1 - k);
    const col = ramp(['#DE9120', '#D8CCB6'], k);
    attr(drip, { d: `M238 124 C246 140 248 ${n1(140 + len * 0.4)} 249 ${n1(142 + len)} C252 ${n1(140 + len * 0.4)} 256 138 266 118 Z`, fill: col, opacity: n1(1 - smooth(k * 1.6)) });
    attr(bead, { cx: 250, cy: n1(144 + len), r: n1(9 * (1 - k)), fill: col });
    attr(shine, { opacity: n1(1 - smooth(k * 2)) });
  };
};

/** A face after a drink; cheeks warm up as x goes 0..1. */
export const flush: Picture = (svg) => {
  const neck = s('path', { d: 'M160 168 H208 V206 Q184 222 160 206 Z' }), ears = [112, 256].map((cx) => s('ellipse', { cx, cy: 116, rx: 12, ry: 17 }));
  svg.append(shade([s('path', { d: 'M84 240 C86 204 126 196 160 194 Q184 216 208 194 C242 196 282 204 284 240 Z', fill: '#4C7DFF' })]), neck, shade(ears));
  const face = s('path', { d: 'M112 98 C112 58 146 40 184 40 C222 40 256 58 256 98 C256 156 226 192 184 192 C142 192 112 156 112 98 Z' });
  svg.append(shade([face]));
  svg.append(s('path', { d: 'M108 100 C104 52 132 18 178 20 C196 6 232 16 238 32 C262 44 266 74 260 100 C256 84 250 74 240 70 C214 82 168 80 146 66 C132 72 114 82 108 100 Z', fill: '#4A2A5E' }));
  const cheeks = [146, 222].map((cx) => s('ellipse', { cx, cy: 134, fill: '#E8325A' }));
  const nose = s('ellipse', { cx: 184, cy: 124, rx: 13, ry: 10, fill: '#E8325A' });
  svg.append(...cheeks, nose);
  svg.append(...[154, 214].flatMap((cx) => [s('circle', { cx, cy: 107, r: 6.5, fill: INK }), s('path', { d: `M${cx - 10} 91 Q${cx} 82 ${cx + 10} 91`, fill: 'none', stroke: '#4A2A5E', 'stroke-width': 4, 'stroke-linecap': 'round' })]));
  svg.append(s('path', { d: 'M179 118 Q174 132 184 133', fill: 'none', stroke: INK, 'stroke-width': 4.5, 'stroke-linecap': 'round', opacity: 0.7 }));
  const mouth = s('path', { fill: 'none', stroke: INK, 'stroke-width': 6, 'stroke-linecap': 'round' });
  svg.append(mouth);
  const heat = [[92, 92], [80, 128], [276, 92], [290, 128]].map(() => s('path', { fill: 'none', stroke: '#E8325A', 'stroke-width': 6, 'stroke-linecap': 'round' }));
  svg.append(...heat);
  // glass
  svg.append(shade([s('path', { d: 'M300 132 L352 132 L346 206 Q345 212 339 212 L313 212 Q307 212 306 206 Z', fill: '#FFFDF8' })]));
  svg.append(s('path', { d: 'M304 156 L348 156 L344 202 Q343 206 339 206 L313 206 Q309 206 308 202 Z', fill: '#E8872C' }));
  return (x, t) => {
    const skin = ramp(['#EDBE94', '#F0A587', '#EE8F7C'], x * 2), under = ramp(['#DDA87C', '#E08F72', '#DC7767'], x * 2);
    face.setAttribute('fill', skin); neck.setAttribute('fill', under); ears.forEach((e) => e.setAttribute('fill', under));
    const pulse = 1 + wave(t, 2.4, 0) * 0.03 * x;
    for (const c of cheeks) attr(c, { rx: n1(mix(10, 27, x) * pulse), ry: n1(mix(7, 20, x) * pulse), opacity: (0.62 * smooth(x * 1.5)).toFixed(2) });
    nose.setAttribute('opacity', (0.36 * smooth(x * 1.3 - 0.2)).toFixed(2));
    attr(mouth, { d: `M${n1(mix(164, 170, x))} 158 Q184 ${n1(mix(176, 152, x))} ${n1(mix(204, 198, x))} 158` });
    heat.forEach((p, i) => {
      const [hx, hy] = [[92, 96], [82, 134], [276, 96], [286, 134]][i], o = wave(t, 3, i) * 4;
      attr(p, { d: `M${hx} ${hy + 12} q${n1(-7 + o)} -7 0 -13 q${n1(7 - o)} -6 0 -13`, opacity: smooth(x * 2 - 0.9).toFixed(2) });
    });
  };
};

/** Tasting a sprout: x 0 = "it's fine", 1 = very bitter. */
export const tongue: Picture = (svg) => {
  const curl = (d: string): SVGPathElement => s('path', { d, fill: 'none', stroke: '#8B5CF6', 'stroke-width': 13, 'stroke-linecap': 'round' });
  svg.append(shade([s('path', { d: 'M78 128 C74 66 118 26 186 26 C254 26 296 70 290 130 C286 186 244 216 184 216 C122 216 82 184 78 128 Z', fill: '#A9BDF7' })]));
  svg.append(shade([curl('M136 36 C120 14 146 4 152 24 C156 2 184 -2 184 22 C188 -2 218 4 214 24 C224 8 246 20 232 38')]));
  const eyes = [146, 222].map(() => s('path', { fill: 'none', stroke: INK, 'stroke-width': 8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  const brows = [146, 222].map(() => s('path', { fill: 'none', stroke: INK, 'stroke-width': 6, 'stroke-linecap': 'round' }));
  svg.append(...eyes, ...brows);
  const mouth = s('path', { fill: INK }), tng = s('path', { fill: '#F0607C' }), mid = s('path', { fill: 'none', stroke: '#C93C5E', 'stroke-width': 4, 'stroke-linecap': 'round' });
  svg.append(mouth, shade([tng]), mid);
  const buds = [[166, 168], [202, 168], [158, 184], [210, 184], [172, 194], [196, 194]].map(([cx, cy]) => s('circle', { cx, cy, r: 5 }));
  svg.append(...buds);
  const leaf = shade([
    s('circle', { cx: 0, cy: 0, r: 27, fill: '#4E9E57' }),
    s('path', { d: 'M-26 -4 C-14 -28 14 -26 20 -14 C6 -16 -8 -6 -12 20 C-22 16 -28 6 -26 -4 Z', fill: '#7CC46A' }),
    s('path', { d: 'M24 -8 C30 8 18 26 0 26 C8 16 10 0 24 -8 Z', fill: '#69B45F' }),
    s('path', { d: 'M-18 6 C-10 -8 0 -14 12 -16', fill: 'none', stroke: '#DDF2B8', 'stroke-width': 3, 'stroke-linecap': 'round' }),
  ]);
  svg.append(leaf);
  const zings = [0, 1, 2, 3].map(() => s('path', { fill: 'none', stroke: '#3B8A4B', 'stroke-width': 6, 'stroke-linecap': 'round' }));
  svg.append(...zings);
  return (x, t) => {
    const k = smooth(x), shake = wave(t, 18, 0) * 0.9 * smooth(x * 2 - 1);
    eyes.forEach((e, i) => {
      const c = i ? 222 : 146, d = i ? -1 : 1, w = mix(1, 13, k), y = 84;
      e.setAttribute('d', `M${n1(c - d * w + shake)} ${n1(y - 11 * k - 1)} L${n1(c + d * w + shake)} ${y} L${n1(c - d * w + shake)} ${n1(y + 11 * k + 1)}`);
      attr(e, { 'stroke-width': n1(mix(17, 8, k)) });
      brows[i].setAttribute('d', `M${c - 15} ${n1(mix(58, i ? 64 : 54, k))} Q${c} ${n1(mix(48, 58, k))} ${c + 15} ${n1(mix(58, i ? 54 : 64, k))}`);
    });
    const w = mix(40, 48, k), top = mix(134, 128, k), long = mix(196, 214, k), sw = wave(t, 1.6, 0) * 3 * (1 - k) + shake;
    mouth.setAttribute('d', `M${n1(184 - w)} ${n1(top + 4)} Q184 ${n1(top - 10)} ${n1(184 + w)} ${n1(top + 4)} Q${n1(184 + w * 0.9)} ${n1(top + 48)} 184 ${n1(top + 48)} Q${n1(184 - w * 0.9)} ${n1(top + 48)} ${n1(184 - w)} ${n1(top + 4)} Z`);
    tng.setAttribute('d', `M152 152 Q184 138 216 152 L${n1(219 + sw)} ${n1(long - 24)} Q${n1(218 + sw)} ${n1(long)} ${n1(184 + sw)} ${n1(long)} Q${n1(150 + sw)} ${n1(long)} ${n1(149 + sw)} ${n1(long - 24)} Z`);
    mid.setAttribute('d', `M184 156 Q${n1(184 + sw * 0.6)} 170 ${n1(184 + sw)} ${n1(long - 22)}`);
    buds.forEach((b, i) => attr(b, { fill: ramp(['#FF9DAC', '#B9E36B'], k), r: n1(mix(4.5, 6.5 + wave(t, 6, i) * 1.2, k)) }));
    leaf.setAttribute('transform', `translate(${n1(326)} ${n1(170 + wave(t, 1.3, 1) * 4)}) rotate(${n1(wave(t, 0.9, 0) * 6)}) scale(1.15)`);
    zings.forEach((z, i) => {
      const a = [-2.85, -2.5, -0.64, -0.29][i], r0 = 112, r1 = 112 + 16 * k;
      attr(z, { d: `M${n1(184 + Math.cos(a) * r0)} ${n1(116 + Math.sin(a) * r0)} L${n1(184 + Math.cos(a) * r1)} ${n1(116 + Math.sin(a) * r1)}`, opacity: smooth(x * 2.4 - 1.2).toFixed(2) });
    });
  };
};

const DYE: Record<string, string> = { A: '#FF6B4A', T: '#FFC93C', G: '#3DBE8B', C: '#4C7DFF', N: '#B9B2C6' };
/** Fallback: two yarn plies, one per copy, each taking the colour of its letter. */
export const strandArt = (ref: string, alt: string): Picture => (svg) => {
  const mk = (): SVGPathElement[] => [s('path', { fill: 'none', stroke: INK, 'stroke-width': 30, 'stroke-linecap': 'round' }), s('path', { fill: 'none', 'stroke-width': 24, 'stroke-linecap': 'round' }), s('path', { fill: 'none', stroke: '#FFFDF8', opacity: 0.45, 'stroke-width': 24, 'stroke-dasharray': '3 11' })];
  const plies = [mk(), mk()];
  plies.forEach((p) => svg.append(shade(p)));
  return (x, t) => plies.forEach((p, i) => {
    const y = 78 + i * 72, f = 1;
    let d = `M-20 ${y}`;
    for (let k = 0; k <= 10; k++) d += ` L${k * 41 - 20} ${n1(y + Math.sin(k * 0.8 + i * 2 + t * 0.8 * f) * 13)}`;
    p.forEach((q) => q.setAttribute('d', d));
    p[1].setAttribute('stroke', ramp([DYE[ref], DYE[alt]], clamp(x - i, 0, 1)));
  });
};
