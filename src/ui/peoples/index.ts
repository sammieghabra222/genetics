// "Closest neighbours": pick a sampled people, see who their DNA sits nearest,
// then open any two side by side and look at the places they differ.
import type { Ctx } from '../ctx';
import { big, h, icon, isPhone, num, onPhoneChange, plural } from '../dom';
import { findPeople, loadPeoples, missingAnswer, type Compare, type People, type Peoples } from './data';
import { createMap, heat, REGION_DYE, type MapView } from './map';

export interface PeoplesTab {
  el: HTMLElement;
  open(a: string | null, b: string | null): void;
  close(): void;
  isOpen(): boolean;
}

const pct = (v: number): string => `${(v * 100).toFixed(v >= 0.995 || v < 0.1 ? 1 : 0)}%`;

/** Fst is a small number with no everyday meaning, so say it in words too. */
function closeness(d: number): string {
  if (d < 0.002) return 'all but the same';
  if (d < 0.006) return 'very close';
  if (d < 0.015) return 'close';
  if (d < 0.035) return 'a middling distance';
  if (d < 0.07) return 'far';
  return 'about as far apart as sampled people get';
}

export function createPeoples(ctx: Ctx, onRoute: (a: string | null, b: string | null) => void, onLeave: () => void): PeoplesTab {
  let data: Peoples | null = null;
  let map: MapView | null = null;
  let a: number | null = null, b: number | null = null;

  const side = h('div', { class: 'peoples-side' });
  const stage = h('div', { class: 'peoples-stage' });
  const modeBtn = h('button', { type: 'button', class: 'btn btn-ghost mode-btn', 'aria-pressed': 'false', 'aria-label': 'Show genetic space instead of the world' });
  /** The long words do not fit beside the heading on a phone. */
  const nameModeBtn = (toWorld: boolean): void => {
    modeBtn.textContent = toWorld ? (isPhone() ? 'World' : 'Back to the world') : (isPhone() ? 'By DNA' : 'Genetic space');
    modeBtn.setAttribute('aria-label', toWorld ? 'Show the world map instead of genetic space' : 'Show genetic space instead of the world');
  };
  nameModeBtn(false);
  onPhoneChange(() => nameModeBtn(map?.mode() === 'genetic'));
  const back = h('button', { type: 'button', class: 'icon-btn peoples-close', 'aria-label': 'Back to the chromosomes', onclick: () => onLeave() }, icon('close'));
  const head = h('header', { class: 'peoples-head' },
    h('h2', { tabindex: '-1' }, 'Closest neighbours'),
    h('p', { class: 'small quiet peoples-sub' }, 'Every place on Earth where people have been sequenced for the two big open reference projects.'),
    modeBtn, back);
  const el = h('section', { class: 'peoples', hidden: true, 'aria-label': 'Closest neighbours' }, head, stage, side);

  modeBtn.addEventListener('click', () => {
    if (!map) return;
    const next = map.mode() === 'world' ? 'genetic' : 'world';
    map.setMode(next);
    nameModeBtn(next === 'genetic');
    modeBtn.setAttribute('aria-pressed', String(next === 'genetic'));
    caption.textContent = next === 'genetic'
      ? `Now every people sits where its DNA puts it, not where it lives. The two strongest patterns in ${num(data?.snps.pos.length ?? 0)} variants account for ${data?.pcVariance[0] ?? 0}% and ${data?.pcVariance[1] ?? 0}% of the variation. Nobody told it about the map.`
      : 'Each dot is a place where people were sampled. Pick one.';
    ctx.say(next === 'genetic' ? 'Showing genetic space' : 'Showing the world map');
  });
  const caption = h('p', { class: 'small map-caption' }, 'Each dot is a place where people were sampled. Pick one.');

  // ---------- loading ----------
  let loading: Promise<Peoples> | null = null;
  function ensure(): Promise<Peoples> {
    loading ??= loadPeoples().then((d) => {
      data = d;
      map = createMap(d, (i) => pick(i), (i) => hover(i));
      stage.replaceChildren(map.el, caption);
      return d;
    }).catch((e: unknown) => {
      console.error(e);
      stage.replaceChildren(h('p', { class: 'peoples-error' }, 'The map data did not load. Check your connection and try again.'));
      throw e;
    });
    return loading;
  }

  function hover(i: number | null): void {
    if (!data) return;
    for (const row of side.querySelectorAll('.nb-row')) row.classList.toggle('is-hot', i !== null && row.getAttribute('data-pop') === String(i));
  }

  // ---------- picking ----------
  function pick(i: number): void {
    if (a === null) { a = i; b = null; }
    else if (a === i) { a = null; b = null; }
    else if (b === i) { b = null; }
    else { b = i; }
    paint(true);
  }

  function paint(route: boolean): void {
    const d = data;
    if (!d || !map) return;
    map.shade(a);
    map.select(a, b);
    if (route) onRoute(a === null ? null : d.pops[a].id, b === null ? null : d.pops[b].id);
    if (map.mode() === 'world') {
      caption.textContent = a === null
        ? 'Each dot is a place where people were sampled. Pick one.'
        : b === null
          ? `Green sits closest to the ${d.pops[a].name}, red furthest. Pick a second people to compare.`
          : `The ${d.pops[a].name} in ink, the ${d.pops[b].name} in red.`;
    }
    if (a === null) side.replaceChildren(home(d));
    else if (b === null) side.replaceChildren(neighbours(d, a));
    else side.replaceChildren(compare(d, a, b));
    side.scrollTop = 0;
  }

  // ---------- the three side panels ----------
  function home(d: Peoples): HTMLElement {
    const results = h('div', { class: 'nb-results' });
    const input = h('input', {
      type: 'text', class: 'nb-input', autocomplete: 'off', spellcheck: 'false',
      'aria-label': 'Search the sampled peoples', placeholder: 'A people, a country, a language…',
    });
    const render = (): void => {
      const q = input.value.trim();
      if (!q) { results.replaceChildren(browse(d)); return; }
      const miss = missingAnswer(d, q);
      const hits = findPeople(d, q);
      const kids: HTMLElement[] = [];
      if (miss) kids.push(h('p', { class: 'nb-missing' }, miss));
      if (hits.length) kids.push(h('ul', { class: 'nb-list' }, ...hits.map((x) => row(d, x.pop))));
      else if (!miss) kids.push(h('p', { class: 'nb-missing' }, `Nothing in the data answers to “${q}”. Only ${d.pops.length} places on Earth were sampled, so most of the world is missing. Try a country, a language or a people's name.`));
      results.replaceChildren(...kids);
    };
    input.addEventListener('input', render);
    const box = h('div', { class: 'nb-search' }, icon('search', 22), input);
    const wrap = h('div', { class: 'nb-home' },
      h('p', { class: 'nb-lede' }, 'Pick the people you want to start from. Everyone else is then coloured by how far their DNA sits from theirs.'),
      box, results);
    render();
    return wrap;
  }

  function browse(d: Peoples): HTMLElement {
    const byRegion = new Map<string, number[]>();
    d.pops.forEach((p, i) => { byRegion.set(p.region, [...(byRegion.get(p.region) ?? []), i]); });
    const order = ['Africa', 'Middle East and North Africa', 'Europe', 'Central and South Asia', 'East Asia', 'Oceania', 'Americas'];
    return h('div', null, ...order.filter((r) => byRegion.has(r)).map((r) =>
      h('section', { class: 'nb-region' },
        h('h3', null, h('span', { class: 'nb-swatch', style: { background: REGION_DYE[d.pops[byRegion.get(r)![0]].regionId] } }), r),
        h('ul', { class: 'nb-list' }, ...byRegion.get(r)!.map((i) => row(d, i))))));
  }

  function row(d: Peoples, i: number, dist?: number, max?: number): HTMLElement {
    const p = d.pops[i];
    // A long bar means close. The colour is the same one the dot wears on the map.
    const bar = dist !== undefined
      ? h('span', { class: 'nb-bar', style: { '--w': `${Math.max(4, (1 - dist / (max || 1)) * 100)}%`, '--c': heat(dist / (max || 1)) } })
      : null;
    const btn = h('button', {
      type: 'button', class: 'nb-row', 'data-pop': String(i),
      onclick: () => pick(i),
      onpointerenter: () => map?.select(a, a === null || a === i ? null : i),
      onpointerleave: () => map?.select(a, b),
    },
      bar,
      h('span', { class: 'nb-name' }, p.name),
      h('span', { class: 'nb-where quiet small' }, p.where),
      dist !== undefined ? h('span', { class: 'nb-num' }, dist.toFixed(4)) : null);
    return h('li', null, btn);
  }

  function neighbours(d: Peoples, i: number): HTMLElement {
    const p = d.pops[i];
    const ns = d.neighbours(i);
    const max = ns[ns.length - 1].d || 1;
    const nearest = ns[0];
    return h('div', { class: 'nb-picked' },
      h('button', { type: 'button', class: 'nb-back', onclick: () => { a = null; b = null; paint(true); } }, '← All peoples'),
      h('h3', { class: 'nb-title' }, p.name),
      h('p', { class: 'small quiet' }, `${p.where} · ${plural(p.n, 'person', 'people')} sequenced · ${p.panel}`),
      h('p', { class: 'nb-lede' },
        `Their nearest neighbour in this data is the ${d.pops[nearest.j].name}, who are ${closeness(nearest.d)}. Pick a second people to see where the two match and where they part.`),
      h('ol', { class: 'nb-list nb-ranked' }, ...ns.map((x) => row(d, x.j, x.d, max))),
      h('p', { class: 'nb-foot small quiet' },
        'The number is Fst: 0 would mean the two are indistinguishable in these variants, 1 would mean they share nothing. Real human numbers are small, which is the point.'));
  }

  // ---------- comparison ----------
  function compare(d: Peoples, i: number, j: number): HTMLElement {
    const A = d.pops[i], B = d.pops[j];
    const c = d.compare(i, j);
    const total = d.snps.pos.length;
    const dist = d.dist(i, j);
    const rank = d.neighbours(i).findIndex((x) => x.j === j) + 1;

    const swap = h('button', { type: 'button', class: 'nb-back', onclick: () => { b = null; paint(true); } }, `← Back to the ${A.name}`);
    const heads = h('div', { class: 'cmp-heads' },
      h('span', { class: 'cmp-who cmp-a' }, A.name),
      h('span', { class: 'cmp-vs quiet small' }, 'and'),
      h('span', { class: 'cmp-who cmp-b' }, B.name));

    const headline = h('p', { class: 'cmp-headline' },
      h('strong', null, pct(c.sameLetter)),
      ` of these ${num(total)} places in the genome have the same commonest letter in both. `,
      h('span', { class: 'quiet' }, `They are ${closeness(dist)}: of the ${d.pops.length - 1} other peoples here, the ${B.name} are the ${rank === 1 ? 'closest' : `${num(rank)}${rank === 2 ? 'nd' : rank === 3 ? 'rd' : 'th'} closest`} to the ${A.name}.`));

    const sharp = c.top.slice(0, 40);
    const bothSides = sharp.filter((x) => x.a > 0 && x.a < 1 && x.b > 0 && x.b < 1).length;
    const both = h('p', { class: 'cmp-note' },
      `Even the sharpest differences are differences of degree. Of the ${num(sharp.length)} biggest gaps listed below, ${num(bothSides)} have both letters present in both peoples. The letters are shared; what moves is how often each one turns up.`);

    const top = h('div', { class: 'cmp-rows' }, ...c.top.slice(0, 40).map((diff) => diffRow(d, diff, i, j)));

    return h('div', { class: 'cmp' },
      swap, heads, headline, histogram(c, total), both,
      h('h4', { class: 'cmp-h' }, 'Where they differ most'),
      h('p', { class: 'small quiet cmp-sub' }, `The ${num(Math.min(40, c.top.length))} places, out of ${num(total)}, where the gap in how common a letter is comes out largest. Open any of them to go down to the letters themselves.`),
      top,
      h('p', { class: 'nb-foot small quiet' },
        'These are the sharpest differences in a sample of common variants, not a list of what makes the two peoples different. Most of them sit in stretches that do nothing we know of, and a difference in frequency says nothing about any one person.'));
  }

  function diffRow(d: Peoples, diff: { i: number; a: number; b: number; gap: number }, i: number, j: number): HTMLElement {
    const s = d.snps;
    const chrom = s.chrom[diff.i], pos = s.pos[diff.i];
    const ref = s.ref[diff.i], alt = s.alt[diff.i];
    const gene = s.gene[diff.i];
    const title = gene || `Chromosome ${chrom}`;
    const sub = gene ? (s.geneName[diff.i] || `Chromosome ${chrom}`) : 'between genes';
    const barFor = (v: number, cls: string): HTMLElement =>
      h('span', { class: `cmp-bar ${cls}` }, h('span', { class: 'cmp-fill', style: { width: `${Math.max(1.5, v * 100)}%` } }), h('span', { class: 'cmp-pc' }, pct(v)));
    return h('button', {
      type: 'button', class: 'cmp-row',
      onclick: () => {
        ctx.say(`Flying to letter ${num(pos)} of chromosome ${chrom}`);
        onLeave();
        ctx.go({ k: 'at', chrom, pos, span: 34 });
      },
    },
      h('span', { class: 'cmp-gene' }, title, h('span', { class: 'cmp-gene-sub quiet small' }, sub)),
      h('span', { class: 'cmp-letters' }, h('b', null, ref), ' or ', h('b', null, alt)),
      h('span', { class: 'cmp-bars' }, barFor(diff.a, 'is-a'), barFor(diff.b, 'is-b')),
      h('span', { class: 'cmp-go quiet small' }, `chr${chrom}:${num(pos)}`, icon('arrow', 18)));
  }

  function histogram(c: Compare, total: number): HTMLElement {
    const max = Math.max(...c.hist);
    // Square-rooted heights, or the first bar would be the only one you could see.
    const bars = c.hist.map((v, k) =>
      h('span', {
        class: 'hist-bar', style: { height: `${Math.max(1.5, Math.sqrt(v / max) * 100)}%`, '--c': heat(k / 19) },
        title: `${plural(v, 'variant')} differ by ${k * 5} to ${k * 5 + 5} points in a hundred`,
      }));
    return h('figure', { class: 'hist' },
      h('div', {
        class: 'hist-bars', role: 'img',
        'aria-label': `A chart of how much each variant differs. ${pct(c.nearlySame)} of the ${num(total)} differ by less than five points in a hundred.`,
      }, ...bars),
      h('div', { class: 'hist-axis small quiet' }, h('span', null, 'no difference'), h('span', null, 'opposite')),
      h('figcaption', { class: 'small quiet' },
        `Every variant, grouped by how far apart the two peoples are at it. ${pct(c.nearlySame)} sit in the first bar: less than five points in a hundred between them. Bar heights are square-rooted, or the rest would be invisible.`));
  }

  // ---------- open and close ----------
  return {
    el,
    isOpen: () => !el.hidden,
    open(ida, idb) {
      el.hidden = false;
      void ensure().then((d) => {
        a = ida ? d.pops.findIndex((p) => p.id === ida) : -1;
        b = idb ? d.pops.findIndex((p) => p.id === idb) : -1;
        if (a! < 0) a = null;
        if (b! < 0 || a === null) b = null;
        paint(false);
        if (!isPhone()) head.querySelector('h2')?.focus({ preventScroll: true });
      }).catch(() => { /* already shown */ });
    },
    close() { el.hidden = true; },
  };
}

export type { People };
export { big };
