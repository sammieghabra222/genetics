// The sampled-populations data: who was sampled, how far apart they are, and
// the allele frequency of every sampled variant in every one of them.
//
// Both files are fetched only when the map is first opened.

export interface People {
  id: string;
  name: string;
  where: string;
  panel: 'HGDP' | '1000 Genomes';
  region: string;
  regionId: string;
  lat: number;
  lon: number;
  n: number;
  pc: [number, number, number];
  aka: string[];
}
export interface Snps {
  chrom: string[];
  pos: number[];
  ref: string;
  alt: string;
  gene: string[];
  geneName: string[];
}
interface Raw {
  built: string;
  source: string;
  sourceUrl: string;
  pops: People[];
  fst: number[];
  pcVariance: number[];
  snps: Snps;
  missing: { words: string[]; answer: string }[];
}

/** One variant where two peoples differ, strongest first. */
export interface Diff {
  i: number;        // index into snps
  a: number;        // how often the alt letter turns up in the first people, 0..1
  b: number;
  gap: number;      // |a - b|
}
export interface Compare {
  sameLetter: number;   // share of variants where the commoner letter is the same
  meanGap: number;      // average difference in how common a letter is
  /** Where the rarer letter turns up at all, how often both peoples have it. */
  shared: number;
  /** Share of all variants where one people has a letter the other never shows. */
  exclusive: number;
  /** Variants that differ by less than five points in a hundred. */
  nearlySame: number;
  top: Diff[];
  hist: number[];       // 20 buckets of |a - b| from 0 to 1
}

export interface Peoples {
  pops: People[];
  snps: Snps;
  built: string;
  source: string;
  sourceUrl: string;
  pcVariance: number[];
  missing: { words: string[]; answer: string }[];
  /** Genetic distance (Fst) between two peoples. */
  dist(i: number, j: number): number;
  /** Everyone else, closest first. */
  neighbours(i: number): { j: number; d: number }[];
  freq(pop: number, snp: number): number;
  compare(i: number, j: number): Compare;
}

let cached: Promise<Peoples> | null = null;

export function loadPeoples(): Promise<Peoples> {
  cached ??= build();
  return cached;
}

async function build(): Promise<Peoples> {
  const base = import.meta.env.BASE_URL || '/';
  const [raw, buf] = await Promise.all([
    fetch(`${base}data/peoples.json`).then((r) => {
      if (!r.ok) throw new Error(`peoples.json ${r.status}`);
      return r.json() as Promise<Raw>;
    }),
    fetch(`${base}data/peoples-freq.bin`).then((r) => {
      if (!r.ok) throw new Error(`peoples-freq.bin ${r.status}`);
      return r.arrayBuffer();
    }),
  ]);
  const n = raw.pops.length, m = raw.snps.pos.length;
  const q = new Uint8Array(buf);
  if (q.length !== n * m) throw new Error('frequency table does not match the index');

  const dist = (i: number, j: number): number => {
    if (i === j) return 0;
    const [a, b] = i < j ? [i, j] : [j, i];
    // flat upper triangle, row by row
    return raw.fst[(a * (2 * n - a - 1)) / 2 + (b - a - 1)];
  };
  const near: ({ j: number; d: number }[] | undefined)[] = Array.from({ length: n });
  const cmp = new Map<string, Compare>();

  return {
    pops: raw.pops,
    snps: raw.snps,
    built: raw.built,
    source: raw.source,
    sourceUrl: raw.sourceUrl,
    pcVariance: raw.pcVariance,
    missing: raw.missing,
    dist,
    neighbours(i) {
      near[i] ??= raw.pops
        .map((_, j) => ({ j, d: dist(i, j) }))
        .filter((x) => x.j !== i)
        .sort((x, y) => x.d - y.d);
      return near[i]!;
    },
    freq: (pop, snp) => q[pop * m + snp] / 254,
    compare(i, j) {
      const key = i < j ? `${i}:${j}` : `${j}:${i}`;
      const hit = cmp.get(key);
      if (hit) return hit;
      const oi = i * m, oj = j * m;
      let same = 0, gapSum = 0, both = 0, either = 0, only = 0;
      const hist = new Array<number>(20).fill(0);
      // keep the strongest few without sorting all of them
      const top: Diff[] = [];
      let floor = 0;
      for (let s = 0; s < m; s++) {
        const a = q[oi + s] / 254, b = q[oj + s] / 254;
        const gap = Math.abs(a - b);
        gapSum += gap;
        if ((a > 0.5) === (b > 0.5)) same++;
        // Does the rarer of the two letters turn up in one people, or in both?
        const hasA = a > 0 && a < 1, hasB = b > 0 && b < 1;
        if (hasA || hasB) {
          either++;
          if (hasA && hasB) both++; else only++;
        }
        hist[Math.min(19, Math.floor(gap * 20))]++;
        if (gap > floor || top.length < 60) {
          top.push({ i: s, a, b, gap });
          if (top.length > 300) {
            top.sort((x, y) => y.gap - x.gap);
            top.length = 60;
            floor = top[top.length - 1].gap;
          }
        }
      }
      top.sort((x, y) => y.gap - x.gap);
      top.length = Math.min(60, top.length);
      const out: Compare = {
        sameLetter: same / m, meanGap: gapSum / m,
        shared: either ? both / either : 1, exclusive: only / m,
        nearlySame: hist[0] / m, top, hist,
      };
      cmp.set(key, out);
      return out;
    },
  };
}

/** Normalise for matching what someone types. */
const fold = (s: string): string => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

export interface PeopleHit { pop: number; score: number; }

/** Search the sampled peoples by name, place, language or everyday word. */
export function findPeople(p: Peoples, query: string, limit = 8): PeopleHit[] {
  const q = fold(query);
  if (!q) return [];
  const out: PeopleHit[] = [];
  p.pops.forEach((pop, i) => {
    const name = fold(pop.name), where = fold(pop.where);
    let score = 0;
    if (name === q) score = 100;
    else if (name.startsWith(q)) score = 80;
    else if (name.includes(q)) score = 60;
    else if (where.startsWith(q)) score = 55;
    else if (where.includes(q)) score = 40;
    for (const a of pop.aka) {
      const f = fold(a);
      if (f === q) score = Math.max(score, 90);
      else if (f.startsWith(q)) score = Math.max(score, 70);
      else if (q.length >= 4 && f.includes(q)) score = Math.max(score, 45);
    }
    if (score) out.push({ pop: i, score: score + Math.min(9, pop.n / 20) });
  });
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** An honest answer for a word that no sample in the data answers to. */
export function missingAnswer(p: Peoples, query: string): string | null {
  const q = fold(query);
  if (!q) return null;
  for (const { words, answer } of p.missing) {
    for (const w of words) {
      const f = fold(w);
      if (q === f || q.split(' ').includes(f) || (f.includes(' ') && q.includes(f))) return answer;
    }
  }
  return null;
}
