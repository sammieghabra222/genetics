import type { Gene, GeneModel } from '../../types';
import { chromName, letterSpan, SPAN, type Ctx, type PanelView } from '../ctx';
import { paperDye } from '../color';
import { big, h, link, num, plural, s } from '../dom';

/** Span that shows a whole gene with a little air. */
export const geneSpan = (g: Gene): number => Math.max(SPAN.geneMin, (g.end - g.start + 1) * 1.35);
export const geneMid = (g: Gene): number => Math.round((g.start + g.end) / 2);

export function locator(ctx: Ctx, g: Gene): SVGSVGElement {
  const c = ctx.store.chromosomes.find((k) => k.id === g.chrom)!;
  const x = (p: number): number => 8 + (p / c.length) * 304;
  const w = Math.max(9, x(g.end) - x(g.start)), cen = x((c.centromere[0] + c.centromere[1]) / 2), at = Math.min(312 - w, x(g.start));
  return s('svg', { viewBox: '0 0 320 34', class: 'locator', role: 'img', 'aria-label': `Where ${g.symbol} sits on chromosome ${g.chrom}` },
    s('path', { d: `M8 20 H${cen - 5} M${cen + 5} 20 H312`, stroke: 'currentColor', 'stroke-width': 7, 'stroke-linecap': 'round' }),
    s('path', { d: `M${cen - 5} 20 H${cen + 5}`, stroke: 'currentColor', 'stroke-width': 3 }),
    s('rect', { x: at, y: 6, width: w, height: 28, rx: 4.5, fill: '#E8325A' }));
}

export function genePanel(ctx: Ctx, g: Gene): PanelView {
  const { store } = ctx;
  let model: GeneModel | null = null, dead = false;
  const summary = h('div', { class: 'prose', 'aria-busy': 'true' }, h('p', { class: 'quiet' }, 'Looking it up…'));
  const traits = h('div');
  const letters = h('button', {
    type: 'button', class: 'btn btn-main', onclick: () => {
      const cds = model?.cds;
      const at = cds ? (g.strand === '+' ? cds[0] + 1 : cds[1] - 1) : geneMid(g);
      ctx.fly({ chrom: g.chrom, center: at, span: letterSpan() }, `the letters of ${g.symbol}`);
    },
  }, 'See the letters');
  const start = h('p', { class: 'small quiet' });
  const len = g.end - g.start + 1;
  const back = h('button', { type: 'button', class: 'btn', onclick: () => ctx.fly({ chrom: g.chrom, center: geneMid(g), span: geneSpan(g) }, g.symbol) }, 'See the whole gene');
  const body = h('div', null,
    h('div', { class: 'band', style: { background: paperDye(g.chrom) } },
      h('h2', { tabindex: '-1', class: 'gene-title' }, g.symbol),
      g.name && g.name !== g.symbol ? h('p', { class: 'gene-name' }, g.name) : null,
      locator(ctx, g),
      h('p', { class: 'small' }, `${chromName(g.chrom)}, ${big(len)} letters long${g.coding ? '' : '. It does not code for a protein'}`)),
    h('div', { class: 'pad' }, summary, h('div', { class: 'btn-row' }, letters, back), start, traits,
      g.aliases.length ? h('p', { class: 'small quiet' }, `Also called ${g.aliases.slice(0, 6).join(', ')}`) : null));

  store.model(g.chrom, g.symbol).then((m) => {
    if (dead) return;
    model = m;
    if (m) {
      const coding = m.cds ? m.exons.reduce((n, [a, b]) => n + Math.max(0, Math.min(b, m.cds![1]) - Math.max(a, m.cds![0]) + 1), 0) : 0;
      const parts = plural(m.exons.length, 'piece');
      start.textContent = coding ? `Only ${num(coding)} of its letters spell the protein, split over ${parts}. “See the letters” drops you at the start signal${g.strand === '-' ? ', which reads right to left on this gene' : ''}.` : `Its message is stitched together from ${parts}.`;
    }
  }, () => { /* the gene still works without its model */ });

  store.geneInfo(g.symbol).then((info) => {
    if (dead) return;
    summary.removeAttribute('aria-busy');
    summary.replaceChildren(h('p', null, info?.summary || `Nobody has written a plain-language summary of ${g.symbol} yet${g.name ? `. Its full name is ${g.name}` : ''}.`));
    if (info?.summary && info.summarySource) {
      const q = encodeURIComponent(g.symbol);
      const url = /medline/i.test(info.summarySource) ? `https://medlineplus.gov/genetics/gene/${q.toLowerCase()}/` : `https://www.ncbi.nlm.nih.gov/gene/?term=${q}%5Bsym%5D+AND+human%5Borgn%5D`;
      summary.append(h('p', { class: 'small quiet' }, 'From ', link(info.summarySource, url)));
    }
    const list = (info?.traits ?? []).map((id) => store.traits.find((t) => t.id === id)).filter((t) => !!t);
    if (!list.length) { traits.replaceChildren(h('p', { class: 'small quiet' }, 'No strong links to traits in the sources we use.')); return; }
    const FIRST = 10;
    const item = (t: (typeof list)[number]): HTMLElement => h('li', null, h('button', { type: 'button', class: 'text-row', onclick: () => ctx.go({ k: 'trait', id: t.id }) },
      h('span', null, t.name), h('span', { class: 'quiet small' }, t.kind === 'disease' ? 'disease' : 'trait')));
    const ul = h('ul', { class: 'rows' }, ...list.slice(0, FIRST).map(item));
    traits.replaceChildren(h('h3', null, 'Linked to'), ul);
    if (list.length > FIRST) {
      const more = h('button', { type: 'button', class: 'btn', onclick: () => { more.remove(); ul.append(...list.slice(FIRST).map(item)); (ul.children[FIRST]?.firstChild as HTMLElement)?.focus(); } }, `Show ${list.length - FIRST} more`);
      traits.append(more);
    }
  }, () => { if (!dead) summary.replaceChildren(h('p', null, 'The notes for this gene did not load. Check your connection and open it again.')); });

  return {
    title: g.symbol, body, cls: 'panel-gene', top: paperDye(g.chrom),
    start(fly) { if (fly) ctx.fly({ chrom: g.chrom, center: geneMid(g), span: geneSpan(g) }, `${g.symbol} on chromosome ${g.chrom}`); },
    destroy() { dead = true; },
  };
}
