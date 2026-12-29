import type { ChromId, Chromosome, Gene, GeneInfo, GeneModel, GeneTable, Store, TraitDetail, TraitIndexEntry } from '../types';
import { shardOf } from '../types';
import { createSearchIndex } from './search';
import { stories } from './stories';
import { createTwoBit } from './twobit';

const GENOME = 'https://hgdownload.soe.ucsc.edu/goldenPath/hg38/bigZips/hg38.2bit';
const MAX_SEQUENCE = 2_000_000; // longest stretch one call may ask for

declare global {
  /** A single-file build can inline data here, keyed by path under /data, e.g. "traits/12.json". Values are parsed JSON. */
  // eslint-disable-next-line no-var
  var __UNRAVEL_DATA__: Record<string, unknown> | undefined;
}

export async function createStore(opts: { base?: string; genome?: string } = {}): Promise<Store> {
  const base = (opts.base ?? `${import.meta.env?.BASE_URL ?? '/'}data/`).replace(/\/*$/, '/');
  const cache = new Map<string, Promise<unknown>>();

  /** The one door all data comes through: inlined first, then fetched. Cached, except failures. */
  function load<T>(path: string): Promise<T> {
    const inlined = globalThis.__UNRAVEL_DATA__?.[path];
    if (inlined !== undefined) return Promise.resolve(inlined as T);
    let p = cache.get(path);
    if (!p) {
      p = fetch(base + path).then((r) => { if (!r.ok) throw new Error(`${path}: ${r.status}`); return r.json(); });
      cache.set(path, p);
      p.catch(() => cache.delete(path));
    }
    return p as Promise<T>;
  }

  const [chromosomes, t, traits] = await Promise.all([load<Chromosome[]>('chromosomes.json'), load<GeneTable>('genes.json'), load<TraitIndexEntry[]>('traits.json')]);
  const genes: Gene[] = t.symbol.map((symbol, i) => ({
    symbol, name: t.name[i], chrom: t.chrom[i], start: t.start[i], end: t.end[i], strand: t.strand[i],
    coding: t.coding[i] === 1, aliases: t.aliases[i] ? t.aliases[i].split('|') : [], score: t.score[i],
  }));
  const bySymbol = new Map(genes.map((g) => [g.symbol, g])), byChrom = new Map<ChromId, Gene[]>(chromosomes.map((c) => [c.id, []]));
  for (const g of genes) byChrom.get(g.chrom)?.push(g);
  for (const l of byChrom.values()) l.sort((a, b) => a.start - b.start);
  const traitIds = new Set(traits.map((x) => x.id));
  const own = <T>(o: Record<string, T>, k: string): T | null => (Object.hasOwn(o, k) ? o[k] : null);

  const remote = createTwoBit(opts.genome ?? GENOME);
  const local = (): Promise<Record<ChromId, { start: number; seq: string }[]>> => load('seq-local.json');

  async function sequence(chrom: ChromId, start: number, end: number): Promise<string> {
    const c = chromosomes.find((x) => x.id === chrom);
    start = Math.floor(start); end = Math.floor(end);
    if (!c || !(end >= start)) return '';
    end = Math.min(end, start + MAX_SEQUENCE - 1);
    // Anything off the ends of the chromosome reads as N, so the answer always has the length asked for.
    const a = Math.max(1, start), b = Math.min(c.length, end);
    if (b < a) return 'N'.repeat(end - start + 1);
    const pad = (s: string): string => 'N'.repeat(a - start) + s + 'N'.repeat(end - b);
    let wins: { start: number; seq: string }[] = [];
    try { wins = (await local())[chrom] ?? []; } catch { /* the network may still have it */ }
    const w = wins.find((x) => x.start <= a && x.start + x.seq.length - 1 >= b);
    if (w) return pad(w.seq.slice(a - w.start, b - w.start + 1));
    try { return pad(await remote(chrom, a, b)); } catch {
      // Offline: show what we hold and leave the rest as N. The next call tries the network again.
      const out = new Array<string>(b - a + 1).fill('N');
      for (const x of wins) for (let p = Math.max(a, x.start); p <= Math.min(b, x.start + x.seq.length - 1); p++) out[p - a] = x.seq[p - x.start];
      return pad(out.join(''));
    }
  }

  return {
    chromosomes, genes, traits, stories, sequence,
    genesOn: (chrom) => byChrom.get(chrom) ?? [],
    gene: (symbol) => bySymbol.get(symbol),
    model: async (chrom, symbol) => own(await load<Record<string, GeneModel>>(`exons/${chrom}.json`), symbol),
    geneInfo: async (symbol) => {
      const g = bySymbol.get(symbol);
      return g ? own(await load<Record<string, GeneInfo>>(`gene-info/${g.chrom}.json`), symbol) : null;
    },
    trait: async (id) => traitIds.has(id) ? own(await load<Record<string, TraitDetail>>(`traits/${shardOf(id)}.json`), id) : null,
    search: createSearchIndex({ genes, traits, stories, chromosomes }),
  };
}
