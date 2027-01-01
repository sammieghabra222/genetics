import { h, icon, link, num, plural, s } from '../dom';
import { areas, areaSamples, histories, searchAtlas, type Atlas, type Entry, type Point } from './atlas';
import { declump } from './map';
import { project } from './worldmap';

const tags = { dna: 'DNA', study: 'Study', group: 'Community', history: 'Historical' };
const year = (date: string) => date.startsWith('-') ? date.slice(1) + ' BCE' : date;
const placeId = (code: string) => 'place' + code.toLowerCase();
const areaId = (name: string) => 'area' + areas.findIndex(([area]) => area === name);
const dye = (name: string) => areas.find(([area]) => area === name)?.[3] ?? '#B9C6F2';

export function studyNote(item: Entry): HTMLElement | null {
  const r = item.research;
  if (!r) return null;
  return h('p', { class: 'small atlas-citation' }, ...(r.study === 'gasp'
    ? [link('GenomeAsia (2019), Table S1a', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC7054211/'),
      ` reports ${plural(r.n!, 'sample')} under this label. The sample inventory gives no distances for ranking this cohort.`]
    : [link('Almarri et al. (2021), Fig. 1', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC8445022/'),
      ' includes this group in a study of the Middle East. No pairwise ranking from this study is loaded.']));
}

export function historyNote(area: string): HTMLElement {
  const [title, text, url] = histories[area];
  return h('details', { class: 'atlas-history' }, h('summary', null, title),
    h('p', null, text), link('Read the regional history', url));
}

export function directory(atlas: Atlas, stage: HTMLElement, side: HTMLElement, navigate: (id: string | null) => void) {
  const { entries, places, byId } = atlas;
  const allPlaces = Object.keys(places).sort((a, b) => places[a].name.localeCompare(places[b].name));
  const perPlace = new Map<string, Entry[]>();
  for (const id of allPlaces) perPlace.set(id, entries.filter((e) => e.place === id).sort((a, b) => a.name.localeCompare(b.name)));
  const perArea = areas.map(([name]) => entries.filter((e) => places[e.place].zone === name));
  let onlyDNA = false;
  let query = '';
  let current: string | null = null;
  const matches = (item: Entry) => !onlyDNA || item.kind === 'dna';
  const select = (id: string | null) => { query = ''; navigate(id); };
  const dots = new Map<string, SVGGElement>();
  const mapTitle = h('h3', { class: 'atlas-map-title' });
  const description = h('p', { class: 'small atlas-map-note' });
  const paths = Object.entries(atlas.outlines).map(([code, d]) => ({
    code, el: s('path', { d, class: 'map-land', 'vector-effect': 'non-scaling-stroke' }),
  }));
  const land = s('g', { id: 'atlas-land' }, ...paths.map((p) => p.el));
  const layer = s('g', null, land, s('use', { href: '#atlas-land', x: 1000 }), s('use', { href: '#atlas-land', x: -1000 }));
  const pins = s('g', null);
  const svg = s('svg', { viewBox: '0 0 1000 500', class: 'map atlas-map', 'aria-label': 'Explore locations', role: 'group' }, layer, pins);
  const back = (name: string, id: string | null) => h('button', { class: 'nb-back', onclick: () => select(id) }, '← ' + name);

  function highlight(id: string | null): void {
    for (const [code, dot] of dots) dot.classList.toggle('atlas-hot', id === code);
  }

  function draw(zone: string | undefined, place?: string, selected?: Entry): void {
    const overview = !zone;
    const visible = allPlaces.filter((id) => (!zone || places[id].zone === zone) && perPlace.get(id)!.some(matches));
    const center = place ? places[place] : null;
    paths.forEach(({ code, el }) => {
      el.style.fill = code === place ? dye(places[code].zone) : '';
      el.style.strokeWidth = zone ? '0.8' : '0';
    });
    const area = areas.find(([name]) => name === zone);
    const anchor = selected?.historical ?? center;
    const [cx, cy] = anchor ? project(anchor.lon, anchor.lat) : area ? project(area[1], area[2]) : [500, 250];
    const zooms: Record<string, number> = { Africa: 2.1, Europe: 3.1, 'North America': 1.9, 'South America': 2, Oceania: 1.85,
      'West Asia & North Africa': 2.7, 'East & Southeast Asia': 1.95, 'South & Central Asia': 2.9 };
    const zoom = center ? 6 : zone ? Math.min(zooms[zone], ...visible.map((id) => {
      const [x, y] = project(places[id].lon, places[id].lat);
      return Math.min(460 / Math.abs((x - cx + 1500) % 1000 - 500), 215 / Math.abs(y - cy));
    })) : 1;
    const offset = (pt: Point): [number, number] => {
      const [x, y] = project(pt.lon, pt.lat);
      const diff = (x - cx + 1500) % 1000 - 500;
      return [500 + diff * zoom, 250 + (y - cy) * zoom];
    };
    layer.setAttribute('transform', `translate(${500 - cx * zoom} ${250 - cy * zoom}) scale(${zoom})`);
    pins.replaceChildren();
    dots.clear();
    const note = overview ? 'Choose a region to zoom in. Numbers count directory entries.'
      : center ? 'The marker shows geographic context. Community boundaries can cross borders.'
      : 'Choose a place on the map or in the list. Nearby dots are spread apart.';
    description.textContent = note;
    mapTitle.textContent = center?.name ?? zone ?? 'Explore the world';
    const mark = (id: string, name: string, x: number, y: number, color: string, count?: number) => {
      const r = count ? 34 : center ? 16 : 10;
      const dot = s('g', { transform: `translate(${x} ${y})`, class: 'atlas-dot', role: 'button', tabindex: '0',
        'aria-label': name, onclick: () => select(id) },
        s('circle', { r, fill: color, stroke: '#2B1744', 'stroke-width': count ? 3 : 2 }));
      if (count) dot.append(s('text', { 'text-anchor': 'middle', y: 8 }, num(count)));
      dot.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(id); } });
      const show = () => { description.textContent = name; highlight(id); };
      const hide = () => { description.textContent = note; highlight(null); };
      dot.addEventListener('pointerenter', show);
      dot.addEventListener('focus', show);
      dot.addEventListener('pointerleave', hide);
      dot.addEventListener('blur', hide);
      pins.append(dot);
      dots.set(id, dot);
    };
    if (center && place) {
      const pt = selected?.historical ?? center;
      const [x, y] = offset(pt);
      mark(placeId(place), center.name, x, y, '#FFFDF8');
    } else if (overview) {
      for (const id of visible) {
        const [x, y] = offset(places[id]);
        pins.append(s('circle', { cx: x, cy: y, r: 4, fill: dye(places[id].zone), stroke: '#FFFDF8' }));
      }
      areas.forEach(([name, lon, lat, color], i) => {
        const n = perArea[i].filter(matches).length;
        if (n) mark(areaId(name), name, ...project(lon, lat), color, n);
      });
    } else {
      const positions = declump(visible.map((code) => offset(places[code])), 26);
      positions.forEach(([x, y], i) => {
        if (x < 8 || x > 992 || y < 8 || y > 492) return;
        const id = visible[i];
        mark(placeId(id), places[id].name, x, y, dye(places[id].zone));
      });
    }
    stage.replaceChildren(mapTitle, svg, description);
  }

  function row(e: Entry): HTMLElement {
    const ancient = e.samples.some(({ panel, i }) => panel.pops[i].region === 'Ancient DNA');
    const label = ancient ? ' · Ancient DNA' : e.historical?.year ? ' · ' + year(e.historical.year) : '';
    return h('button', { class: 'atlas-entry', 'data-entry': e.id, onclick: () => navigate(e.id),
      onpointerenter: () => highlight(dots.has(placeId(e.place)) ? placeId(e.place) : areaId(places[e.place].zone)),
      onpointerleave: () => highlight(null) },
      h('span', null, h('strong', null, e.name), h('span', { class: 'small quiet' }, places[e.place].name + label)),
      h('span', { class: 'atlas-tag atlas-' + e.kind }, tags[e.kind], e.samples.length > 1 ? ' × ' + e.samples.length : ''));
  }

  function list(items: Entry[]): HTMLElement {
    const out = h('div', { class: 'atlas-list' });
    let loaded = 0;
    const more = h('button', { class: 'nb-back', onclick: () => append() }, 'Show more');
    function append(): void {
      more.remove();
      const page = items.slice(loaded, loaded + 40);
      out.append(...page.map(row));
      loaded += page.length;
      if (loaded < items.length) out.append(more);
    }
    append();
    return out;
  }

  function branch(id: string, name: string, items: Entry[], color: string): HTMLElement {
    const count = items.filter(matches).length;
    const dna = items.filter((e) => e.kind === 'dna').length;
    return h('button', { class: 'atlas-branch', 'data-branch': id, hidden: !count, onclick: () => select(id),
      onpointerenter: () => highlight(id), onpointerleave: () => highlight(null) },
      h('span', { class: 'atlas-swatch', style: { background: color } }),
      h('span', null, name, !onlyDNA && dna ? h('span', { class: 'small quiet' }, ' · ' + dna + ' DNA') : null),
      h('span', null, num(count)), icon('arrow', 16));
  }

  function context(e: Entry): HTMLElement {
    const p = places[e.place], record = e.historical;
    const local = perPlace.get(e.place)!;
    const dna = local.filter((x) => x.kind === 'dna');
    const same = entries.filter((x) => x.kind !== 'history' && x.place !== e.place && x.name === e.name);
    const syrian = e.id === 'epr65202000';
    return h('div', null, back(p.name, placeId(e.place)),
      h('h3', { class: 'nb-title' }, e.name),
      h('p', { class: 'small quiet' }, p.name, ' · ', record ? 'Historical record' : e.research ? 'Study record' : 'Community record · 2023'),
      e.research ? null : h('p', { class: 'atlas-notice' }, syrian
        ? 'The directory records Sunni Arabs in Syria. Our DNA studies report a broader Syrian sample, with no separate estimate for Syrian Sunnis.'
        : 'This record has no linked DNA comparison. A shared name or location alone cannot establish a genetic match.'),
      dna.length ? h('section', null, h('h4', null, 'Explore DNA samples in this area'), list(dna)) : null,
      e.research ? studyNote(e) : record ? h('div', { class: 'small' },
        h('p', null, 'D-PLACE documents this society in ', record.region, record.year ? ' around ' + year(record.year) : '', '. The name and location reflect the historical source.'),
        link('D-PLACE · ' + record.ref, 'https://github.com/D-PLACE/dplace-cldf/blob/d82fbb6e955d3b33317b80ddc49455fe8a8b1b68/cldf/societies.csv#L' + record.line),
        record.lang ? link('Language record', 'https://glottolog.org/resource/languoid/id/' + record.lang, 'atlas-lang') : null)
        : h('p', { class: 'small' }, 'ETH Zürich’s ', link('Ethnic Power Relations directory', 'https://icr.ethz.ch/data/epr/core/beta.html'),
          ' records groups by country for research on political representation. Some labels cover several communities.'),
      historyNote(p.zone),
      same.length ? h('section', null, h('h4', null, 'Same label elsewhere'), list(same)) : null,
      h('button', { class: 'nb-back', onclick: () => select(null) }, 'Search the whole atlas'));
  }

  function open(id: string | null): void {
    if (id !== current) query = '';
    current = id;
    const selected = id ? byId.get(id) : undefined;
    const place = selected?.place ?? allPlaces.find((code) => placeId(code) === id);
    const zone = place ? places[place].zone : areas.find(([name]) => areaId(name) === id)?.[0];
    if (selected && selected.kind !== 'dna') onlyDNA = false;
    draw(zone, place, selected);
    side.scrollTop = 0;
    if (selected) { side.replaceChildren(context(selected)); return; }
    const results = h('div', { class: 'nb-results' });
    const count = h('p', { class: 'small quiet atlas-count', role: 'status' });
    const status = h('button', { class: 'atlas-toggle', type: 'button', onclick: () => {
      onlyDNA = !onlyDNA; draw(zone, place); render();
    } }, 'DNA only');
    const input = h('input', { type: 'search', class: 'nb-input', autocomplete: 'off', dir: 'auto', spellcheck: 'false',
      'aria-label': 'Search all communities', placeholder: 'Community or place…' });
    input.value = query;
    function render(): void {
      status.setAttribute('aria-pressed', String(onlyDNA));
      const pool = entries.filter(matches);
      const subtitle = onlyDNA ? 'profiles with comparisons' : 'directory entries';
      if (query.trim()) {
        const found = searchAtlas(pool, query);
        count.textContent = plural(found.length, 'match', 'matches') + ' worldwide';
        if (onlyDNA && !found.length) {
          const local = areaSamples(entries, searchAtlas(entries, query));
          if (local.length) {
            results.replaceChildren(h('p', { class: 'atlas-notice' },
              'No matching DNA profile. These samples have different labels in the same area.'), list(local));
            return;
          }
        }
        results.replaceChildren(found.length ? list(found) :
          h('p', { class: 'atlas-notice' }, onlyDNA ? 'No matching DNA profile. Turn off “DNA only” to include community and historical records.' : 'No matching record yet. Try a shorter name, another spelling or a place.'));
      } else if (place) {
        const items = perPlace.get(place)!.filter(matches);
        count.textContent = num(items.length) + ' ' + subtitle + ' · ' + places[place].name;
        results.replaceChildren(...(['dna', 'study', 'group', 'history'] as const).flatMap((kind) => {
          const block = items.filter((e) => e.kind === kind);
          if (!block.length) return [];
          return [h('h4', null, ({ dna: 'Genetic comparisons', study: 'Studies without rankings', group: 'Community records', history: 'Historical records' })[kind]), list(block)];
        }));
        if (!items.length) results.append(h('p', { class: 'atlas-notice' }, 'No DNA profiles here. Turn off “DNA only” to explore other records.'));
      } else if (zone) {
        count.textContent = num(pool.filter((e) => places[e.place].zone === zone).length) + ' ' + subtitle;
        results.replaceChildren(historyNote(zone), ...allPlaces.filter((k) => places[k].zone === zone)
          .map((k) => branch(placeId(k), places[k].name, perPlace.get(k)!, dye(zone))));
      } else {
        count.textContent = num(pool.length) + ' ' + subtitle + ' worldwide';
        results.replaceChildren(...areas.map(([name, , , color], i) => branch(areaId(name), name, perArea[i], color)),
          h('p', { class: 'small quiet nb-foot' }, 'Entries can overlap. Historical names and places reflect the sources. Only DNA profiles have genetic rankings.'));
      }
    }
    input.addEventListener('input', () => { query = input.value; render(); });
    side.replaceChildren(h('div', { class: 'atlas-browse' },
      place ? back(zone!, areaId(zone!)) : zone ? back('World', null) : null,
      h('h3', { class: 'nb-home-title' }, place ? places[place].name : zone ?? 'Find a community'),
      h('div', { class: 'nb-search' }, icon('search', 21), input),
      h('div', { class: 'atlas-tools' }, count, status), results));
    render();
  }
  return { open, reset: () => { query = ''; } };
}
