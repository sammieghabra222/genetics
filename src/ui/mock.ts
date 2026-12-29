// Stand-ins for the data store and 3D engine, used only by dev-ui.html.
import type { Base, Chromosome, Engine, Gene, Level, Pin, SearchHit, Store, Story, TraitDetail, TraitIndexEntry, Variant, View } from '../types';
import { dyeHex } from './color';

const LEN = [248956422, 242193529, 198295559, 190214555, 181538259, 170805979, 159345973, 145138636, 138394717, 133797422, 135086622, 133275309, 114364328, 107043718, 101991189, 90338345, 83257441, 80373285, 58617616, 64444167, 46709983, 50818468, 156040895, 57227415];
const chromosomes: Chromosome[] = LEN.map((length, i) => ({ id: i < 22 ? String(i + 1) : 'XY'[i - 22], length, centromere: [length * 0.38, length * 0.41] as [number, number], bands: [], geneCount: 2000 - i * 70 }));
const G = (symbol: string, name: string, chrom: string, start: number, end: number, strand: '+' | '-' = '+'): Gene => ({ symbol, name, chrom, start, end, strand, coding: true, aliases: symbol === 'OCA2' ? ['P', 'BEY2', 'EYCL3'] : [], score: 1 });
const genes = [
  G('OCA2', 'OCA2 melanosomal transmembrane protein', '15', 27719008, 28099312, '-'), G('HERC2', 'HECT and RLD domain containing E3 ubiquitin protein ligase 2', '15', 28111040, 28322172, '-'),
  G('HBB', 'hemoglobin subunit beta', '11', 5225464, 5227071, '-'), G('MCM6', 'minichromosome maintenance complex component 6', '2', 135839626, 135876426, '-'), G('LCT', 'lactase', '2', 135787850, 135837195, '-'),
  G('MC1R', 'melanocortin 1 receptor', '16', 89917879, 89920977), G('BRCA1', 'BRCA1 DNA repair associated', '17', 43044295, 43125364, '-'), G('ABCC11', 'ATP binding cassette subfamily C member 11', '16', 48167000, 48236000, '-'),
  G('ALDH2', 'aldehyde dehydrogenase 2 family member', '12', 111766933, 111817532), G('TAS2R38', 'taste 2 receptor member 38', '7', 141972631, 141973773, '-'),
];
const S = (id: string, title: string, rsid: string, chrom: string, pos: number, ref: Base, alt: Base, gene: string, affects: string, hook: string, o: [string, string][], odds = false): Story => ({
  id, title, rsid, chrom, pos, ref, alt, gene, affects, hook, explain: `This letter sits inside ${gene}. It works like a dimmer for ${affects}. Placeholder text from the mock.`,
  outcomes: o.map(([label, detail], i) => ({ label, detail, ...(odds ? { odds: [{ label: 'Brown', pct: [85, 56, 1][i] }, { label: 'Green or hazel', pct: [14, 37, 27][i] }, { label: 'Blue', pct: [1, 7, 72][i] }] } : {}) })) as Story['outcomes'],
  caveat: 'Many other letters chip in, so this is a likelihood and not a promise.', sources: [{ label: 'SNPedia', url: 'https://www.snpedia.com/' }],
});
const stories: Story[] = [
  S('eyes', 'The blue eye switch', 'rs12913832', '15', 28120472, 'A', 'G', 'HERC2', 'OCA2', 'One letter decides most of whether your eyes are blue', [['Probably brown', 'Plenty of pigment gets made.'], ['Often brown, sometimes green', 'One dimmed copy.'], ['Probably blue', 'Very little pigment, so light scatters blue.']], true),
  S('milk', 'Milk after childhood', 'rs4988235', '2', 135851076, 'G', 'A', 'MCM6', 'LCT', 'Why some adults can drink milk and others regret it', [['Lactase fades', 'Milk may cause trouble.'], ['Keeps digesting milk', 'One copy is enough.'], ['Keeps digesting milk', 'Both on.']]),
  S('sickle', 'The sickle cell letter', 'rs334', '11', 5227002, 'T', 'A', 'HBB', 'HBB', 'One letter that bends a blood cell, and shields against malaria', [['Round, bendy cells', 'Typical.'], ['Carrier', 'Usually healthy.'], ['Sickle cell disease', 'A serious condition.']]),
  S('hair', 'Red hair', 'rs1805007', '16', 89919709, 'C', 'T', 'MC1R', 'MC1R', 'How two quiet copies make red hair', [['Not red from this', ''], ['Carrier', ''], ['Very likely red', '']]),
  S('earwax', 'Wet or dry earwax', 'rs17822931', '16', 48224287, 'C', 'T', 'ABCC11', 'ABCC11', 'Yes, there is a letter for earwax', [['Wet and sticky', ''], ['Wet and sticky', ''], ['Dry and flaky', '']]),
  S('flush', 'The flush', 'rs671', '12', 111803962, 'G', 'A', 'ALDH2', 'ALDH2', 'Why one drink turns some faces pink', [['No flush', ''], ['Flushes', ''], ['Strong flush', '']]),
  S('bitter', 'Bitter greens', 'rs713598', '7', 141973545, 'C', 'G', 'TAS2R38', 'TAS2R38', 'Do sprouts taste horribly bitter to you?', [['Barely bitter', 'cannot'], ['Bitter', ''], ['Very bitter', 'Tastes it strongly.']]),
];
const traits: TraitIndexEntry[] = [
  { id: 'height', name: 'Body height', aka: ['tall'], kind: 'trait', links: 12111, genes: 5200 }, { id: 'coffee', name: 'Coffee consumption', aka: ['coffee'], kind: 'trait', links: 164, genes: 90 },
  { id: 'eyecolor', name: 'Eye color', aka: ['eye color', 'eye color'], kind: 'trait', links: 210, genes: 61 }, { id: 'sickle-cell', name: 'Sickle cell disease', aka: [], kind: 'disease', links: 14, genes: 2 },
  { id: 't2d', name: 'Type 2 diabetes', aka: [], kind: 'disease', links: 4310, genes: 1800 },
];
const detail = (id: string): TraitDetail => {
  let seed = id.length * 97;
  const r = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const variants: Variant[] = Array.from({ length: id === 'sickle-cell' ? 3 : 70 }, (_, i) => {
    const c = chromosomes[Math.floor(r() * r() * 24)], g = genes[i % genes.length];
    return i < 8 ? { id: `rs${1000 + i}`, chrom: g.chrom, pos: g.start + 200, ref: 'A', alt: 'G', gene: g.symbol, source: 'GWAS Catalog', strength: 1 - i * 0.1, evidence: 'p = 3e-120 in a study of 195,000 people', url: 'https://www.ebi.ac.uk/gwas/' }
      : { id: `rs${1000 + i}`, chrom: c.id, pos: Math.floor(r() * c.length), ref: 'C', alt: 'T', gene: '', source: 'GWAS Catalog', strength: 0.3 * (1 - i / 80), evidence: 'p = 2e-9 in a study of 40,000 people', url: 'https://www.ebi.ac.uk/gwas/' };
  });
  return { description: 'How tall a person stands, usually measured in adults. A mock description.', variants };
};

export const mockStore: Store = {
  chromosomes, genes, traits, stories,
  genesOn: (c) => genes.filter((g) => g.chrom === c).sort((a, b) => a.start - b.start),
  model: async (_c, sym) => { const g = genes.find((x) => x.symbol === sym); return g ? { cds: [g.start + 50, g.end - 50], exons: [[g.start, g.start + 400], [g.end - 500, g.end]] } : null; },
  sequence: async (_c, a, b) => 'ACGT'.repeat(Math.ceil((b - a + 1) / 4)).slice(0, b - a + 1),
  gene: (sym) => genes.find((g) => g.symbol === sym),
  geneInfo: async (sym) => ({ summary: `${sym} carries instructions for a protein that helps give skin, hair and eyes their color.`, summarySource: 'MedlinePlus Genetics', traits: traits.map((t) => t.id) }),
  trait: async (id) => detail(id),
  search(q, limit = 20) {
    const k = q.toLowerCase(), hits: SearchHit[] = [];
    for (const x of stories) if (x.title.toLowerCase().includes(k) || x.hook.toLowerCase().includes(k)) hits.push({ kind: 'story', id: x.id, title: x.title, sub: x.hook, score: 1 });
    for (const t of traits) if ((t.name + t.aka.join()).toLowerCase().includes(k)) hits.push({ kind: t.kind, id: t.id, title: t.name, sub: `${t.links} variant links`, score: 0.9 });
    for (const g of genes) if (g.symbol.toLowerCase().startsWith(k) || g.name.toLowerCase().includes(k)) hits.push({ kind: 'gene', id: g.symbol, title: g.symbol, sub: `${g.name}, chromosome ${g.chrom}`, score: 0.8 });
    for (const c of chromosomes) if (`chromosome ${c.id}`.startsWith(k) || c.id === q) hits.push({ kind: 'chromosome', id: c.id, title: `Chromosome ${c.id}`, sub: `${c.geneCount} genes`, score: 0.7 });
    return hits.slice(0, limit);
  },
};

const GROUND: Record<Level, string> = { all: '#C9D3F7', chromosome: '#FFC9B8', thread: '#F7E08A', gene: '#A9E0CC', letters: '#2B1744' };
export function mockEngine(el: HTMLElement): Engine {
  const cv = document.createElement('canvas');
  cv.style.cssText = 'width:100%;height:100%;transition:background .5s';
  el.append(cv);
  const g = cv.getContext('2d')!;
  const subs = new Map<string, Set<(x: never) => void>>();
  const emit = (ev: string, x: unknown): void => subs.get(ev)?.forEach((f) => f(x as never));
  let v: View = { level: 'all', chrom: null, center: 0, span: 3.1e9, unravel: 0 }, ins = { left: 0, right: 0, top: 0, bottom: 0 }, pins: Pin[] = [], raf = 0, done: (() => void) | null = null;
  const len = (c: string): number => chromosomes.find((x) => x.id === c)!.length;
  const level = (c: string | null, s: number): Level => (!c ? 'all' : s > len(c) * 0.5 ? 'chromosome' : s > 4e5 ? 'thread' : s > 400 ? 'gene' : 'letters');
  function paint(): void {
    const W = (cv.width = el.clientWidth), H = (cv.height = el.clientHeight);
    cv.style.background = GROUND[v.level];
    const w = W - ins.left - ins.right, hh = H - ins.top - ins.bottom;
    g.lineCap = 'round';
    if (v.level === 'all') chromosomes.forEach((c, i) => {
      const cols = w < 600 ? 8 : 12, x = ins.left + ((i % cols) + 0.5) * (w / cols), y = ins.top + Math.floor(i / cols) * (hh / (24 / cols)) + 10;
      g.strokeStyle = dyeHex(c.id); g.lineWidth = Math.min(34, w / cols / 2); g.beginPath(); g.moveTo(x, y + 16); g.lineTo(x, y + 16 + (c.length / 2.5e8) * (hh / (24 / cols) - 50)); g.stroke();
    });
    else {
      const y = ins.top + hh / 2;
      g.strokeStyle = dyeHex(v.chrom!); g.lineWidth = v.level === 'chromosome' ? 120 : 40; g.beginPath(); g.moveTo(ins.left + 80, y); g.lineTo(W - ins.right - 80, y); g.stroke();
      g.fillStyle = '#E8325A'; pins.forEach((p) => { const x = ins.left + w / 2 + ((p.pos - v.center) / v.span) * w; g.beginPath(); g.arc(x, y - 90, 8, 0, 7); g.fill(); });
    }
  }
  const set = (n: Partial<View>): void => { v = { ...v, ...n }; v.level = level(v.chrom, v.span); paint(); emit('view', v); };
  new ResizeObserver(paint).observe(el);
  const engine: Engine = {
    view: () => v,
    flyTo(t) {
      console.debug('flyTo', JSON.stringify(t));
      cancelAnimationFrame(raf); done?.();
      return new Promise((res) => {
        done = res;
        if (t === 'all') { set({ chrom: null, span: 3.1e9 }); res(); return; }
        const s0 = v.chrom === t.chrom ? v.span : len(t.chrom), s1 = Math.min(t.span ?? len(t.chrom), len(t.chrom)), c0 = v.chrom === t.chrom ? v.center : len(t.chrom) / 2, c1 = t.center ?? len(t.chrom) / 2, t0 = performance.now();
        const step = (now: number): void => { const u = Math.max(0, Math.min(1, (now - t0) / 1800)); set({ chrom: t.chrom, span: Math.exp(Math.log(s0) + (Math.log(s1) - Math.log(s0)) * u), center: c0 + (c1 - c0) * Math.min(1, u * 1.6) }); if (u < 1) raf = requestAnimationFrame(step); else res(); };
        raf = requestAnimationFrame(step);
      });
    },
    zoomStep(d) { console.debug('zoomStep', d); const o = d > 0 ? v.span / 8 : v.span * 8; if (v.chrom && o > len(v.chrom) * 2) set({ chrom: null, span: 3.1e9 }); else set({ span: Math.max(30, v.chrom ? Math.min(o, len(v.chrom)) : o) }); },
    panBy: (f) => set({ center: v.center + f * v.span }),
    setPins(p) { pins = p; paint(); },
    setEdit: (e) => console.debug('setEdit', JSON.stringify(e)),
    setInsets(p) { ins = p; paint(); },
    on(ev: string, cb: (x: never) => void) { if (!subs.has(ev)) subs.set(ev, new Set()); subs.get(ev)!.add(cb); return () => subs.get(ev)!.delete(cb); },
    destroy() { cv.remove(); },
  } as Engine;
  cv.addEventListener('click', (e) => { if (v.level === 'all') { void engine.flyTo({ chrom: '15' }); emit('pickChrom', '15'); } else if (v.level === 'letters') emit('pickBase', { pos: Math.round(v.center + (e.clientX / innerWidth - 0.5) * 20), base: 'C' }); });
  cv.addEventListener('wheel', (e) => { if (v.chrom) set({ span: Math.max(30, Math.min(len(v.chrom), v.span * Math.exp(e.deltaY / 300))) }); });
  return engine;
}
