import type { ChromId, Engine, Gene, Level, SearchHit, Store, View } from '../types';
import { createAbout } from './about';
import { createBaseCard } from './basecard';
import { chromName, letterSpan, SPAN, type Ctx, type PanelView, type Route } from './ctx';
import { big, h, isPhone, num, onPhoneChange } from './dom';
import { createHints } from './hints';
import { createPeoples } from './peoples';
import { geneMid, geneSpan, genePanel } from './panels/gene';
import { storyPanel } from './panels/story';
import { traitPanel } from './panels/trait';
import { createRuler, LEVELS } from './ruler';
import { createSearch } from './search';
import { createSheet } from './sheet';

export function parseHash(hash: string): Route {
  const nb = /^#\/neighbours(?:\/([a-z0-9]+))?(?:\/([a-z0-9]+))?\/?$/.exec(hash);
  if (nb) return { k: 'peoples', a: nb[1], b: nb[2] };
  const m = /^#\/(gene|trait|story|at)\/(.+)$/.exec(hash);
  if (!m) return { k: 'home' };
  let id = m[2];
  try { id = decodeURIComponent(id); } catch { /* use it as typed */ }
  if (m[1] !== 'at') return { k: m[1] as 'gene' | 'trait' | 'story', id };
  const p = /^(?:chr)?([0-9]{1,2}|X|Y):([\d,]+)(?::(\d+))?$/i.exec(id);
  return p ? { k: 'at', chrom: p[1].toUpperCase(), pos: +p[2].replace(/,/g, ''), span: p[3] ? +p[3] : undefined } : { k: 'home' };
}
const toHash = (r: Route): string =>
  r.k === 'home' ? '#/'
    : r.k === 'peoples' ? `#/neighbours${r.a ? `/${r.a}` : ''}${r.a && r.b ? `/${r.b}` : ''}`
      : r.k === 'at' ? `#/at/${r.chrom}:${r.pos}${r.span && r.span > SPAN.letters + 6 ? `:${r.span}` : ''}`
        : `#/${r.k}/${encodeURIComponent(r.id).replace(/%3A/g, ':')}`;

export function createUI(root: HTMLElement, store: Store, engine: Engine): void {
  let view: View = engine.view();
  let route: Route = { k: 'home' };
  let panel: PanelView | null = null;
  let flight = 0, flying = false;
  let returnFocus: HTMLElement | null = null;
  let lastChrom: ChromId = view.chrom ?? '15', lastPos = 0;

  const chromOf = (id: ChromId) => store.chromosomes.find((c) => c.id === id);
  /** The most telling gene over a position: coding first, then the shortest. */
  function geneAt(chrom: ChromId, pos: number): Gene | null {
    let best: Gene | null = null;
    for (const g of store.genesOn(chrom)) {
      if (g.start > pos) break;
      if (g.end < pos) continue;
      if (!best || (g.coding && !best.coding) || (g.coding === best.coding && g.end - g.start < best.end - best.start)) best = g;
    }
    return best;
  }

  // ---------- pieces ----------
  const live = h('div', { class: 'sr', role: 'status', 'aria-live': 'polite' });
  const say = (t: string): void => { live.textContent = t; };

  const ctx: Ctx = {
    store, engine, say,
    go: (r) => navigate(r, true),
    choose,
    refreshPins: () => setPins(true),
    async fly(t, label) {
      const id = ++flight;
      setFlying(true);
      hideCard();
      say(`Flying to ${label}`);
      try { await engine.flyTo(t); } catch { /* interrupted */ }
      if (id !== flight) return false;
      setFlying(false);
      view = engine.view();
      onView(view);
      const there = t === 'all' ? view.level === 'all' : view.chrom === t.chrom && (!t.center || (Math.abs(view.center - t.center) <= Math.max(view.span, t.span ?? 0) && view.span <= (t.span ?? view.span) * 4 + 40));
      if (there) say(`Arrived at ${label}. ${big(view.span)} letters across.`);
      return there;
    },
  };

  const search = createSearch(ctx);
  const about = createAbout();
  const sheet = createSheet(() => closePanel(), () => insets());
  const ruler = createRuler(jump, (d) => { flight++; setFlying(false); engine.zoomStep(d); });
  const hints = createHints();
  const offline = h('p', { class: 'hint offline', role: 'status', hidden: true }, 'The letters here could not load. The stories still work.');
  window.addEventListener('unravel:offline', () => { offline.hidden = false; window.setTimeout(() => { offline.hidden = true; }, 6000); });
  const card = createBaseCard(ctx, geneAt);
  const hideCard = (): void => card.hide();

  const peoples = createPeoples(
    ctx,
    (pa, pb) => {
      const r: Route = { k: 'peoples', a: pa ?? undefined, b: pb ?? undefined };
      if (toHash(r) !== location.hash) history.pushState(null, '', toHash(r));
      route = r;
    },
    () => navigate(lastPlaceRoute(), true),
  );
  /** Where the dive was when the map took over. */
  const lastPlaceRoute = (): Route => (view.level === 'all' || !view.chrom
    ? { k: 'home' }
    : { k: 'at', chrom: view.chrom, pos: Math.round(view.center), span: Math.round(view.span) });

  const wordmark = h('a', { class: 'wordmark', href: '#/', onclick: (e: Event) => { e.preventDefault(); navigate({ k: 'home' }, true); } }, 'Unravel');
  const tagline = h('p', { class: 'tagline' }, 'Your DNA is thread. Pick a strand and pull.');
  const aboutBtn = h('button', { type: 'button', class: 'about-btn', onclick: () => about.open() }, 'About');
  // There is no room for the long word beside the wordmark on a phone.
  const mapBtn = h('button', { type: 'button', class: 'map-btn', 'aria-label': 'Closest neighbours map', onclick: () => navigate({ k: 'peoples' }, true) });
  const nameMapBtn = (): void => { mapBtn.textContent = isPhone() ? 'Map' : 'Neighbours'; };
  nameMapBtn();
  onPhoneChange(nameMapBtn);
  const crumbs = h('ol'), readout = h('p', { class: 'readout' });
  const place = h('nav', { class: 'place', 'aria-label': 'Where you are' }, crumbs, readout);
  const tags = h('div', { class: 'tags', role: 'group', 'aria-label': 'Stories to play' }, ...store.stories.map((st, i) =>
    h('button', { type: 'button', class: `tag tag-${i % 7}`, onclick: () => navigate({ k: 'story', id: st.id }, true) }, h('span', { class: 'tag-paper' }, h('span', { class: 'tag-hook' }, st.hook)))));

  root.classList.add('ui');
  root.append(h('header', { class: 'top' }, h('h1', null, wordmark), tagline, search.el, mapBtn, aboutBtn), sheet.el, place, tags, ruler.el, hints.el, offline, card.el, live, about.el, peoples.el);

  // ---------- layout ----------
  let insetKey = '';
  function insets(): void {
    const phone = isPhone(), home = root.classList.contains('is-home');
    const v = phone
      ? { left: 0, right: 0, top: home ? 178 : 136, 
        // six rows of skeins need some height, so at the top level they run on behind the sheet
        bottom: home ? 158 : Math.min(sheet.height() + 84, view.level === 'all' ? Math.max(84, innerHeight - 496) : Infinity) }
      : { left: panel ? 460 : 0, right: home ? 0 : panel && innerWidth <= 1180 ? 92 : 190, top: home ? 138 : 100, bottom: home ? 150 : 84 };
    const key = JSON.stringify(v);
    if (key !== insetKey) { insetKey = key; engine.setInsets(v); }
  }
  function layout(): void {
    const onMap = peoples.isOpen();
    const home = view.level === 'all' && !panel && !onMap && !(flying && route.k !== 'home');
    root.classList.toggle('is-map', onMap);
    for (const el of [search.el, place, ruler.el, hints.el, card.el, mapBtn, aboutBtn]) el.inert = onMap;
    root.classList.toggle('is-home', home);
    root.classList.toggle('has-panel', !!panel);
    root.dataset.level = view.level;
    for (const el of [tags]) el.inert = !home;
    ruler.el.inert = place.inert = home && isPhone();
    hints.block(flying || about.el.open || (!!panel && isPhone()) || (!!panel && route.k === 'story'));
    insets();
  }
  function setFlying(on: boolean): void { flying = on; root.classList.toggle('is-flying', on); layout(); }

  // ---------- pins ----------
  let pinned = '';
  function setPins(force = false): void {
    const c = view.chrom ?? '';
    const key = `${c}|${panel ? toHash(route) : ''}`;
    if (!force && key === pinned) return;
    pinned = key;
    engine.setPins(c && panel?.pins ? panel.pins(c) : []);
  }

  // ---------- view changes ----------
  let lastPlace = 0, placeKey = '';
  function paintPlace(): void {
    const v = view, items: { text: string; go?: () => void }[] = [];
    items.push({ text: 'All chromosomes', go: v.level === 'all' ? undefined : () => navigate({ k: 'home' }, true) });
    let gene: Gene | null = null;
    if (v.chrom && v.level !== 'all') {
      const chrom = v.chrom;
      gene = v.level === 'gene' || v.level === 'letters' ? geneAt(chrom, v.center) : null;
      if (gene && gene.end - gene.start < v.span * 0.12) gene = null;
      items.push({ text: chromName(chrom), go: v.level === 'chromosome' ? undefined : () => void ctx.fly({ chrom }, chromName(chrom)) });
      if (gene) { const g = gene; items.push({ text: `in ${g.symbol}`, go: v.level === 'letters' ? () => navigate({ k: 'gene', id: g.symbol }, true) : undefined }); }
    }
    const c = v.chrom ? chromOf(v.chrom) : undefined;
    const line = v.level === 'all' ? '3.1 billion letters in 24 skeins'
      : v.level === 'chromosome' && c ? `${big(c.length)} letters, ${num(c.geneCount)} genes`
      : `${innerWidth <= 1180 ? `${big(v.span)} letters across` : `${big(v.span)} letters across, around number ${num(v.center)}`}${!gene && v.level === 'letters' ? ', between genes' : ''}`;
    if (readout.textContent !== line) readout.textContent = line;
    const key = items.map((x) => x.text + !!x.go).join('|');
    if (key === placeKey) return;
    placeKey = key;
    crumbs.replaceChildren(...items.map((x, i) => h('li', null, x.go ? h('button', { type: 'button', onclick: x.go }, x.text) : h('span', { 'aria-current': i === items.length - 1 ? 'location' : null }, x.text))));
  }
  let hashTimer = 0, placeTimer = 0;
  function onView(v: View): void {
    const was = view;
    view = v;
    if (v.chrom) { lastChrom = v.chrom; lastPos = v.center; }
    ruler.update(v);
    if (was.level !== v.level || was.chrom !== v.chrom || root.dataset.level !== v.level) { layout(); setPins(); hints.view(v); if (v.level !== 'letters') hideCard(); }
    panel?.onView?.(v);
    const now = performance.now();
    clearTimeout(placeTimer);
    if (now - lastPlace > 90) { lastPlace = now; paintPlace(); } else placeTimer = window.setTimeout(paintPlace, 100);
    clearTimeout(hashTimer);
    hashTimer = window.setTimeout(syncHash, 450);
  }
  /** With no panel open the address follows the view, without filling the history. */
  function syncHash(): void {
    if (panel || flying || peoples.isOpen()) return;
    const r: Route = view.level === 'all' || !view.chrom ? { k: 'home' } : { k: 'at', chrom: view.chrom, pos: Math.round(view.center), span: Math.round(view.span) };
    if (toHash(r) === location.hash || (r.k === 'home' && route.k === 'home')) return;
    if (route.k === 'home' && r.k === 'at') history.pushState(null, '', toHash(r)); else history.replaceState(null, '', toHash(r));
    route = r;
  }

  // ---------- navigation ----------
  function navigate(r: Route, push: boolean, fly = true): void {
    const active = document.activeElement as HTMLElement | null;
    if (push && toHash(r) !== location.hash) history.pushState(null, '', toHash(r));
    clearTimeout(hashTimer);
    if (r.k === 'peoples') {
      route = r;
      panel?.destroy?.();
      panel = null;
      sheet.close();
      hideCard();
      document.title = 'Closest neighbours · Unravel';
      peoples.open(r.a ?? null, r.b ?? null);
      layout();
      return;
    }
    if (peoples.isOpen()) peoples.close();
    let next: PanelView | null = null;
    const id = 'id' in r ? r.id : '';
    if (r.k === 'gene') { const g = store.gene(id); if (g) next = genePanel(ctx, g); }
    if (r.k === 'trait') { const t = store.traits.find((x) => x.id === id); if (t) next = traitPanel(ctx, t); }
    if (r.k === 'story') { const st = store.stories.find((x) => x.id === id); if (st) next = storyPanel(ctx, st); }
    if (!next && r.k !== 'home' && r.k !== 'at') { say('That link does not lead anywhere we know.'); r = { k: 'home' }; history.replaceState(null, '', '#/'); }
    route = r;
    if (next && !panel) returnFocus = active && active !== document.body && root.contains(active) ? active : null;
    panel?.destroy?.();
    panel = next;
    hideCard();
    if (next) sheet.open(next); else sheet.close();
    layout();
    setPins(true);
    paintPlace();
    document.title = next ? `${next.title} · Unravel` : 'Unravel: the human genome, one thread at a time';
    if (next) {
      next.onView?.(view);
      next.start?.(fly);
      next.body.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
    } else if (r.k === 'home') { if (fly && view.level !== 'all') void ctx.fly('all', 'all 24 chromosomes'); }
    else if (r.k === 'at' && fly) {
      const c = chromOf(r.chrom);
      if (c) void ctx.fly({ chrom: r.chrom, center: Math.min(Math.max(1, r.pos), c.length), span: r.span ?? letterSpan() }, `letter ${num(r.pos)} of chromosome ${r.chrom}`);
    }
  }
  function closePanel(): void {
    if (!panel) return;
    const back = returnFocus;
    const r: Route = view.level === 'all' || !view.chrom ? { k: 'home' } : { k: 'at', chrom: view.chrom, pos: Math.round(view.center), span: Math.round(view.span) };
    navigate(r, true, false);
    if (back?.isConnected && !back.closest('[inert]')) back.focus({ preventScroll: true }); else wordmark.focus({ preventScroll: true });
  }
  function choose(hit: SearchHit): void {
    if (hit.kind === 'gene' || hit.kind === 'story') navigate({ k: hit.kind, id: hit.id }, true);
    else if (hit.kind === 'trait' || hit.kind === 'disease') navigate({ k: 'trait', id: hit.id }, true);
    else if (hit.kind === 'chromosome') goChrom(hit.id);
    else { const r = parseHash(`#/at/${hit.id}`); if (r.k === 'at') navigate(r, true); }
  }
  /** Gene and story panels belong to one place, so they step aside when you pick another skein. Traits stay. */
  function leavePlace(id: ChromId): void {
    const c = chromOf(id);
    if (panel && route.k !== 'trait' && c) navigate({ k: 'at', chrom: id, pos: Math.round(c.length / 2), span: c.length }, true, false);
  }
  function goChrom(id: ChromId): void {
    leavePlace(id);
    void ctx.fly({ chrom: id }, chromName(id));
  }
  /** Ruler stops keep the place you were looking at and only change the depth. */
  function jump(l: Level): void {
    if (l === 'all') { void ctx.fly('all', 'all 24 chromosomes'); return; }
    const chrom = view.chrom ?? lastChrom, c = chromOf(chrom)!;
    if (l === 'chromosome') { void ctx.fly({ chrom }, chromName(chrom)); return; }
    const from = LEVELS.indexOf(view.level) >= 2 || (view.level === 'chromosome' && view.span < c.length * 0.8);
    let pos = from ? view.center : lastPos && view.chrom === null ? lastPos : 0;
    const near = (p: number): Gene | undefined => {
      const coding = store.genesOn(chrom).filter((g) => g.coding);
      return p ? coding.reduce<Gene | undefined>((a, g) => (!a || Math.abs(geneMid(g) - p) < Math.abs(geneMid(a) - p) ? g : a), undefined)
        : coding.reduce<Gene | undefined>((a, g) => (!a || g.score > a.score ? g : a), undefined);
    };
    const g = (pos && geneAt(chrom, pos)) || near(pos);
    if (l === 'thread') { void ctx.fly({ chrom, center: pos || (g ? geneMid(g) : c.length / 2), span: from ? 1.2e7 : c.length }, `the thread of chromosome ${chrom}`); return; }
    if (l === 'gene' && g) { void ctx.fly({ chrom, center: geneMid(g), span: geneSpan(g) }, g.symbol); return; }
    pos ||= g ? geneMid(g) : c.length / 2;
    void ctx.fly({ chrom, center: Math.round(pos), span: letterSpan() }, 'the letters');
  }

  // ---------- events ----------
  engine.on('view', onView);
  // the engine flies by itself when something on the thread is picked (or scrolled into), so only the panel follows
  engine.on('pickChrom', (id) => { flight++; setFlying(false); leavePlace(id); say(chromName(id)); });
  engine.on('pickGene', (g) => { flight++; setFlying(false); hints.used('sleeve'); navigate({ k: 'gene', id: g.symbol }, true, false); });
  engine.on('pickPin', (id) => { panel?.onPin?.(id); });
  engine.on('pickBase', (b) => { hints.used('bead'); if (!panel?.onBase?.(b.pos) && view.chrom) card.show(view.chrom, b); });
  addEventListener('popstate', () => navigate(parseHash(location.hash), false));
  addEventListener('resize', layout);
  about.el.addEventListener('close', () => layout());
  addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (about.el.open || e.ctrlKey || e.metaKey || e.altKey || /^(input|textarea|select)$/i.test(t.tagName)) return;
    if (e.key === 'Escape' && peoples.isOpen()) { e.preventDefault(); e.stopImmediatePropagation(); navigate(lastPlaceRoute(), true); }
    else if (e.key === '/' && !peoples.isOpen()) { e.preventDefault(); search.focus(); }
    else if (e.key === 'Escape' && (!card.el.hidden || panel)) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (!card.el.hidden) hideCard(); else closePanel();
    }
  }, true);

  onView(view);
  layout();
  const first = parseHash(location.hash);
  if (first.k !== 'home') navigate(first, false);
}
