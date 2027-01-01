// Each panel has its own distance matrix. Only the sequence panel has variant frequencies.

export interface People {
  id: string;
  name: string;
  where: string;
  region: string;
  regionId: string;
  lat: number;
  lon: number;
  aka: string[];
}
interface GlobalSample extends People {
  panel: 'HGDP' | '1000 Genomes';
  n: number;
  pc: [number, number, number];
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
  pops: GlobalSample[];
  fst: number[];
  pcVariance: number[];
  snps: Snps;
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

interface Distances {
  dist(i: number, j: number): number;
  neighbours(i: number): { j: number; d: number }[];
}

interface RegionalPanel extends Distances {
  kind: 'regional';
  pops: (People & { label: string })[];
  source: string;
  sourceUrl: string;
  error(i: number, j: number): number;
}

interface CommunitiesPanel extends Distances {
  kind: 'communities';
  pops: (People & { label: string; n: number; origin: string; approximate: boolean })[];
  source: string;
  sourceUrl: string;
  markers(i: number, j: number): number;
}

interface SouthernPanel extends Distances {
  kind: 'southern';
  pops: (People & { n: number })[];
  source: string;
  sourceUrl: string;
}

// Sengupta et al., Supplementary Fig. 3d. Preserve the lower triangle in
// the printed order. Locations are approximate language areas from Fig. 1.
export function southernPanel(): SouthernPanel {
  const rows: [string, number, number, number, string[], number[]][] = [
    ['Pedi', 80, -24.5, 29.5, ['Northern Sotho', 'Sepedi'], []],
    ['Sotho', 46, -28.5, 27, ['Sesotho'], [4]],
    ['Swazi', 30, -26, 31, ['Swati', 'siSwati'], [6, 4]],
    ['Tsonga', 80, -23.7, 31, ['XiTsonga'], [18, 24, 11]],
    ['Tswana', 73, -26, 25.5, ['Setswana'], [11, 4, 21, 46]],
    ['Venda', 24, -22.9, 30, ['Tshivenda'], [15, 16, 15, 11, 44]],
    ['Xhosa', 63, -32, 28, ['isiXhosa'], [18, 7, 12, 39, 19, 32]],
    ['Zulu', 80, -28.7, 30.5, ['isiZulu'], [10, 5, 4, 26, 19, 27, 5]],
  ];
  const pops = rows.map(([name, n, lat, lon, aka]) => ({
    id: 'za' + name.toLowerCase(), name, n, lat, lon, aka, where: 'South Africa',
    regionId: 'AFR', region: 'Southern Africa',
  }));
  const fst = rows.flatMap((_, i) => rows.slice(i + 1).map((row) => row[5][i] / 10000));
  return { kind: 'southern', pops, ...distances({ pops, fst }),
    source: 'Sengupta et al. (2021), Fig. S3d', sourceUrl: 'https://doi.org/10.1038/s41467-021-22207-y' };
}

export type Peoples = SouthernPanel | GlobalPanel | RegionalPanel | CommunitiesPanel;
export interface GlobalPanel extends Distances {
  kind: 'global';
  pops: GlobalSample[];
  snps: Snps;
  built: string;
  source: string;
  sourceUrl: string;
  pcVariance: number[];
  freq(pop: number, snp: number): number;
  compare(i: number, j: number): Compare;
}

let cached: Promise<GlobalPanel> | null = null;

export function loadPeoples(): Promise<GlobalPanel> {
  cached ??= build();
  return cached;
}

function triangle(i: number, j: number, n: number): number {
  const [a, b] = i < j ? [i, j] : [j, i];
  return (a * (2 * n - a - 1)) / 2 + (b - a - 1);
}

function distances(raw: { pops: People[]; fst: number[] }): Distances {
  const n = raw.pops.length;
  if (raw.fst.length !== n * (n - 1) / 2) throw new Error('Incomplete distance table');
  const dist = (i: number, j: number) => i === j ? 0 : raw.fst[triangle(i, j, n)];
  const near: { j: number; d: number }[][] = [];
  return {
    dist,
    neighbours(i) {
      near[i] ??= raw.pops
        .map((_, j) => ({ j, d: dist(i, j) }))
        .filter((x) => x.j !== i)
        .sort((x, y) => x.d - y.d);
      return near[i]!;
    },
  };
}

export async function loadCommunities(): Promise<CommunitiesPanel> {
  const r = await fetch(`${import.meta.env.BASE_URL || '/'}data/communities.json`);
  if (!r.ok) throw new Error(`communities.json ${r.status}`);
  const raw: { pops: CommunitiesPanel['pops']; fst: number[]; markers: number[] } = await r.json();
  if (raw.fst.length !== raw.markers.length) throw new Error('Incomplete marker counts');
  return {
    kind: 'communities', pops: raw.pops, ...distances(raw),
    markers: (i, j) => raw.markers[triangle(i, j, raw.pops.length)],
    source: 'Pemberton et al. (2013), MS5435',
    sourceUrl: 'https://web.stanford.edu/group/rosenberglab/diversity.html#2013',
  };
}

export async function loadRegional(): Promise<RegionalPanel> {
  const r = await fetch(`${import.meta.env.BASE_URL || '/'}data/west-eurasia.json`);
  if (!r.ok) throw new Error(`west-eurasia.json ${r.status}`);
  const raw: { pops: Omit<RegionalPanel['pops'][number], 'regionId'>[]; fst: number[]; se: number[] } = await r.json();
  if (raw.fst.length !== raw.se.length) throw new Error('Incomplete uncertainty table');
  const pops = raw.pops.map((p) => ({ ...p, regionId: p.region }));
  return {
    kind: 'regional', pops, ...distances({ pops, fst: raw.fst }),
    error: (i, j) => i === j ? 0 : raw.se[triangle(i, j, pops.length)],
    source: 'Lazaridis et al. (2016), Table S3',
    sourceUrl: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5003663/#associated-data',
  };
}

async function build(): Promise<GlobalPanel> {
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

  const cmp = new Map<string, Compare>();

  return {
    pops: raw.pops,
    snps: raw.snps,
    built: raw.built,
    source: raw.source,
    sourceUrl: raw.sourceUrl,
    pcVariance: raw.pcVariance,
    kind: 'global',
    ...distances(raw),
    freq: (pop, snp) => q[pop * m + snp] / 254,
    compare(i, j) {
      const key = `${i}:${j}`;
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

export const fold = (s: string): string => s.toLowerCase().normalize('NFD')
  .replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
