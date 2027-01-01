// The map of sampled peoples. One set of dots, two places to put them:
// where the samples were collected, and where the DNA itself puts them.
import { clamp, reduced, s, smooth, ticker } from '../dom';
import type { GlobalPanel, Peoples } from './data';
import { LAND, MAP_H, MAP_W, project } from './worldmap';

export type Mode = 'world' | 'genetic';

export interface MapView {
  el: SVGSVGElement;
  /** Re-colour the dots. `null` paints them by region. */
  shade(from: number | null): void;
  select(i: number | null, other?: number | null): void;
  setMode(m: Mode): void;
  mode(): Mode;
  focusGroup(indices: number[]): void;
  destroy(): void;
}

const REGION_DYE: Record<string, string> = {
  DIA: '#D4744A', LAT: '#9D3277', Levant: '#E8742F', 'West Asia': '#9B6BD8', Caucasus: '#2FA8A0',
  'Jewish communities': '#E8325A', 'Europe and Atlantic islands': '#5C8DEF',
  AFR: '#F0A03C', MID: '#E8742F', EUR: '#5C8DEF', CSA: '#9B6BD8', EAS: '#3DBE8B', OCE: '#2FA8A0', AMR: '#E8325A',
};
/** Near on the left, far on the right, like a thread fading out. */
const HEAT = ['#2E9E6B', '#6FC65B', '#FFC93C', '#FF8A3C', '#E8325A', '#A3123A'];

function heat(t: number): string {
  const u = clamp(t, 0, 1) * (HEAT.length - 1);
  const i = Math.min(HEAT.length - 2, Math.floor(u)), f = u - i;
  const a = HEAT[i], b = HEAT[i + 1];
  const hex = (c: string): number[] => [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16));
  const [r1, g1, b1] = hex(a), [r2, g2, b2] = hex(b);
  return `rgb(${Math.round(r1 + (r2 - r1) * f)},${Math.round(g1 + (g2 - g1) * f)},${Math.round(b1 + (b2 - b1) * f)})`;
}

/**
 * A coastline that crosses the date line comes out of the projection as a line
 * straight back across the whole map. Break the path there instead.
 */
function unwrap(d: string): string {
  const nums = d.match(/-?\d+(?:\.\d+)?/g);
  if (!nums) return d;
  const out: string[] = [];
  let px = NaN;
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = +nums[i], y = +nums[i + 1];
    out.push(`${Number.isNaN(px) || Math.abs(x - px) > MAP_W * 0.45 ? 'M' : 'L'}${x} ${y}`);
    px = x;
  }
  return out.join('');
}

/** Spread overlapping dots apart so every people stays clickable. */
export function declump(pts: [number, number][], r: number): [number, number][] {
  const out = pts.map((p) => [...p] as [number, number]);
  for (let pass = 0; pass < 60; pass++) {
    let moved = 0;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        let dx = out[j][0] - out[i][0], dy = out[j][1] - out[i][1];
        let d = Math.hypot(dx, dy);
        if (d >= r) continue;
        if (d < 1e-6) { dx = (i % 2 ? 1 : -1) * 0.7; dy = (j % 2 ? 1 : -1) * 0.7; d = 1; }
        const push = (r - d) / 2 / d;
        out[i][0] -= dx * push; out[i][1] -= dy * push;
        out[j][0] += dx * push; out[j][1] += dy * push;
        moved++;
      }
    }
    if (!moved) break;
  }
  return out;
}

function principalComponents(p: GlobalPanel): [number, number][] {
  // The two strongest patterns in the DNA, turned so they line up with the
  // real map: the match is the point, so it should not need explaining.
  const pcs = p.pops.map((x) => x.pc);
  const col = (k: number): number[] => pcs.map((v) => v[k]);
  const corr = (a: number[], b: number[]): number => {
    const ma = a.reduce((x, y) => x + y, 0) / a.length, mb = b.reduce((x, y) => x + y, 0) / b.length;
    let num = 0, da = 0, db = 0;
    for (let i = 0; i < a.length; i++) { const u = a[i] - ma, v = b[i] - mb; num += u * v; da += u * u; db += v * v; }
    return num / Math.sqrt(da * db || 1);
  };
  const lons = p.pops.map((x) => x.lon), lats = p.pops.map((x) => x.lat);
  let xk = 0, yk = 1;
  if (Math.abs(corr(col(1), lons)) > Math.abs(corr(col(0), lons))) { xk = 1; yk = 0; }
  const xs = Math.sign(corr(col(xk), lons)) || 1, ys = -(Math.sign(corr(col(yk), lats)) || 1);
  const span = (v: number[]): [number, number] => [Math.min(...v), Math.max(...v)];
  /**
   * A handful of peoples sit far out on their own and would squash everyone
   * else into a corner. Easing each axis keeps the order and the shape while
   * giving the crowd in the middle room to breathe.
   */
  const ease = (v: number[]): number[] => {
    const sorted = [...v].sort((a, b) => a - b);
    const mid = sorted[Math.floor(sorted.length / 2)];
    return v.map((x) => Math.sign(x - mid) * Math.abs(x - mid) ** 0.55);
  };
  const gx = ease(col(xk).map((v) => v * xs)), gy = ease(col(yk).map((v) => v * ys));
  const [x0, x1] = span(gx), [y0, y1] = span(gy);
  const fit = (v: number, a: number, b: number, lo: number, hi: number): number => lo + ((v - a) / (b - a || 1)) * (hi - lo);
  return declump(gx.map((v, i) => [fit(v, x0, x1, 110, MAP_W - 110), fit(gy[i], y0, y1, 70, MAP_H - 70)] as [number, number]), 19);
}

export function createMap(p: Peoples, onPick: (i: number) => void, onHover: (i: number | null) => void): MapView {
  // Use the same transform for both coastlines and dots. The regional
  // view covers the Atlantic islands through Iran, from Yemen to Iceland.
  const regional = p.kind === 'regional';
  const south = p.kind === 'southern';
  const zoom = regional ? 3.15 : south ? 13 : 1;
  const [cx, cy] = project(regional ? 18 : south ? 28 : 0, regional ? 40 : south ? -27 : 0);
  const dx = MAP_W / 2 - cx * zoom, dy = MAP_H / 2 - cy * zoom;
  const anchors = p.pops.map((pop): [number, number] => {
    const [x, y] = project(pop.lon, pop.lat);
    return [x * zoom + dx, y * zoom + dy];
  });
  const dense = p.kind === 'communities';
  const overview = declump(anchors, regional || south ? 19 : dense ? 9 : 13);
  let world = overview;
  const genetic = p.kind === 'global' ? principalComponents(p) : overview;

  // ---- drawing ----
  const land = LAND.map((d) => s('path', { d: unwrap(d), class: 'map-land', 'vector-effect': 'non-scaling-stroke' }));
  const sea = s('rect', { x: 0, y: 0, width: MAP_W, height: MAP_H, class: 'map-sea' });
  const landLayer = s('g', { class: 'map-world' }, sea, s('g', { transform: `translate(${dx} ${dy}) scale(${zoom})` }, ...land));
  const linkLine = s('line', { class: 'map-link', x1: 0, y1: 0, x2: 0, y2: 0, hidden: true });

  const dots = p.pops.map((pop, i) => {
    const g = s('g', { class: 'map-dot', tabindex: '-1', role: 'button', 'aria-label': `${pop.name}, ${pop.where}` });
    const halo = s('circle', { r: 11, class: 'map-halo' });
    const dot = s('circle', { r: 5.5, class: 'map-core', fill: REGION_DYE[pop.regionId] ?? '#9B6BD8' });
    g.append(halo, dot);
    g.addEventListener('click', () => onPick(i));
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(i); }
    });
    const highlight = (value: number | null): void => {
      hovered = value;
      onHover(value);
      paintLabel();
    };
    g.addEventListener('pointerenter', () => highlight(i));
    g.addEventListener('pointerleave', () => highlight(null));
    g.addEventListener('focus', () => highlight(i));
    g.addEventListener('blur', () => highlight(null));
    return { g, halo, dot };
  });
  const dotLayer = s('g', { class: 'map-dots' }, ...dots.map((d) => d.g));

  const label = s('g', { class: 'map-label', hidden: true });
  const labelBg = s('rect', { rx: 7, class: 'map-label-bg' });
  const labelText = s('text', { class: 'map-label-text', 'text-anchor': 'middle' });
  label.append(labelBg, labelText);

  // One tab stop for the map. All samples also have native list buttons.
  dotLayer.addEventListener('keydown', (event) => {
    const step = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1
      : ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const visible = dots.filter(({ g }) => !g.hasAttribute('hidden'));
    const index = visible.findIndex(({ g }) => g === event.target);
    visible[(index + step + visible.length) % visible.length]?.g.focus();
  });
  const el = s('svg', {
    viewBox: `0 0 ${MAP_W} ${MAP_H}`, class: 'map', role: 'group',
    'aria-label': `Approximate locations of ${p.pops.length} samples`,
  }, landLayer, linkLine, dotLayer, label);

  // ---- the morph between the two layouts ----
  let mode: Mode = 'world';
  let t = 0, target = 0;
  const place = (): void => {
    const e = smooth(t);
    for (let i = 0; i < dots.length; i++) {
      const x = world[i][0] + (genetic[i][0] - world[i][0]) * e;
      const y = world[i][1] + (genetic[i][1] - world[i][1]) * e;
      dots[i].g.toggleAttribute('hidden', x < 0 || x > MAP_W || y < 0 || y > MAP_H);
      dots[i].g.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
    }
    landLayer.style.opacity = String(1 - e * 0.94);
    paintLink();
    paintLabel();
  };
  const tick = ticker((dt) => {
    const step = reduced() ? 1 : dt * 1.6;
    t = target > t ? Math.min(target, t + step) : Math.max(target, t - step);
    place();
    return t !== target;
  });

  // ---- selection and shading ----
  let from: number | null = null, picked: number | null = null, against: number | null = null, hovered: number | null = null;

  function paintLink(): void {
    if (picked === null || against === null) { linkLine.setAttribute('hidden', ''); return; }
    const at = (i: number): [number, number] => {
      const e = smooth(t);
      return [world[i][0] + (genetic[i][0] - world[i][0]) * e, world[i][1] + (genetic[i][1] - world[i][1]) * e];
    };
    const [ax, ay] = at(picked), [bx, by] = at(against);
    linkLine.removeAttribute('hidden');
    linkLine.setAttribute('x1', String(ax)); linkLine.setAttribute('y1', String(ay));
    linkLine.setAttribute('x2', String(bx)); linkLine.setAttribute('y2', String(by));
  }
  function paintLabel(): void {
    const i = hovered ?? (against !== null ? null : picked);
    if (i === null || dots[i].g.hasAttribute('hidden')) { label.setAttribute('hidden', ''); return; }
    const e = smooth(t);
    const x = world[i][0] + (genetic[i][0] - world[i][0]) * e;
    const y = world[i][1] + (genetic[i][1] - world[i][1]) * e;
    label.removeAttribute('hidden');
    labelText.textContent = p.pops[i].name;
    const w = Math.max(labelText.getComputedTextLength(), p.pops[i].name.length * 7.4) + 18;
    const labelX = clamp(x, w / 2, MAP_W - w / 2);
    const up = y > 44;
    labelBg.setAttribute('x', String(labelX - w / 2));
    labelBg.setAttribute('y', String(up ? y - 36 : y + 14));
    labelBg.setAttribute('width', String(w));
    labelBg.setAttribute('height', '21');
    labelText.setAttribute('x', String(labelX));
    labelText.setAttribute('y', String(up ? y - 21 : y + 29));
  }

  function paint(): void {
    for (let i = 0; i < dots.length; i++) {
      const { g, dot } = dots[i];
      const isPicked = i === picked, isAgainst = i === against;
      let fill = REGION_DYE[p.pops[i].regionId] ?? '#9B6BD8';
      let r = dense && world === overview ? 3.8 : 5.5;
      dots[i].halo.setAttribute('r', String(r + 2));
      if (from !== null && i !== from) {
        const ns = p.neighbours(from);
        const max = ns[ns.length - 1].d || 1;
        fill = heat(p.dist(from, i) / max);
      }
      if (isPicked || isAgainst) { r = 8.5; fill = isPicked ? '#2B1744' : '#E8325A'; }
      dot.setAttribute('r', String(r));
      dot.setAttribute('fill', fill);
      g.classList.toggle('is-picked', isPicked || isAgainst);
      g.classList.toggle('is-dim', from !== null && !isPicked && !isAgainst && p.dist(from, i) > 0 && i !== from);
      g.setAttribute('tabindex', i === (from ?? 0) ? '0' : '-1');
    }
    paintLink();
    paintLabel();
  }
  paint();
  place();

  return {
    el,
    shade(f) { from = f; paint(); },
    select(i, other = null) { picked = i; against = other; paint(); },
    setMode(m) {
      if (m === mode) return;
      mode = m;
      target = m === 'genetic' ? 1 : 0;
      el.classList.toggle('is-genetic', m === 'genetic');
      tick.wake();
    },
    mode: () => mode,
    focusGroup(indices) {
      if (p.kind !== 'communities') return;
      const xs = indices.map((i) => anchors[i][0]), ys = indices.map((i) => anchors[i][1]);
      const scale = indices.length ? Math.min(18,
        (MAP_W - 140) / (Math.max(...xs) - Math.min(...xs)),
        (MAP_H - 120) / (Math.max(...ys) - Math.min(...ys))) : 1;
      const x = indices.length ? MAP_W / 2 - scale * (Math.max(...xs) + Math.min(...xs)) / 2 : 0;
      const y = indices.length ? MAP_H / 2 - scale * (Math.max(...ys) + Math.min(...ys)) / 2 : 0;
      landLayer.setAttribute('transform', `translate(${x} ${y}) scale(${scale})`);
      world = indices.length ? declump(anchors.map(([u, v]) => [u * scale + x, v * scale + y]), 21) : overview;
      place();
      paint();
    },
    destroy() { tick.stop(); },
  };
}

export { REGION_DYE, heat };
