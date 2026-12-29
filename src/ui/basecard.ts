import type { Base, ChromId, Gene } from '../types';
import type { Ctx } from './ctx';
import { BASE_COLOR, PAIR } from './color';
import { h, icon, num, s } from './dom';

const NAMES: Record<string, string> = { A: 'adenine', C: 'cytosine', G: 'guanine', T: 'thymine' };

export function createBaseCard(ctx: Ctx, geneAt: (c: ChromId, p: number) => Gene | null): { el: HTMLElement; show(c: ChromId, b: { pos: number; base: Base }): void; hide(): void } {
  const text = h('div', { class: 'basecard-text' }), pair = h('div', { class: 'basecard-pair', 'aria-hidden': 'true' });
  const el = h('section', { class: 'basecard', 'aria-label': 'Selected letter', hidden: true }, pair, text,
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: () => { el.hidden = true; } }, icon('close', 20)));
  let token = 0;
  return {
    el,
    hide() { el.hidden = true; token++; },
    show(chrom, { pos, base }) {
      const t = ++token, mate = PAIR[base], g = geneAt(chrom, pos);
      const bead = (b: string): HTMLElement => h('span', { style: { background: BASE_COLOR[b] } }, b);
      pair.replaceChildren(bead(base), s('svg', { viewBox: '0 0 20 8', width: 20, height: 8 }, s('path', { d: 'M0 4 H20', stroke: 'currentColor', 'stroke-width': 4, 'stroke-dasharray': base === 'A' || base === 'T' ? '7 6' : '5 2.5' })), bead(mate));
      const place = h('p', { class: 'small' }, `Letter ${num(pos)} of chromosome ${chrom}`);
      const inGene = h('p', { class: 'small' });
      if (g) inGene.append('In ', h('button', { type: 'button', class: 'inline', onclick: () => ctx.go({ k: 'gene', id: g.symbol }) }, g.symbol));
      else inGene.append('Between genes, like most of the genome');
      text.replaceChildren(h('p', { class: 'basecard-title' }, base === 'N' ? 'Nobody has read this letter for sure' : `${base} always pairs with ${mate}`), place, inGene);
      if (base !== 'N') place.title = `${NAMES[base]} and ${NAMES[mate]}`;
      el.hidden = false;
      ctx.say(`${base}, paired with ${mate}. Letter ${num(pos)} of chromosome ${chrom}${g ? `, in ${g.symbol}` : ''}.`);
      if (g) ctx.store.model(chrom, g.symbol).then((m) => {
        if (t !== token || !m) return;
        const ex = m.exons.some(([a, b]) => pos >= a && pos <= b);
        const cds = ex && m.cds && pos >= m.cds[0] && pos <= m.cds[1];
        inGene.append(cds ? ', in a part that spells protein' : ex ? ', in a part that is kept but not spelled out' : ', in a part that gets snipped out');
      }, () => { /* optional detail */ });
    },
  };
}
