import type { SearchHit } from '../types';
import type { Ctx } from './ctx';
import { dyeHex } from './color';
import { h, icon } from './dom';

const GROUPS: Record<SearchHit['kind'], [label: string, cap: number]> = {
  story: ['Stories you can play', 2], trait: ['Traits', 4], disease: ['Diseases', 4],
  gene: ['Genes', 5], chromosome: ['Chromosomes', 2], variant: ['Single letters', 3], position: ['Places', 1],
};
const EXAMPLES = ['eye color', 'tall', 'coffee', 'milk', 'sleep', 'BRCA1', 'chromosome 15'];

export function createSearch(ctx: Ctx): { el: HTMLElement; focus(): void; close(): void } {
  const { store } = ctx;
  const input = h('input', {
    id: 'search', type: 'text', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'search-list', 'aria-autocomplete': 'list',
    'aria-label': 'Search traits, diseases, genes and chromosomes', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'search',
    placeholder: 'Eye color, coffee, BRCA1…',
  });
  const clear = h('button', { type: 'button', class: 'icon-btn search-clear', 'aria-label': 'Clear search', hidden: true }, icon('close', 20));
  const slash = h('kbd', { class: 'slash', 'aria-hidden': 'true' }, '/');
  const list = h('div', { id: 'search-list', role: 'listbox', 'aria-label': 'Search results', class: 'results-list' });
  const extra = h('div', { class: 'results-extra' });
  const pop = h('div', { class: 'results', hidden: true }, extra, list);
  const status = h('div', { class: 'sr', role: 'status' });
  const el = h('div', { class: 'search', role: 'search' }, h('div', { class: 'search-box' }, icon('search', 24), input, clear, slash), pop, status);

  let options: { el: HTMLElement; hit: SearchHit }[] = [];
  let active = -1;

  const open = (on: boolean): void => {
    pop.hidden = !on;
    input.setAttribute('aria-expanded', String(on && options.length > 0));
    el.classList.toggle('is-open', on);
    if (!on) setActive(-1);
  };
  function setActive(i: number): void {
    options[active]?.el.setAttribute('aria-selected', 'false');
    active = i;
    const o = options[i];
    if (!o) { input.removeAttribute('aria-activedescendant'); return; }
    o.el.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', o.el.id);
    o.el.scrollIntoView({ block: 'nearest' });
  }
  const chips = (): HTMLElement => h('div', { class: 'chips' }, ...EXAMPLES.filter((q) => store.search(q, 1).length).map((q) =>
    h('button', { type: 'button', class: 'chip', onclick: () => { input.value = q; input.focus(); render(); } }, q)));
  const dot = (hit: SearchHit): HTMLElement | null => {
    const chrom = hit.kind === 'gene' ? store.gene(hit.id)?.chrom : hit.kind === 'chromosome' ? hit.id : undefined;
    return chrom ? h('span', { class: 'dye-dot', style: { background: dyeHex(chrom) } }) : null;
  };

  function render(): void {
    const q = input.value.trim();
    options = []; active = -1;
    input.removeAttribute('aria-activedescendant');
    list.replaceChildren(); extra.replaceChildren();
    clear.hidden = !input.value;
    slash.hidden = !!input.value;
    if (!q) {
      extra.append(h('p', { class: 'results-note' }, 'Everyday words work. Try one of these:'), chips());
      status.textContent = '';
      open(true);
      return;
    }
    const groups = new Map<SearchHit['kind'], SearchHit[]>();
    const hits = store.search(q, 40);
    // someone who types a whole gene name wants that gene, even if a story mentions it
    const exact = hits.find((x) => x.kind === 'gene' && x.id.toLowerCase() === q.toLowerCase());
    if (exact) groups.set('gene', [exact]);
    for (const hit of hits) {
      if (hit === exact) continue;
      const g = groups.get(hit.kind) ?? [];
      if (g.length < GROUPS[hit.kind][1]) { g.push(hit); groups.set(hit.kind, g); }
    }
    let n = 0;
    for (const [kind, hits] of groups) {
      const id = `sg-${kind}`;
      list.append(h('div', { role: 'group', 'aria-labelledby': id }, h('div', { id, class: 'results-group', role: 'presentation' }, GROUPS[kind][0]),
        ...hits.map((hit) => {
          const i = n++;
          const row = h('div', {
            id: `so-${i}`, role: 'option', 'aria-selected': 'false', class: `result result-${kind}`,
            onpointermove: () => { if (active !== i) setActive(i); }, onpointerdown: (e: Event) => e.preventDefault(), onclick: () => pick(hit),
          }, dot(hit), h('span', { class: 'result-title' }, hit.title), h('span', { class: 'result-sub' }, hit.sub));
          options.push({ el: row, hit });
          return row;
        })));
    }
    if (!n) extra.append(
      h('p', { class: 'results-none' }, 'No thread by that name.'),
      h('p', { class: 'results-note' }, 'Try an everyday word for the trait, or a gene name in letters and numbers. These all lead somewhere:'), chips());
    status.textContent = n ? `${n} results` : 'No results';
    open(true);
    if (n) setActive(0);
  }
  function pick(hit: SearchHit): void {
    input.value = ''; clear.hidden = true; slash.hidden = false;
    open(false); input.blur();
    ctx.choose(hit);
  }

  // the box is narrow once you dive, so the prompt shortens with it
  new ResizeObserver(() => { input.placeholder = input.clientWidth < 190 ? 'Search' : 'Eye color, coffee, BRCA1…'; }).observe(input);
  input.addEventListener('focus', render);
  input.addEventListener('click', () => { if (pop.hidden) render(); });
  input.addEventListener('input', render);
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (pop.hidden) { render(); return; }
      if (options.length) setActive((active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
    } else if (e.key === 'Enter') {
      const o = options[Math.max(0, active)];
      if (o && !pop.hidden) { e.preventDefault(); pick(o.hit); }
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      if (input.value) { input.value = ''; render(); } else { open(false); input.blur(); }
    }
  });
  clear.addEventListener('click', () => { input.value = ''; input.focus(); render(); });
  el.addEventListener('focusout', (e) => { if (!el.contains(e.relatedTarget as Node | null)) open(false); });
  addEventListener('pointerdown', (e) => { if (!el.contains(e.target as Node)) open(false); }, true);
  pop.addEventListener('pointerdown', (e) => { if (!(e.target as Element).closest('button')) e.preventDefault(); });

  // the first search builds the index, so do that while nobody is waiting
  window.setTimeout(() => store.search('a', 1), 1200);

  return { el, focus: () => input.focus(), close: () => open(false) };
}
