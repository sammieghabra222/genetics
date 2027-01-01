import { explainPair } from './explainer';
import { fstPercent } from './comparison';
import { areaSamples, loadAtlas, searchAtlas, sharedSamples, type Atlas, type Entry } from './atlas';
import { directory, historyNote, studyNote } from './directory';
import type { Ctx } from '../ctx';
import { big, h, icon, isPhone, link, num, onPhoneChange, plural } from '../dom';
import { loadCommunities, loadPeoples, loadRegional, southernPanel, type GlobalPanel, type Compare, type People, type Peoples } from './data';
import { createMap, heat, type MapView } from './map';

export interface PeoplesTab {
  el: HTMLElement;
  open(a: string | null, b: string | null): void;
  close(): void;
  isOpen(): boolean;
}

const pct = (v: number): string => `${(v * 100).toFixed(v >= 0.995 || v < 0.1 ? 1 : 0)}%`;

export function createPeoples(ctx: Ctx, onRoute: (a: string | null, b: string | null) => void, onLeave: () => void): PeoplesTab {
  let data: Peoples | null = null;
  let map: MapView | null = null;
  let a: number | null = null, b: number | null = null;

  let atlas: Atlas;
  let browse: ReturnType<typeof directory>;
  let lastDirectory: string | null = null;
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
    h('h2', { tabindex: '-1' }, 'Human atlas'),
    h('p', { class: 'small quiet peoples-sub' }, 'Explore communities, migration histories and genetic comparisons.'),
    modeBtn, back);
  const el = h('section', { class: 'peoples', hidden: true, 'aria-label': 'Human atlas' }, head, stage, side);

  const caption = h('p', { class: 'small map-caption' });
  const panels: Peoples[] = [];
  let focus: number[] = [];
  const zoomBtn = h('button', { type: 'button', class: 'nb-zoom', hidden: true }, 'Show world');
  zoomBtn.addEventListener('click', () => {
    const zoomIn = zoomBtn.getAttribute('aria-pressed') !== 'true';
    map?.focusGroup(zoomIn ? focus : []);
    zoomBtn.setAttribute('aria-pressed', String(zoomIn));
    zoomBtn.textContent = zoomIn ? 'Show world' : 'Zoom to selection';
  });
  const title = (d: Peoples): string => ({
    global: 'DNA letters', regional: 'Human Origins', communities: 'Worldwide', southern: 'South Africa',
  })[d.kind];
  const source = (d: Peoples): HTMLElement => h('p', { class: 'small quiet nb-source' },
    link(d.source, d.sourceUrl));

  function describeMap(): void {
    if (!data || !map) return;
    const genetic = map.mode() === 'genetic' && data.kind === 'global';
    nameModeBtn(genetic);
    modeBtn.hidden = data.kind !== 'global';
    modeBtn.setAttribute('aria-pressed', String(genetic));
    const layout = genetic
      ? 'Two principal components of variant frequencies. Positions are spread out for readability.'
      : data.kind === 'regional' || data.kind === 'southern'
        ? 'Dots mark approximate regions associated with study labels. Collection sites may differ.'
        : 'Dots are spread apart to show nearby samples. Locations are approximate.';
    caption.textContent = a === null ? layout : b === null
      ? `Green means closer to the ${data.pops[a].name} sample, red means farther away. ${layout}`
      : `${data.pops[a].name} in purple and ${data.pops[b].name} in red. ${layout}`;
  }

  modeBtn.addEventListener('click', () => {
    if (!map || data?.kind !== 'global') return;
    map.setMode(map.mode() === 'world' ? 'genetic' : 'world');
    describeMap();
    ctx.say(caption.textContent!);
  });

  let loading: Promise<void> | null = null;
  function ensure(): Promise<void> {
    loading ??= Promise.all([loadCommunities(), loadRegional(), loadPeoples()]).then(async (loaded) => {
      panels.push(...loaded, southernPanel());
      atlas = await loadAtlas(panels);
      browse = directory(atlas, stage, side, (id) => show(id, null, true));
    }).catch((e: unknown) => {
      console.error(e);
      stage.replaceChildren(h('p', { class: 'peoples-error' }, 'The map data did not load. Check your connection and try again.'));
      throw e;
    });
    return loading;
  }

  function show(id: string | null, second: string | null, route: boolean): void {
    const item = id ? atlas.byId.get(id) : undefined;
    if (item?.kind === 'dna' && id?.startsWith('gasp')) id = item.id;
    const d = panels.find((panel) => panel.pops.some((p) => p.id === id));
    if (!d) {
      map?.destroy();
      map = data = a = b = null;
      modeBtn.hidden = true;
      lastDirectory = id;
      browse.open(id);
      if (route) onRoute(id, null);
      return;
    }
    activate(d);
    a = d.pops.findIndex((p) => p.id === id);
    const j = d.pops.findIndex((p) => p.id === second);
    b = j < 0 || j === a ? null : j;
    const requested = second && j < 0 ? atlas.byId.get(second) : null;
    paint(route, requested?.name);
  }

  function activate(d: Peoples): void {
    if (data === d) return;
    map?.destroy();
    data = d;
    map = createMap(d, pick, (i) => {
      for (const row of side.querySelectorAll('.nb-row')) {
        row.classList.toggle('is-hot', i !== null && row.getAttribute('data-pop') === d.pops[i].id);
      }
    });
    stage.replaceChildren(map.el, h('div', { class: 'nb-map-footer' }, caption, zoomBtn));
  }

  function pick(i: number): void {
    if (a === i) { show(lastDirectory, null, true); return; }
    else if (b === i) { b = null; }
    else { b = i; }
    paint(true);
  }

  function paint(route: boolean, query = ''): void {
    const d = data;
    if (!d || !map || a === null) return;
    zoomBtn.hidden = true;
    if (d.kind === 'communities' || d.kind === 'regional') {
      const indices = b !== null ? [a, b]
        : d.pops.flatMap((p, i) => p.where === d.pops[a!].where ? [i] : []);
      focus = indices;
      zoomBtn.hidden = !focus.length;
      const zoomIn = b !== null || d.kind === 'communities';
      zoomBtn.textContent = zoomIn ? 'Show world' : 'Zoom to selection';
      zoomBtn.setAttribute('aria-pressed', String(zoomIn));
      map.focusGroup(zoomIn ? focus : []);
    }
    map.shade(a);
    map.select(a, b);
    if (route) onRoute(d.pops[a].id, b === null ? null : d.pops[b].id);
    describeMap();
    if (b === null) side.replaceChildren(neighbours(d, a, query));
    else side.replaceChildren(compare(d, a, b));
    side.scrollTop = 0;
    if (route && !isPhone()) side.querySelector<HTMLElement>('.nb-back, [aria-pressed="true"]')?.focus({ preventScroll: true });
  }

  function searchBox(placeholder: string, render: (query: string) => void, value: string): HTMLElement {
    const input = h('input', {
      type: 'search', value, class: 'nb-input', autocomplete: 'off', spellcheck: 'false', dir: 'auto',
      'aria-label': placeholder, placeholder,
    });
    input.addEventListener('input', () => render(input.value.trim()));
    return h('div', { class: 'nb-search' }, icon('search', 22), input);
  }

  function row(d: Peoples, i: number, dist?: number, max?: number): HTMLElement {
    const p = d.pops[i];
    // As in the pair charts, a shorter bar means less differentiation.
    const bar = dist !== undefined
      ? h('span', { class: 'nb-bar', style: { '--w': `${Math.max(0, dist / (max || 1)) * 100}%`, '--c': heat(dist / (max || 1)) } })
      : null;
    const btn = h('button', {
      type: 'button', class: 'nb-row', 'data-pop': p.id,
      onclick: () => pick(i),
      onpointerenter: () => { if (d === data) map?.select(a ?? i, a === null || a === i ? null : i); },
      onpointerleave: () => map?.select(a, b),
    },
      bar,
      h('span', { class: 'nb-name' }, p.name),
      h('span', { class: 'nb-where quiet small' }, p.region === 'Ancient DNA' ? 'Ancient DNA · ' : '', p.where,
        d.kind === 'regional' ? '' : ` · ${plural(d.pops[i].n, 'person', 'people')}`),
      dist !== undefined ? h('span', { class: 'nb-num' }, fstPercent(d, dist)) : null);
    return h('li', null, btn);
  }

  function neighbours(d: Peoples, i: number, query: string): HTMLElement {
    const p = d.pops[i];
    const ns = d.neighbours(i);
    const max = ns[ns.length - 1].d || 1;
    const results = h('div', { 'aria-live': 'polite' });
    const profile = atlas.byId.get(p.id)!;
    const describe = (panel: Peoples, k: number) => panel.kind === 'global'
      ? panel.pops[k].where + ' (' + panel.pops[k].panel + ')' : panel.pops[k].where;
    const studyButton = ({ panel, a: left, b: right }: ReturnType<typeof sharedSamples>[number]) => {
      const first = panel.pops[left], second = panel.pops[right];
      return h('button', { class: 'atlas-entry', type: 'button', 'data-pair': first.id + '/' + second.id,
        onclick: () => show(first.id, second.id, true) },
        h('span', null, h('strong', null, first.name + ' and ' + second.name),
          h('span', { class: 'small quiet' }, title(panel) + ' · ' +
            (first.region === 'Ancient DNA' || second.region === 'Ancient DNA' ? 'Ancient DNA · ' : '') +
            describe(panel, left) + ' / ' + describe(panel, right))),
        h('span', { class: 'nb-num' }, fstPercent(panel, panel.dist(left, right))));
    };
    const alternativesFor = (items: Entry[]) => items.flatMap((item) => sharedSamples(profile, item))
      .filter(({ panel, a }) => panel !== d || a !== i);
    const extra = alternativesFor(atlas.entries);
    const render = (q: string): void => {
      const found = q ? searchAtlas(atlas.entries, q) : [];
      const filtered = q ? ns.filter(({ j }) => found.includes(atlas.byId.get(d.pops[j].id)!)) : ns;
      const list = h('ol', { class: 'nb-list nb-ranked' }, ...filtered.map((x) => row(d, x.j, x.d, max)));
      const options = q ? alternativesFor(found) : extra;
      if (filtered.length || options.length) {
        results.replaceChildren();
        const more = options.length ? h('details', { class: 'atlas-history', open: !!q },
          h('summary', null, 'More sample comparisons · ' + num(options.length)),
          h('p', null, 'Each row opens the samples measured together in that study. Compare percentages within one study.'),
          ...options.map(studyButton)) : null;
        if (more && !q) results.append(more);
        if (filtered.length) results.append(
          h('div', { class: 'nb-key small quiet' }, title(d) + ' · closest first', h('span', null, 'Differentiation (FST)')), list);
        if (more && q) results.append(more);
        return;
      }
      const targets = found.filter((item) => item !== profile);
      const local = areaSamples(atlas.entries, targets).flatMap((item) => sharedSamples(profile, item));
      const dna = targets.filter((item) => item.kind === 'dna');
      const otherStarts = !local.length && dna.length === 1
        ? areaSamples(atlas.entries, [profile]).flatMap((item) => sharedSamples(item, dna[0])) : [];
      results.replaceChildren(h('p', { class: 'atlas-notice' },
        !found.length ? 'No matching record. Try another name or place.' :
        found.length === 1 && found[0] === profile ? 'Already selected. Choose another community.' :
        local.length ? 'No direct comparison for that label. These other samples from the same area have separate measurements.' :
        otherStarts.length ? 'No shared study for this pair. You can change the first sample to one of these others from the same area.' :
        'No direct comparison in a shared study. Open a record below to explore it separately.'),
        ...local.map(studyButton),
        ...otherStarts.map(studyButton),
        ...targets.map((entry) =>
          h('button', { class: 'atlas-entry', onclick: () => show(entry.id, null, true) },
            entry.name, h('span', { class: 'small quiet' }, atlas.places[entry.place].name))));
    };
    render(query);
    const sample = d.pops[i];
    const details = d.kind === 'regional' ? p.region + ' · ' + title(d)
      : p.where + ' · ' + plural(d.pops[i].n, 'person', 'people') + ' · ' + (d.kind === 'global' ? d.pops[i].panel : title(d));
    const alternatives = profile.samples.filter((x) => x.panel.pops[x.i].id !== sample.id);
    return h('div', { class: 'nb-picked' },
      h('button', { type: 'button', class: 'nb-back', onclick: () => show(lastDirectory, null, true) }, '← Back to atlas'),
      h('h3', { class: 'nb-title' }, p.name),
      h('p', { class: 'small quiet' }, details),
      source(d),
      historyNote(atlas.places[profile.place].zone),
      alternatives.length ? h('details', { class: 'atlas-history' },
        h('summary', null, 'Other samples under this name · ' + alternatives.length),
        ...alternatives.map(({ panel, i: k }) => h('button', { class: 'atlas-entry',
          onclick: () => show(panel.pops[k].id, null, true) },
          describe(panel, k), h('span', { class: 'small quiet' }, title(panel),
            panel.kind === 'regional' ? '' : ' · ' + panel.pops[k].n + ' people'))),
        studyNote(profile)) : studyNote(profile),
      p.id === 'hosyrian' ? h('p', { class: 'nb-missing small' }, 'The Syrian sample has no separate estimates by city or religious community.') : null,
      h('p', { class: 'nb-lede small' }, 'Lower percentages mean DNA variants occur at more similar rates. FST measures genetic differentiation. It doesn’t give the percentage of DNA letters that differ.',
        ns[0].d <= 0 ? ' Zero and negative estimates appear as ≈0%.' : ''),
      searchBox('Compare across all studies…', render, query),
      results);
  }

  function compare(d: Peoples, i: number, j: number): HTMLElement {
    const A = d.pops[i], B = d.pops[j];
    const swap = h('button', { type: 'button', class: 'nb-back', onclick: () => { b = null; paint(true); } }, `← Back to ${A.name}`);
    const heads = h('div', { class: 'cmp-heads' },
      h('span', { class: 'cmp-who cmp-a' }, A.name),
      h('span', { class: 'cmp-vs quiet small' }, 'and'),
      h('span', { class: 'cmp-who cmp-b' }, B.name));
    const { summary, scope, examples, explore, methods, shared } = explainPair(d, i, j, pick);
    if (d.kind !== 'global') {
      return h('div', { class: 'cmp' }, swap, heads, summary, scope, source(d),
        examples, explore, shared, methods);
    }
    const c = d.compare(i, j);
    const total = d.snps.pos.length;
    const headline = h('p', { class: 'cmp-headline' },
      h('strong', null, pct(c.sameLetter)),
      ` of these ${num(total)} selected sites have the same most common letter in both samples. The average gap in variant frequency is ${(c.meanGap * 100).toFixed(1)} percentage points across these sites.`);

    const sharp = c.top.slice(0, 40);
    const bothSides = sharp.filter((x) => x.a > 0 && x.a < 1 && x.b > 0 && x.b < 1).length;
    const both = h('p', { class: 'cmp-note' },
      `Even the sharpest differences are differences of degree. Of the ${num(sharp.length)} biggest gaps listed below, ${num(bothSides)} have both letters present in both peoples. The letters are shared; what moves is how often each one turns up.`);

    const top = h('div', { class: 'cmp-rows' }, ...c.top.slice(0, 40).map((diff) => diffRow(d, diff, i, j)));

    return h('div', { class: 'cmp' },
      swap, heads, summary, scope, source(d), headline, histogram(c, total), both,
      examples, explore, shared, methods,
      h('h4', { class: 'cmp-h' }, 'Where they differ most'),
      h('p', { class: 'small quiet cmp-sub' }, `The ${num(Math.min(40, c.top.length))} places, out of ${num(total)}, where the gap in how common a letter is comes out largest. Open any of them to go down to the letters themselves.`),
      top,
      h('p', { class: 'nb-foot small quiet' },
        'These are the sharpest differences in a sample of common variants, not a list of what makes the two peoples different. Most of them sit in stretches that do nothing we know of, and a difference in frequency says nothing about any one person.'));
  }

  function diffRow(d: GlobalPanel, diff: { i: number; a: number; b: number; gap: number }, i: number, j: number): HTMLElement {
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
      void ensure().then(() => {
        show(ida, idb, false);
        if (!isPhone()) head.querySelector('h2')?.focus({ preventScroll: true });
      }).catch(() => { /* already shown */ });
    },
    close() { el.hidden = true; browse?.reset(); lastDirectory = null; },
  };
}

export type { People };
export { big };
