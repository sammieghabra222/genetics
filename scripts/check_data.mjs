// Checks the built data and the store against each other. Run: node scripts/check_data.mjs [--offline]
// Behind a proxy, run it with NODE_USE_ENV_PROXY=1.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url)), offline = process.argv.includes('--offline');
const realFetch = globalThis.fetch;
let requests = 0, broken = false;
globalThis.fetch = async (u, o) => {
  if (String(u).startsWith('/data/')) return new Response(await readFile(`${root}public${u}`));
  requests++;
  if (offline || broken) throw new Error('offline');
  return realFetch(u, o);
};
let bad = 0;
const ok = (pass, msg) => { if (!pass) { bad++; console.log('FAIL', msg); } };

const vite = await createServer({ root, configFile: false, logLevel: 'error', server: { middlewareMode: true, ws: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true } });
try {
  const { createStore } = await vite.ssrLoadModule('/src/data/store.ts');
  const t0 = performance.now(), store = await createStore({ base: '/data' }), t1 = performance.now();
  store.search('warm up'); console.log(`load ${(t1 - t0).toFixed(0)} ms, index ${(performance.now() - t1).toFixed(0)} ms`);

  // ---- stories
  const comp = { A: 'T', T: 'A', C: 'G', G: 'C' };
  for (const s of store.stories) {
    ok(await store.sequence(s.chrom, s.pos, s.pos) === s.ref, `${s.id}: reference letter`);
    const w = await store.sequence(s.chrom, s.pos - 2900, s.pos + 2900);
    ok(w.length === 5801 && w[2900] === s.ref && !w.includes('N'), `${s.id}: window`);
    const g = store.gene(s.gene); ok(g && g.chrom === s.chrom && g.start <= s.pos && s.pos <= g.end, `${s.id}: inside ${s.gene}`);
    ok(store.gene(s.affects), `${s.id}: ${s.affects}`);
    ok(s.outcomes.length === 3 && s.sources.length > 0, `${s.id}: shape`);
    for (const o of s.outcomes) if (o.odds) ok(Math.abs(o.odds.reduce((n, x) => n + x.pct, 0) - 100) < 0.2, `${s.id}: odds add up to 100`);
  }
  ok(requests === 0, 'stories must not need the network');
  // Bitter taste: read codon 49 of TAS2R38 (minus strand) to see which letter is alanine and which is proline.
  const tas = await store.model('7', 'TAS2R38'), at = tas.cds[1] - 48 * 3, codon = (await store.sequence('7', at - 2, at));
  const read = (s) => [...s].reverse().map((x) => comp[x]).join(''), swap = [...codon]; swap[141973545 - (at - 2)] = 'G';
  ok(read(codon).startsWith('GC') && read(swap.join('')).startsWith('CC'), `TAS2R38 codon 49: ${read(codon)} to ${read(swap.join(''))}`);
  const hbb = await store.model('11', 'HBB'), h = hbb.cds[1] - 6 * 3, c7 = await store.sequence('11', h - 2, h);
  ok(read(c7) === 'GAG', `HBB codon 7: ${read(c7)}`);

  // ---- network sequence
  if (!offline) {
    const far = await store.sequence('1', 1_000_000, 1_000_059); console.log('chr1:1,000,000', far); ok(/^[ACGT]{60}$/.test(far), 'remote sequence');
    ok(await store.sequence('1', 1, 20) === 'N'.repeat(20), 'telomere is N');
    const edge = await store.sequence('1', 9_991, 10_010); ok(edge.startsWith('NNNNNNNNNN') && edge.endsWith('TAACCCTAAC'), `N block edge ${edge}`);
    const long = await store.sequence('X', 50_000_000, 50_599_999); ok(long.length === 600_000 && !/[^ACGTN]/.test(long), 'long read');
    ok(long.slice(300_000, 300_100) === await store.sequence('X', 50_300_000, 50_300_099), 'paging agrees');
    // story windows came from our Python reader: the browser reader must agree when it has to use the network
    const s = store.stories[0], wide = await store.sequence(s.chrom, s.pos - 5000, s.pos + 5000), near = await store.sequence(s.chrom, s.pos - 2900, s.pos + 2900);
    ok(wide.slice(2100, 2100 + near.length) === near, 'both readers agree');
    const before = requests; await Promise.all([1, 2, 3].map(() => store.sequence('5', 70_000_000, 70_000_100))); ok(requests - before <= 2, `coalesced (${requests - before} requests)`);
    broken = true; ok(await store.sequence('9', 90_000_000, 90_000_009) === 'NNNNNNNNNN', 'offline gives N'); broken = false;
    await new Promise((r) => setTimeout(r, 4200)); ok(/^[ACGT]{10}$/.test(await store.sequence('9', 90_000_000, 90_000_009)), 'works again after a failure');
  }
  ok((await store.sequence('1', -4, 3)).length === 8, 'off the end is padded');

  // ---- genes
  ok(store.chromosomes.length === 24 && store.chromosomes.every((c) => c.bands[0][0] === 1 && c.bands.at(-1)[1] === c.length), 'chromosomes');
  let n = 0;
  for (const c of store.chromosomes) {
    const list = store.genesOn(c.id); ok(list.length > 0 && list.every((g, i) => !i || list[i - 1].start <= g.start), `genes on ${c.id} sorted`);
    for (const g of list) {
      const m = await store.model(c.id, g.symbol); n++;
      ok(m && m.exons.every(([a, b], i) => a <= b && a >= g.start && b <= g.end && (!i || a > m.exons[i - 1][1])) && (!m.cds || (m.cds[0] >= g.start && m.cds[1] <= g.end)), `${g.symbol} exons`);
      ok(g.start >= 1 && g.end <= c.length, `${g.symbol} in range`);
    }
  }
  console.log(`exons inside their gene: ${n} genes checked`);
  // Start and stop codons prove the 1-based conversion on both strands.
  if (!offline) for (const s of ['BRCA1', 'CFTR', 'TP53', 'APOE', 'FTO', 'SRY']) {
    const g = store.gene(s), m = await store.model(g.chrom, s), first = g.strand === '+' ? await store.sequence(g.chrom, m.cds[0], m.cds[0] + 2) : read(await store.sequence(g.chrom, m.cds[1] - 2, m.cds[1]));
    ok(first === 'ATG', `${s} starts with ${first}`);
  }

  // ---- traits
  const ids = new Set(store.traits.map((t) => t.id)); ok(ids.size === store.traits.length, 'trait ids unique');
  let vars = 0, empty = 0;
  for (const t of store.traits) {
    const d = await store.trait(t.id);
    if (!d || !Array.isArray(d.variants)) { ok(false, `${t.id} missing`); continue; }
    ok(d.variants.length <= 150 && d.variants.length <= t.links, `${t.id} count`); vars += d.variants.length; empty += !d.variants.length;
    ok(new Set(d.variants.map((v) => v.id)).size === d.variants.length, `${t.id} repeats a variant`);
    d.variants.forEach((v, i) => { if (i && v.strength > d.variants[i - 1].strength + 0.011) ok(false, `${t.id} order`); if (v.gene && !store.gene(v.gene)) ok(false, `${t.id} gene ${v.gene}`); });
  }
  console.log(`${ids.size} traits, ${vars} variants shown, ${empty} with no position`);
  for (const s of ['HERC2', 'BRCA1', 'FTO', 'APOE']) { const i = await store.geneInfo(s); ok(i && i.traits.length && i.traits.every((x) => ids.has(x)) && i.summary, `${s} info`); }
  ok(await store.trait('nope') === null && await store.geneInfo('constructor') === null && store.gene('nope') === undefined, 'unknown ids');

  // ---- search: words -> acceptable top hit
  const want = {
    'tall': 'height', 'height': 'height', 'eye color': 'eyes', 'eye colour': 'eyes', 'eye colr': 'eyes', 'bald': 'pattern-baldness', 'red hair': 'hair', 'sugar': 'blood-sugar-glucose',
    'heart attack': 'heart-attack-myocardial-infarction', 'sleep': 'sleep-duration', 'depression': 'depression-major-depressive-disorder', 'lactose': 'milk', 'milk': 'milk', 'freckles': 'freckles',
    'left handed': 'handedness-left-or-right', 'coffee': 'coffee-drinking', 'coff': 'coffee-drinking', 'earwax': 'earwax', 'flush': 'flush', 'bitter': 'bitter', 'sickle cell': 'sickle', 'BRCA1': 'BRCA1', 'brca': 'BRCA1|BRCA2',
    'tp53': 'TP53', 'p53': 'TP53', 'CFTR': 'CFTR', 'cystic fibrosis': 'cystic-fibrosis', 'cystic fibrossis': 'cystic-fibrosis', 'chr 7': '7', 'X': 'X', 'chromosome 15': '15', 'chr15:28120472': '15:28120472', '15q13.1': '15:27987200:1700000|*',
    'rs12913832': 'eyes', 'rs334': 'sickle', 'asthma': 'asthma', 'diabetes': 'type-2-diabetes', 'type 2 diabetes': 'type-2-diabetes', 'alzheimers': 'alzheimers-disease', "alzheimer's disease": 'alzheimers-disease', 'alzhiemer': 'alzheimers-disease',
    'breast cancer': 'breast-cancer', 'haemophilia': '*', 'hemophilia': '*', 'coeliac': 'celiac-disease', 'celiac': 'celiac-disease', 'adhd': 'adhd-attention-deficit-hyperactivity-disorder', 'autism': 'autism-spectrum-disorder',
    'schizophrenia': 'schizophrenia', 'schizofrenia': 'schizophrenia', 'cholesterol': 'ldl-cholesterol', 'insulin': 'INS|insulin', 'migraine': 'migraine', 'huntington': 'huntingtons-disease', 'parkinsons': 'parkinsons-disease', 'intelligence': 'intelligence-test-scores',
    'obesity': 'obesity', 'gout': 'gout', 'down syndrome': '*', 'night owl': 'morning-or-evening-person-chronotype', 'APOE': 'APOE', 'hemoglobin': 'sickle', 'marfan': 'marfan-syndrome', 'colour blindness': 'color-vision-disorder',
  };
  let slow = 0;
  for (const [q, w] of Object.entries(want)) {
    const t = performance.now(), hits = store.search(q, 8), ms = performance.now() - t; slow = Math.max(slow, ms);
    const accept = w.split('|'); ok(accept.includes('*') ? hits.length : hits.length && accept.includes(hits[0].id), `search "${q}" gave ${hits[0]?.id}`);
    console.log(`  ${q.padEnd(22)} ${ms.toFixed(1).padStart(5)} ms  ${hits.slice(0, 4).map((x) => `${x.kind}:${x.title}`).join(' | ')}`);
  }
  console.log(`slowest search ${slow.toFixed(1)} ms`);
  const src = await readFile(`${root}src/data/search.ts`, 'utf8'), table = src.slice(src.indexOf('EVERYDAY'), src.indexOf('STORY_WORDS'));
  const unknown = [...new Set([...table.matchAll(/: '([^']+)'/g)].flatMap((m) => m[1].split(' ')))].filter((id) => !ids.has(id)); if (unknown.length) console.log('everyday words point at ids not in this build:', unknown.join(' '));
} finally { await vite.close(); }
console.log(bad ? `${bad} checks failed` : 'all checks passed'); process.exit(bad ? 1 : 0);
