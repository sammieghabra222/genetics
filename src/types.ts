// Shared contract. Coordinates everywhere are GRCh38, 1-based, inclusive.
export type ChromId = string; // "1".."22","X","Y"
export type Base = 'A' | 'C' | 'G' | 'T' | 'N';
export type Stain = 'gneg' | 'gpos25' | 'gpos50' | 'gpos75' | 'gpos100' | 'acen' | 'gvar' | 'stalk';

/** public/data/chromosomes.json : Chromosome[] in order 1..22,X,Y */
export interface Chromosome {
  id: ChromId;
  length: number;
  centromere: [number, number];
  bands: [start: number, end: number, name: string, stain: Stain][];
  geneCount: number; // protein-coding
}

/** public/data/genes.json : columnar for size; decoded to Gene[] by src/data/store.ts */
export interface GeneTable {
  symbol: string[]; name: string[]; chrom: ChromId[]; start: number[]; end: number[];
  strand: ('+' | '-')[]; coding: (0 | 1)[]; aliases: string[]; // aliases joined by |
  score: number[]; // 0..1 fame: decides which genes get labels when zoomed out
}
export interface Gene {
  symbol: string; name: string; chrom: ChromId; start: number; end: number;
  strand: '+' | '-'; coding: boolean; aliases: string[]; score: number;
}

/** public/data/exons/{chrom}.json : Record<symbol, GeneModel> (one representative transcript) */
export interface GeneModel { cds: [number, number] | null; exons: [number, number][]; }

/** public/data/gene-info/{chrom}.json : Record<symbol, GeneInfo> */
export interface GeneInfo {
  summary: string;           // plain language, may be ''
  summarySource: string;     // e.g. "MedlinePlus Genetics", "NCBI Gene", ''
  traits: string[];          // trait ids, strongest first, capped at 40
}

/** public/data/traits.json : TraitIndexEntry[] sorted by links desc */
export interface TraitIndexEntry {
  id: string;                // also decides its shard, see shardOf()
  name: string;              // human readable, sentence case
  aka: string[];             // synonyms for search
  kind: 'trait' | 'disease';
  links: number;             // variant links in the source, before capping
  genes: number;             // distinct genes, before capping
}
/** public/data/traits/{shardOf(id)}.json : Record<id, TraitDetail> */
export interface TraitDetail { description: string; variants: Variant[]; } // strongest first, capped at 150, diversified across genes
export interface Variant {
  id: string;                // rsid, or ClinVar id "clinvar:123"
  chrom: ChromId; pos: number;
  ref: string; alt: string;  // forward strand; '' if unknown
  gene: string;              // '' if none
  source: 'GWAS Catalog' | 'ClinVar';
  strength: number;          // 0..1 for display
  evidence: string;          // plain sentence e.g. "p = 3e-120 in a study of 195,000 people" or "Pathogenic, reviewed by expert panel"
  url: string;
}
export const SHARDS = 64;
export function shardOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % SHARDS;
}

/** Hand-written stories with an interactive letter flip: src/data/stories.ts */
export interface Story {
  id: string; title: string; emoji?: never;
  rsid: string; chrom: ChromId; pos: number;
  ref: Base; alt: Base;      // forward strand
  gene: string;              // gene the letter sits in
  affects: string;           // gene whose behaviour changes
  hook: string;              // one line for the home screen
  explain: string;           // 2-3 plain sentences
  /** Outcome by number of ALT copies: 0, 1, 2 */
  outcomes: [Outcome, Outcome, Outcome];
  caveat: string;
  sources: { label: string; url: string }[];
}
export interface Outcome { label: string; detail: string; odds?: { label: string; pct: number }[]; }

// ---------- 3D engine contract (src/engine/index.ts exports createEngine) ----------
export type Level = 'all' | 'chromosome' | 'thread' | 'gene' | 'letters';
export interface View {
  level: Level;
  chrom: ChromId | null;     // null at 'all'
  center: number;            // bp
  span: number;              // bp visible across the viewport
  unravel: number;           // 0 coiled .. 1 straight thread
}
export interface Pin { id: string; pos: number; label: string; color?: string; }
export interface EngineData {
  chromosomes: Chromosome[];
  genesOn(chrom: ChromId): Gene[];                        // sorted by start, sync
  model(chrom: ChromId, symbol: string): Promise<GeneModel | null>;
  sequence(chrom: ChromId, start: number, end: number): Promise<string>; // uppercase; 'N' if unavailable
}
export interface Engine {
  view(): View;
  /** Animated flight. Always readable: pulls out, travels, unravels, dives. Interruptible by user input. */
  flyTo(t: { chrom: ChromId; center?: number; span?: number } | 'all'): Promise<void>;
  /** Step one level in or out, for buttons and keyboard. */
  zoomStep(dir: 1 | -1): void;
  panBy(fractionOfView: number): void;
  setPins(pins: Pin[]): void;               // on the current chromosome
  setEdit(e: { pos: number; to: Base } | null): void; // swap one letter pair, animated
  setInsets(px: { left: number; right: number; top: number; bottom: number }): void; // area covered by UI
  on(ev: 'view', cb: (v: View) => void): () => void;
  on(ev: 'pickChrom', cb: (id: ChromId) => void): () => void;
  on(ev: 'pickGene', cb: (g: Gene) => void): () => void;
  on(ev: 'pickPin', cb: (id: string) => void): () => void;
  on(ev: 'pickBase', cb: (b: { pos: number; base: Base }) => void): () => void;
  destroy(): void;
}

// ---------- data store contract (src/data/store.ts exports createStore) ----------
export interface SearchHit { kind: 'gene' | 'trait' | 'disease' | 'chromosome' | 'story' | 'variant' | 'position'; id: string; title: string; sub: string; score: number; }
export interface Store extends EngineData {
  genes: Gene[]; traits: TraitIndexEntry[]; stories: Story[];
  gene(symbol: string): Gene | undefined;
  geneInfo(symbol: string): Promise<GeneInfo | null>;
  trait(id: string): Promise<TraitDetail | null>;
  /** Fast (<10ms), typo tolerant, everyday words work ("tall" finds height, "eye color" finds eye colour). */
  search(q: string, limit?: number): SearchHit[];
}

// ---------- UI contract (src/ui/index.ts exports createUI(root, store, engine)) ----------
