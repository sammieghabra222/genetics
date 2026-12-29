import type { Level, View } from '../types';
import { attr, big, clamp, h, icon, isPhone, mix, onPhoneChange, s, smooth } from './dom';

export const LEVELS: Level[] = ['all', 'chromosome', 'thread', 'gene', 'letters'];
const NAMES: Record<Level, [long: string, short: string]> = {
  all: ['All 24', 'All 24'], chromosome: ['Chromosome', 'Skein'], thread: ['Thread', 'Thread'], gene: ['Gene', 'Gene'], letters: ['Letters', 'Letters'],
};
// Typical number of letters across the screen at each stop. The scale is logarithmic between stops.
const AT = [2.48e8, 1.2e8, 6e6, 6e4, 30];

export function createRuler(jump: (l: Level) => void, step: (d: 1 | -1) => void): { el: HTMLElement; update(v: View): void } {
  const strands = [0, 1].map((i) => s('path', { fill: 'none', 'stroke-linecap': 'round', class: `ruler-ply ply-${i}` }));
  const svg = s('svg', { class: 'ruler-thread', 'aria-hidden': 'true' }, ...strands);
  const bead = h('div', { class: 'ruler-bead' });
  const out = h('div', { class: 'ruler-now' });
  const stops = LEVELS.map((l) => h('button', { type: 'button', class: 'ruler-stop', 'data-level': l, 'aria-label': `Go to ${(l === 'all' ? 'all chromosomes' : NAMES[l][0].toLowerCase())} level`, onclick: () => jump(l) },
    h('span', { class: 'long' }, NAMES[l][0]), h('span', { class: 'short' }, NAMES[l][1])));
  const track = h('div', { class: 'ruler-track' }, svg, bead, ...stops, out);
  const less = h('button', { type: 'button', class: 'round-btn', 'aria-label': 'Zoom out', onclick: () => step(-1) }, icon('minus'));
  const more = h('button', { type: 'button', class: 'round-btn', 'aria-label': 'Zoom in', onclick: () => step(1) }, icon('plus'));
  const el = h('nav', { class: 'ruler', 'aria-label': 'Depth' }, less, track, more);
  let at = 0;

  /** Coiled at the top, straight in the middle, two twisted plies at the bottom: the whole dive in one line. */
  function drawThread(): void {
    const flat = isPhone();
    const L = flat ? track.clientWidth : track.clientHeight;
    if (!L) return;
    const W = flat ? 26 : 34, n = 260, pad = flat ? L / 10 : L / 10;
    attr(svg, { width: flat ? L : W, height: flat ? W : L });
    const d = ['', ''];
    for (let i = 0; i <= n; i++) {
      const u = i / n, along = mix(pad, L - pad, u);
      const amp = (flat ? 8 : 12) * (1 - smooth(u / 0.5)), ph = u * Math.PI * 2 * (flat ? 13 : 12);
      const ply = (flat ? 4.5 : 6) * smooth((u - 0.62) / 0.3), tw = u * Math.PI * 2 * (flat ? 9 : 8);
      for (let k = 0; k < 2; k++) {
        const side = W / 2 + Math.sin(ph) * amp + Math.sin(tw + k * Math.PI) * ply, a = along + Math.cos(ph) * amp * 0.9;
        d[k] += `${i ? 'L' : 'M'}${(flat ? a : side).toFixed(1)} ${(flat ? side : a).toFixed(1)}`;
      }
    }
    strands.forEach((p, i) => p.setAttribute('d', d[i]));
    place();
  }
  function place(): void {
    const pct = 10 + at * 80;
    bead.style.setProperty(isPhone() ? 'left' : 'top', `${pct}%`);
    bead.style.setProperty(isPhone() ? 'top' : 'left', '');
    out.style.top = isPhone() ? '' : `${pct}%`;
  }
  new ResizeObserver(drawThread).observe(track);
  onPhoneChange(drawThread);

  return {
    el,
    update(v) {
      const i = LEVELS.indexOf(v.level);
      const span = clamp(v.span || AT[0], AT[4], AT[0]);
      let p = 0;
      if (i > 0) {
        const x = Math.log(span);
        let k = 1;
        while (k < 3 && x < Math.log(AT[k + 1])) k++;
        p = (k + clamp((Math.log(AT[k]) - x) / (Math.log(AT[k]) - Math.log(AT[k + 1])), 0, 1)) / 4;
        // stay on the named stop's side even if the engine's level boundaries differ a little
        p = clamp(p, (i - 0.5) / 4, (i + 0.5) / 4);
      }
      if (Math.abs(p - at) > 0.0005) { at = p; place(); }
      stops.forEach((b, k) => { if (k === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
      const label = `${big(i === 0 ? AT[0] : v.span)} letters across`;
      if (out.textContent !== label) out.textContent = label;
      less.disabled = i === 0;
    },
  };
}
