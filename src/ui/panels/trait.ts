import type { ChromId, Pin, TraitIndexEntry, Variant } from '../../types';
import { chromName, letterSpan, type Ctx, type PanelView } from '../ctx';
import { dyeHex } from '../color';
import { attr, h, link, num, plural, s } from '../dom';

const PAGE = 12;

/** ClinVar's shorthand, said out loud. The original wording is shown when a row is opened. */
function inPlainWords(e: string): string {
  const [what, ...rest] = e.split(', '), how = rest.join(', ');
  const main = /^pathogenic\/likely/i.test(what) ? 'Known or likely to cause illness' : /^likely pathogenic/i.test(what) ? 'Likely to cause illness' : /^pathogenic/i.test(what) ? 'Known to cause illness'
    : /drug response/i.test(what) ? 'Changes how a medicine works' : /risk factor/i.test(what) ? 'Raises the risk' : /protective/i.test(what) ? 'Seems to protect' : /association/i.test(what) ? 'Seen more often with this' : '';
  const review = /several|submitters agree/i.test(how) ? 'several labs agree' : /expert panel/i.test(how) ? 'checked by an expert panel' : /guideline/i.test(how) ? 'in a practice guideline' : /one submitter/i.test(how) ? 'reported by one lab' : /no review/i.test(how) ? 'reported without a full review' : '';
  return main && review ? `${main}, ${review}` : e;
}

export function traitPanel(ctx: Ctx, t: TraitIndexEntry): PanelView {
  const { store, engine } = ctx;
  let variants: Variant[] = [], selected = '', shown = PAGE, dead = false;
  const lead = h('div', { class: 'prose' }), map = h('div', { class: 'threadmap' }), list = h('div');
  const disease = t.kind === 'disease';

  const where = (v: Variant): string => (v.gene ? `Chromosome ${v.chrom}, near ${v.gene}` : `Chromosome ${v.chrom}`);
  function open(v: Variant): void {
    selected = v.id;
    draw();
    ctx.refreshPins();
    ctx.fly({ chrom: v.chrom, center: v.pos, span: letterSpan() }, `one letter${v.gene ? ` near ${v.gene}` : ''} on chromosome ${v.chrom}`);
  }

  function drawMap(): void {
    const max = Math.max(...store.chromosomes.map((c) => c.length));
    const by = new Map<ChromId, Variant[]>();
    for (const v of variants) by.set(v.chrom, [...(by.get(v.chrom) ?? []), v]);
    const chrom = engine.view().chrom;
    map.replaceChildren(...store.chromosomes.map((c) => {
      const vs = by.get(c.id) ?? [], H = 74, len = Math.max(12, (c.length / max) * H);
      const y = (p: number): number => 5 + (p / c.length) * len, cen = y((c.centromere[0] + c.centromere[1]) / 2);
      const svg = s('svg', { viewBox: `0 0 28 ${H + 10}`, 'aria-hidden': 'true' },
        s('path', { d: `M14 5 V${cen - 2} M14 ${cen + 2} V${5 + len}`, stroke: dyeHex(c.id), 'stroke-width': 6, 'stroke-linecap': 'round', opacity: vs.length ? 1 : 0.35 }));
      vs.forEach((v) => svg.append(s('path', { d: `M7 ${y(v.pos).toFixed(1)} H21`, stroke: '#2B1744', 'stroke-width': 2.2, 'stroke-linecap': 'round' })));
      return h('button', {
        type: 'button', class: 'mini', 'aria-label': `Chromosome ${c.id}, ${vs.length ? plural(vs.length, 'variant') : 'no variants listed'}`,
        'aria-current': chrom === c.id ? 'true' : null,
        onclick: () => ctx.fly({ chrom: c.id }, chromName(c.id)),
      }, svg, h('span', null, c.id));
    }));
  }

  function row(v: Variant): HTMLElement {
    const on = v.id === selected;
    const w = 14 + v.strength * 86;
    const thread = s('svg', { class: 'strength', viewBox: '0 0 108 14', 'aria-hidden': 'true' },
      s('path', { d: 'M3 7 H105', stroke: 'currentColor', 'stroke-width': 2, 'stroke-dasharray': '1 6', 'stroke-linecap': 'round', opacity: 0.4 }),
      s('path', { d: `M4 7 H${w}`, stroke: '#E8325A', 'stroke-width': 5, 'stroke-linecap': 'round' }), s('circle', { cx: w, cy: 7, r: 6, fill: '#E8325A' }));
    const word = v.strength > 0.75 ? 'Very strong evidence' : v.strength > 0.45 ? 'Strong evidence' : v.strength > 0.2 ? 'Good evidence' : 'Some evidence';
    // p-values say little to most people: lead with words, keep the number for the opened row
    const study = /^p\s*(?:[=<≤]|below)\s*(\S+)(?: in a study of ([\d,]+) people)?/i.exec(v.evidence);
    const plain = !study ? inPlainWords(v.evidence) : (/not firm/.test(v.evidence) ? 'An early hint, not firm' : word) + (study[2] ? `, from ${study[2]} people` : '');
    const btn = h('button', { type: 'button', class: 'variant', 'aria-current': on ? 'true' : null, onclick: () => open(v) },
      h('span', { class: 'variant-top' }, h('span', { class: 'variant-gene' }, v.gene || v.id.replace(/^clinvar:/, 'ClinVar ')), thread, study ? null : h('span', { class: 'sr' }, word)),
      h('span', { class: 'small' }, plain),
      h('span', { class: 'small quiet' }, where(v)));
    const li = h('li', { class: on ? 'is-on' : null }, btn);
    if (on) li.append(h('p', { class: 'small variant-more' },
      v.ref && v.alt ? `${v.ref.length > 8 ? 'A longer stretch' : v.ref} becomes ${v.alt.length > 8 ? 'a longer stretch' : v.alt} at letter ${num(v.pos)}. ` : `Letter ${num(v.pos)}. `,
      study ? `The study reports ${v.evidence.replace(/ in a study.*/, '')}. The smaller that number, the harder it is to put down to luck. ` : `${v.source} files it as “${v.evidence}”. `,
      link(`${/^rs/.test(v.id) ? v.id + ' in the ' : 'See it in '}${v.source}`, v.url)));
    return li;
  }

  function draw(): void {
    if (!variants.length) return;
    const ul = h('ul', { class: 'variants' }, ...variants.slice(0, shown).map(row));
    list.replaceChildren(h('h3', null, disease ? 'Best documented letters' : 'Strongest links'),
      h('p', { class: 'small quiet' }, 'A longer thread means firmer evidence, not a bigger effect. Pick one to fly to it.'), ul);
    if (variants.length > shown) list.append(h('button', {
      type: 'button', class: 'btn', onclick: () => { const from = shown; shown += 24; draw(); (list.querySelectorAll('.variant')[from] as HTMLElement | undefined)?.focus(); },
    }, 'Show more'));
  }

  const counts = `${plural(t.links, 'variant link')} across ${plural(t.genes, 'gene')}`;
  const lower = /^[A-Z][a-z]/.test(t.name) ? t.name[0].toLowerCase() + t.name.slice(1) : t.name;
  const effect = (): string => {
    const clinic = variants.filter((v) => v.source === 'ClinVar').length;
    if (clinic > variants.length / 2) return `${counts}. Labs reported these in people being tested. Carrying one does not always mean getting ill.`;
    if (clinic) return `${counts}. A few can cause illness by themselves. Most only shift the odds, or how the illness plays out.`;
    if (disease) return `${counts}. Found by comparing many people. Most shift the odds only a little, or change how the illness plays out.`;
    return t.links > 20 ? `${counts}. Each one nudges ${lower} a tiny bit. No single letter decides it.` : `${counts}. These shift the odds a little. They do not decide anything.`;
  };
  const mapNote = h('p', { class: 'small quiet' });
  const countLine = h('p', { class: 'counts' }, `${counts}.`);
  const body = h('div', null,
    h('div', { class: 'pad pad-top' },
      h('h2', { tabindex: '-1' }, t.name),
      lead,
      countLine,
      map, mapNote,
      disease ? h('p', { class: 'medical' }, 'This is for curiosity, not medical advice. If something here worries you, a doctor or genetic counsellor can help.') : null,
      list));
  lead.append(h('p', { class: 'quiet' }, 'Looking it up…'));

  store.trait(t.id).then((d) => {
    if (dead) return;
    lead.replaceChildren(...(d?.description ? [h('p', null, d.description)] : []));
    variants = d?.variants ?? [];
    countLine.textContent = effect();
    mapNote.textContent = variants.length < t.links && variants.length > 1 ? `Each mark is a variant. We show the ${num(variants.length)} with the firmest evidence.` : variants.length ? 'Each mark is a variant.' : '';
    drawMap(); draw();
    if (!variants.length) list.replaceChildren(h('p', { class: 'quiet' }, 'We have the count for this one but no exact positions to show.'));
    ctx.refreshPins();
  }, () => { if (!dead) lead.replaceChildren(h('p', null, 'The details did not load. Check your connection and open this again.')); });

  let lastChrom: ChromId | null = engine.view().chrom;
  return {
    title: t.name, body, cls: 'panel-trait',
    pins: (chrom): Pin[] => variants.filter((v) => v.chrom === chrom).map((v) => ({ id: v.id, pos: v.pos, label: v.gene || v.id, ...(v.id === selected ? { color: '#2B1744' } : {}) })),
    onPin(id) {
      const v = variants.find((k) => k.id === id);
      if (!v) return false;
      const i = variants.indexOf(v);
      if (i >= shown) shown = i + 1;
      open(v);
      list.querySelector('.is-on')?.scrollIntoView({ block: 'nearest' });
      return true;
    },
    onView(v) {
      if (v.chrom === lastChrom) return;
      lastChrom = v.chrom;
      map.querySelectorAll('.mini').forEach((b, i) => { if (store.chromosomes[i].id === v.chrom) attr(b, { 'aria-current': 'true' }); else b.removeAttribute('aria-current'); });
    },
    destroy() { dead = true; },
  };
}
