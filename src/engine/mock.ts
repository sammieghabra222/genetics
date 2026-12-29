// Made-up data for dev-engine.html, used only until public/data exists.
import type { Chromosome, EngineData, Gene, GeneModel, GeneTable, Stain } from '../types';
import { CHROM_IDS } from './color';
const LEN = [248956422, 242193529, 198295559, 190214555, 181538259, 170805979, 159345973, 145138636, 138394717, 133797422, 135086622, 133275309, 114364328, 107043718, 101991189, 90338345, 83257441, 80373285, 58617616, 64444167, 46709983, 50818468, 156040895, 57227415];
const CEN = [123.4, 93.9, 90.9, 50, 48.8, 59.8, 60.1, 45.2, 43, 39.8, 53.4, 35.5, 17.7, 17.2, 19, 36.8, 25.1, 18.5, 26.2, 28.1, 12, 15, 61, 10.4];
export function mockData(): EngineData {
  let sd = 7; const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  const st: Stain[] = ['gneg', 'gpos50', 'gneg', 'gpos100', 'gneg', 'gpos25', 'gneg', 'gpos75'];
  const chromosomes: Chromosome[] = CHROM_IDS.map((id, i) => {
    const bands: Chromosome['bands'] = []; let p = 1, k = 0;
    while (p < LEN[i]) { const e = Math.min(LEN[i], p + Math.round(2e6 + rnd() * 9e6)); const acen = Math.abs((p + e) / 2 - CEN[i] * 1e6) < 3e6; bands.push([p, e, 'b' + k, acen ? 'acen' : st[k++ % 8]]); p = e + 1; }
    return { id, length: LEN[i], centromere: [CEN[i] * 1e6 - 1.5e6, CEN[i] * 1e6 + 1.5e6], bands, geneCount: Math.round(LEN[i] / 130000) };
  });
  const cache = new Map<string, Gene[]>();
  const genesOn = (c: string) => {
    if (!cache.has(c)) { const L = LEN[CHROM_IDS.indexOf(c)]; cache.set(c, Array.from({ length: Math.round(L / 1e5) }, (_, i) => { const s = Math.round(rnd() * (L - 3e5)), n = Math.round(10 ** (3 + rnd() * 2.3)); return { symbol: 'MCK' + c + i, name: 'mock gene', chrom: c, start: s, end: s + n, strand: rnd() < 0.5 ? '+' : '-', coding: rnd() < 0.7, aliases: [], score: rnd() ** 4 } as Gene; }).sort((a, b) => a.start - b.start)); }
    return cache.get(c)!;
  };
  return {
    chromosomes, genesOn,
    async model(c, s) { const g = genesOn(c).find(x => x.symbol === s); if (!g) return null; const n = 3 + (g.start % 9), w = (g.end - g.start) / n; const exons = Array.from({ length: n }, (_, i) => [Math.round(g.start + i * w), Math.round(g.start + i * w + w * 0.18)] as [number, number]); return { exons, cds: g.coding ? [exons[0][0] + 60, exons[n - 1][1] - 90] : null }; },
    async sequence(c, a, b) { await new Promise(r => setTimeout(r, 250)); let o = ''; for (let i = a; i <= b; i++) o += 'ACGT'[((Math.imul(i ^ (i >>> 7), 2654435761) >>> 13) + c.length) & 3]; return o; },
  };
}

/** Real genes, bands and exons straight from public/data (letters stay made up). Throws if the files are not there. */
export async function fileData(): Promise<EngineData> {
  const get = async <T>(p: string): Promise<T> => { const r = await fetch('/data/' + p); if (!r.ok || !/json/.test(r.headers.get('content-type') ?? '')) throw new Error('missing ' + p); return r.json(); };
  const [chromosomes, t] = await Promise.all([get<Chromosome[]>('chromosomes.json'), get<GeneTable>('genes.json')]);
  const by = new Map<string, Gene[]>(chromosomes.map(c => [c.id, []]));
  t.symbol.forEach((symbol, i) => by.get(t.chrom[i])?.push({ symbol, name: t.name[i], chrom: t.chrom[i], start: t.start[i], end: t.end[i], strand: t.strand[i], coding: !!t.coding[i], aliases: [], score: t.score[i] }));
  for (const l of by.values()) l.sort((a, b) => a.start - b.start);
  const ex = new Map<string, Promise<Record<string, GeneModel>>>();
  return {
    chromosomes, genesOn: c => by.get(c) ?? [], sequence: mockData().sequence,
    async model(c, s) { if (!ex.has(c)) ex.set(c, get(`exons/${c}.json`)); return (await ex.get(c)!)[s] ?? null; },
  };
}
