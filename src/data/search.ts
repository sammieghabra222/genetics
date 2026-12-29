import type { Chromosome, Gene, SearchHit, Story, TraitIndexEntry } from '../types';

// Everyday words for things the databases name differently. Values are trait ids, best first; ids that a rebuild
// no longer has are skipped. Checked by scripts/check_data.mjs.
const EVERYDAY: Record<string, string> = {
  'tall|short|how tall|tallness|stature|growth|size': 'height',
  'bald|balding|going bald|hair loss|losing hair|male pattern baldness|receding hairline|thinning hair': 'pattern-baldness alopecia',
  'eyes|eye|blue eyes|green eyes|brown eyes|hazel eyes|iris|iris colour': 'eye-color',
  'hair|blond|blonde|blonde hair|brown hair|dark hair|black hair|brunette': 'hair-color',
  'red hair|redhead|ginger|ginger hair|redheads': 'red-hair-and-fair-skin hair-color',
  'curly hair|curly|straight hair|wavy hair|hair texture': 'hair-shape-curly-or-straight coat-hair-morphology hair-morphology',
  'grey hair|going grey|white hair': 'premature-canities hair-color',
  'skin|skin tone|dark skin|fair skin|pale skin': 'skin-color', 'tan|suntan|tanning': 'tanning', 'freckle|freckly': 'freckles',
  'sugar|blood sugar|glucose|sugar level': 'blood-sugar-glucose long-term-blood-sugar-hba1c type-2-diabetes sugar-consumption',
  'diabetes|diabetic|sugar diabetes': 'type-2-diabetes type-1-diabetes', 'heart attack|heart attacks|cardiac arrest': 'heart-attack-myocardial-infarction coronary-artery-disease',
  'heart|heart disease|clogged arteries': 'coronary-artery-disease heart-attack-myocardial-infarction heart-rate', 'heartbeat|pulse|heart rate': 'heart-rate',
  'irregular heartbeat|afib|a fib': 'atrial-fibrillation-irregular-heartbeat',
  'blood pressure|high blood pressure|hypertension': 'systolic-blood-pressure hypertensive-disorder diastolic-blood-pressure',
  'cholesterol|bad cholesterol': 'ldl-cholesterol hdl-cholesterol total-cholesterol', 'good cholesterol': 'hdl-cholesterol',
  'weight|fat|fatness|overweight|bmi|heavy|thin|skinny|slim': 'body-mass-index body-weight obesity body-fat-percentage',
  'sleep|sleeping|how long i sleep|hours of sleep': 'sleep-duration insomnia morning-or-evening-person-chronotype',
  'cant sleep|sleepless|sleeplessness|trouble sleeping': 'insomnia',
  'morning person|early bird|night owl|lark|night person|evening person|body clock': 'morning-or-evening-person-chronotype',
  'nap|napping|naps': 'daytime-napping', 'snore|snoring': 'snoring sleep-apnea',
  'depression|depressed|sadness|sad|low mood': 'depression-major-depressive-disorder depressive-symptom',
  'worry|worrying|nervous|stress|stressed|anxious|anxiety': 'anxiety neuroticism', 'happy|happiness|wellbeing|well being|joy': 'wellbeing',
  'lonely|loneliness': 'loneliness', 'personality': 'neuroticism extraversion risk-taking',
  'risk|risk taker|daredevil|adventurous': 'risk-taking',
  'milk|lactose|lactose intolerance|lactose intolerant|dairy|lactase': 'lactase-persistence-digesting-milk-as-an-adult congenital-lactase-deficiency lactose',
  'left handed|lefty|left handedness|right handed|left hand|hand|handed|ambidextrous': 'handedness-left-or-right',
  'coffee|caffeine|espresso': 'coffee-drinking', 'tea': 'tea-drinking',
  'alcohol|drinking|booze|beer|wine|drunk': 'alcohol-drinking alcohol-use-disorder',
  'alcoholism|alcoholic': 'alcohol-dependence alcohol-use-disorder', 'smoke|smoking|cigarettes|smoker|nicotine': 'smoking-initiation cigarettes-per-day nicotine-dependence',
  'earwax|ear wax|cerumen|body odor|sweat|deodorant': 'earwax-type-wet-or-dry', 'asian glow|alcohol flush|flushing|asian flush|red face': 'alcohol-flush-reaction response-to-alcohol',
  'bitter|bitter taste|sprouts|brussels sprouts|broccoli|cabbage': 'ability-to-taste-bitter-ptc bitter-taste', 'taste|sweet tooth': 'taste-liking sweet-taste bitter-taste',
  'sickle|sickle cell|sickle cell anemia|sickle cell trait': 'sickle-cell-disease',
  'smart|intelligence|iq|clever|brainy|brains': 'intelligence-test-scores cognitive-function', 'memory|forgetful': 'memory-performance',
  'school|education|university|college': 'educational-attainment', 'maths|math': 'mathematical-ability',
  'long life|lifespan|ageing|aging|old age|longevity|live longer|life expectancy': 'lifespan parental-longevity aging',
  'short sighted|shortsighted|near sighted|nearsighted|glasses|eyesight|myopia|vision': 'short-sight-myopia glasses-prescription-refractive-error',
  'colour blind|colour blindness|colourblind|colourblindness': 'color-vision-disorder deutan-defect protan-defect',
  'hay fever|allergy|allergies|pollen': 'allergic-rhinitis allergic-disease', 'peanut allergy': 'peanut-allergy food-allergy',
  'bones|brittle bones|weak bones|osteoporosis': 'bone-density osteoporosis', 'joints|joint pain|arthritis': 'osteoarthritis rheumatoid-arthritis',
  'strength|strong|grip': 'grip-strength', 'muscle|muscles': 'lean-body-mass grip-strength', 'period|periods|puberty|first period': 'age-at-menarche',
  'menopause': 'age-at-menopause', 'als|lou gehrig|lou gehrigs disease|mnd': 'motor-neurone-disease-als',
  'cancer': 'breast-cancer prostate-cancer lung-cancer colorectal-cancer', 'bowel cancer|colon cancer': 'colorectal-cancer', 'skin cancer|melanoma': 'cutaneous-melanoma skin-cancer basal-cell-carcinoma',
  'dementia': 'alzheimers-disease dementia', 'covid|coronavirus': 'covid-19', 'high uric acid': 'gout uric-acid-level', 'spots|pimples|zits': 'acne',
  'headache|headaches': 'migraine headache', 'tiredness|tired|fatigue': 'fatigue', 'gluten': 'celiac-disease', 'autism|autistic|asd': 'autism-spectrum-disorder',
  'adhd|hyperactive': 'adhd-attention-deficit-hyperactivity-disorder', 'stammer': 'stuttering', 'cleft chin|chin dimple|chin': 'chin-morphology',
  'sneeze|sun sneeze|sneezing': 'sneeze', 'mosquito|mosquito bites': 'mosquito-bite-reaction-size', 'nose|big nose': 'nose-morphology', 'face|face shape': 'facial-morphology',
  'earlobe|earlobes|ear lobe': 'earlobe-attachment', 'car sick|travel sick|carsick|motion sickness|seasick': 'motion-sickness', 'food': 'diet', 'exercise|fitness': 'physical-activity',
  'bipolar|manic depression': 'bipolar-disorder', 'ms': 'multiple-sclerosis', 'cf': 'cystic-fibrosis', 'gut|gut bacteria|microbiome': 'gut-microbes-microbiome',
};
const STORY_WORDS: Record<string, string> = {
  eyes: 'eye colour|eyes|eye|blue eyes|brown eyes|green eyes|hazel eyes|iris|herc2|oca2',
  milk: 'milk|lactose|lactose intolerance|lactose intolerant|lactase|lactase persistence|dairy|mcm6|lct',
  sickle: 'sickle cell|sickle cell disease|sickle cell anemia|sickle cell trait|hemoglobin|malaria|hbb',
  hair: 'red hair|redhead|ginger|ginger hair|hair colour|hair|mc1r', earwax: 'earwax|ear wax|cerumen|abcc11|body odor',
  flush: 'alcohol flush|alcohol|flush|flushing|asian glow|asian flush|red face|aldh2|drinking', bitter: 'bitter|bitter taste|taste|sprouts|brussels sprouts|broccoli|tas2r38|ptc',
};

const SPELL: [RegExp, string][] = [[/colou?r/g, 'color'], [/tumour/g, 'tumor'], [/grey/g, 'gray'], [/aem/g, 'em'], [/oed/g, 'ed'], [/oes/g, 'es'], [/coel/g, 'cel'], [/behaviour/g, 'behavior'],
  [/fibre/g, 'fiber'], [/ageing/g, 'aging'], [/([a-z]{3})isation/g, '$1ization'], [/neurone\b/g, 'neuron'], [/paed/g, 'ped'], [/yoghurt/g, 'yogurt']];
const BRITISH = /our|grey|aem|oe|fibre|age|isation|neurone|paed|yogh/;
/** Lowercase words without accents or punctuation, in one spelling whichever side of the Atlantic they come from. */
export function clean(s: string): string {
  let t = s.toLowerCase();
  if (/[^\x00-\x7f]/.test(t)) t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (/['’]/.test(t)) t = t.replace(/['’]/g, '');
  if (BRITISH.test(t)) for (const [a, b] of SPELL) t = t.replace(a, b);
  return t.replace(/[^a-z0-9]+/g, ' ').trim();
}
const FILLER = new Set('a an the of for and or in on to my i me is are do does have having has why how what which who gene genes trait dna being get am im can disease disorder syndrome'.split(' '));
/** Only drop words like "disease" when something else is left to search for. */
const words = (s: string): string[] => { const all = s.split(' ').filter(Boolean), kept = all.filter((w) => !FILLER.has(w)); return kept.length ? kept : all; };

/** Edit distance with swapped neighbours counted once; gives up past `max`. */
function distance(a: string, b: string, max: number): number {
  const n = a.length, m = b.length;
  if (Math.abs(n - m) > max) return max + 1;
  let p2: number[] = [], p1 = Array.from({ length: m + 1 }, (_, i) => i);
  for (let i = 1; i <= n; i++) {
    const row = [i]; let low = i;
    for (let j = 1; j <= m; j++) {
      const same = a.charCodeAt(i - 1) === b.charCodeAt(j - 1);
      let v = Math.min(p1[j] + 1, row[j - 1] + 1, p1[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2] + 1);
      row.push(v); if (v < low) low = v;
    }
    if (low > max) return max + 1;
    p2 = p1; p1 = row;
  }
  return p1[m];
}
const letters = (w: string): number => { let m = 0; for (let i = 0; i < w.length; i++) m |= 1 << (w.charCodeAt(i) % 31); return m; };
const bits = (x: number): number => { let n = 0; while (x) { x &= x - 1; n++; } return n; };

interface Data { genes: Gene[]; traits: TraitIndexEntry[]; stories: Story[]; chromosomes: Chromosome[]; }
const NAME = 1, ALIAS = 0.72;

/** Docs are genes first, then traits. Building runs in slices so it never holds up a frame. */
export function createSearchIndex({ genes, traits, stories, chromosomes }: Data) {
  const nG = genes.length, nDocs = nG + traits.length;
  const post = new Map<string, number[]>();      // word -> doc*2 + (1 if from an alias)
  const whole = new Map<string, number[]>();     // full cleaned name -> same
  const nameWords = new Uint8Array(nDocs), fame = new Float32Array(nDocs);
  const names: string[] = new Array(nDocs);
  const traitAt = new Map(traits.map((t, i) => [t.id, nG + i]));
  const topLinks = Math.log(1 + (traits[0]?.links ?? 1));
  let vocab: string[] = [], masks: Int32Array = new Int32Array(0), byLen: number[][] = [];
  const everyday = new Map<string, string[]>();
  const storyWords = new Map<string, string>();

  const put = (map: Map<string, number[]>, k: string, v: number): void => { const l = map.get(k); if (!l) map.set(k, [v]); else if (l[l.length - 1] !== v) l.push(v); };
  function add(doc: number, name: string, alias: string[]): void {
    const c = clean(name); names[doc] = c;
    if (!c) return;
    const seen = new Set(c.split(' '));
    nameWords[doc] = Math.min(255, words(c).length);
    put(whole, c, doc * 2); for (const w of seen) put(post, w, doc * 2);
    const bare = c.replace(/ .*/, '') !== c && name.includes('(') ? clean(name.replace(/\(.*?\)/g, '')) : ''; // "Heart attack (myocardial infarction)"
    if (bare) put(whole, bare, doc * 2);
    for (const a of alias) {
      const k = clean(a); if (!k) continue;
      put(whole, k, doc * 2 + 1);
      for (const w of k.split(' ')) if (!seen.has(w)) { seen.add(w); put(post, w, doc * 2 + 1); }
    }
  }
  function* steps(): Generator<void> {
    for (let i = 0; i < nG; i++) {
      const g = genes[i]; fame[i] = g.score;
      add(i, g.symbol, [g.name, ...g.aliases]); if (!(i & 511)) yield;
    }
    for (let i = 0; i < traits.length; i++) {
      const t = traits[i]; fame[nG + i] = Math.log(1 + t.links) / topLinks;
      add(nG + i, t.name, t.aka); if (!(i & 511)) yield;
    }
    vocab = [...post.keys()].sort(); yield;
    masks = new Int32Array(vocab.length); byLen = [];
    vocab.forEach((w, i) => { masks[i] = letters(w); (byLen[w.length] ??= []).push(i); }); yield;
    for (const [k, v] of Object.entries(EVERYDAY)) { const ids = v.split(' ').filter((id) => traitAt.has(id)); for (const w of k.split('|')) everyday.set(clean(w), ids); }
    for (const [id, k] of Object.entries(STORY_WORDS)) for (const w of k.split('|')) if (!storyWords.has(clean(w))) storyWords.set(clean(w), id);
  }
  const work = steps(); let ready = false;
  const finish = (): void => { while (!ready) ready = !!work.next().done; };
  if (typeof window !== 'undefined') {
    const slice = (): void => { const t = performance.now(); while (!ready && performance.now() - t < 8) ready = !!work.next().done; if (!ready) setTimeout(slice, 4); };
    setTimeout(slice, 150);
  }

  const geneHit = (g: Gene, score: number): SearchHit => ({ kind: 'gene', id: g.symbol, title: g.symbol, sub: `${g.name}, chromosome ${g.chrom}`, score });
  const traitHit = (t: TraitIndexEntry, score: number): SearchHit => ({ kind: t.kind, id: t.id, title: t.name, sub: `${t.links.toLocaleString('en')} linked ${t.links === 1 ? 'variant' : 'variants'}`, score });
  const storyHit = (s: Story, score: number): SearchHit => ({ kind: 'story', id: s.id, title: s.title, sub: s.hook, score });
  const docHit = (d: number, score: number): SearchHit => d < nG ? geneHit(genes[d], score) : traitHit(traits[d - nG], score);

  /** Words in the vocabulary that a typed word could mean, with how sure we are. */
  function matches(w: string, last: boolean): [string, number][] {
    const out: [string, number][] = [];
    if (post.has(w)) out.push([w, 1]);
    if (w.length > 3 && w.endsWith('s') && post.has(w.slice(0, -1))) out.push([w.slice(0, -1), 0.9]);
    let lo = 0, hi = vocab.length; while (lo < hi) { const m = (lo + hi) >> 1; if (vocab[m] < w) lo = m + 1; else hi = m; }
    const limit = w.length < 3 ? 60 : 400;
    for (let i = lo, n = 0; i < vocab.length && n < limit && vocab[i].startsWith(w); i++, n++) if (vocab[i] !== w) out.push([vocab[i], (last ? 0.6 : 0.4) + 0.3 * w.length / vocab[i].length]);
    if (!out.length && w.length > 3 && /[a-z]{3}/.test(w)) {
      const max = w.length > 7 ? 2 : 1, mask = letters(w);
      for (let len = w.length - max; len <= w.length + max; len++) for (const i of byLen[len] ?? []) {
        if (bits(mask ^ masks[i]) > 2 * max) continue;
        const d = distance(w, vocab[i], max);
        if (d <= max) out.push([vocab[i], (vocab[i][0] === w[0] ? 0.62 : 0.5) - 0.12 * d]);
      }
    }
    return out;
  }

  const best = new Float32Array(nDocs), stamp = new Int32Array(nDocs), total = new Float32Array(nDocs), count = new Uint8Array(nDocs);
  let clock = 0;
  function text(q: string, ws: string[]): { doc: number; s: number }[] {
    let touched: number[] = [], used = 0;
    ws.forEach((w, wi) => {
      const ms = matches(w, wi === ws.length - 1); if (!ms.length) return;
      used++; clock++;
      const now: number[] = [];
      for (const [t, sure] of ms) for (const p of post.get(t)!) {
        const d = p >> 1, s = sure * (p & 1 ? ALIAS : NAME);
        if (stamp[d] !== clock) { stamp[d] = clock; best[d] = s; now.push(d); } else if (s > best[d]) best[d] = s;
      }
      for (const d of now) { if (!count[d]) touched.push(d); count[d]++; total[d] += best[d]; }
    });
    const need = used, out: { doc: number; s: number }[] = [];
    let any = false; for (const d of touched) if (count[d] === need) { any = true; break; }
    for (const d of touched) {
      if (!any || count[d] === need) {
        const cover = Math.min(1, ws.length / Math.max(1, nameWords[d]));
        out.push({ doc: d, s: (total[d] / ws.length) * 40 * (used / ws.length) + cover * 10 + fame[d] * 22 + (names[d].startsWith(q) ? 8 : 0) });
      }
      count[d] = 0; total[d] = 0;
    }
    return out;
  }

  function place(raw: string): SearchHit[] {
    const m = /^(?:chr(?:omosome)?)?\s*(\d{1,2}|x|y)\s*[:\s]\s*([\d,]{2,})(?:\s*(?:-|–|to)\s*([\d,]+))?$/i.exec(raw);
    const c = m && chromosomes.find((k) => k.id === m[1].toUpperCase());
    if (m && c) {
      const a = +m[2].replace(/,/g, ''), b = m[3] ? +m[3].replace(/,/g, '') : a;
      if (a < 1 || a > c.length) return [];
      const end = Math.min(c.length, Math.max(a, b)), mid = Math.round((a + end) / 2);
      return [{ kind: 'position', id: `${c.id}:${mid}${end > a ? `:${end - a + 1}` : ''}`, title: `Chromosome ${c.id}, letter ${a.toLocaleString('en')}${end > a ? ` to ${end.toLocaleString('en')}` : ''}`, sub: end > a ? 'Go to this stretch' : 'Go to this exact letter', score: 100 }];
    }
    const band = /^(\d{1,2}|x|y)([pq]\d[\d.]*)$/i.exec(raw), bc = band && chromosomes.find((k) => k.id === band[1].toUpperCase());
    if (band && bc) {
      const bs = bc.bands.filter((x) => x[2].startsWith(band[2].toLowerCase()));
      if (bs.length) { const a = bs[0][0], e = bs[bs.length - 1][1]; return [{ kind: 'position', id: `${bc.id}:${Math.round((a + e) / 2)}:${e - a + 1}`, title: `Band ${bc.id}${band[2].toLowerCase()}`, sub: `A stripe on chromosome ${bc.id}`, score: 100 }]; }
    }
    return [];
  }

  return function search(input: string, limit = 20): SearchHit[] {
    const raw = input.trim().slice(0, 120), q = clean(raw);
    if (!q) return [];
    const at = place(raw); if (at.length) return at;
    finish();
    const hits = new Map<string, SearchHit>();
    const give = (h: SearchHit): void => { const k = (h.kind === 'disease' ? 'trait' : h.kind) + h.id, o = hits.get(k); if (!o || o.score < h.score) hits.set(k, h); };

    const chrom = /^(?:chr|chrom|chromosome)\s*(\d{1,2}|[xy])$/.exec(q) ?? /^(\d{1,2}|[xy])(?: chromosome)?$/.exec(q);
    for (const c of chromosomes) if (chrom ? c.id.toLowerCase() === chrom[1].replace(/^0/, '') : q.length > 2 && 'chromosome'.startsWith(q))
      give({ kind: 'chromosome', id: c.id, title: `Chromosome ${c.id}`, sub: `${c.geneCount.toLocaleString('en')} protein-making genes`, score: chrom ? 130 : 60 });

    const ws = words(q), short = ws.join(' ');
    const put2 = (key: string, w: number): void => {
      const st = storyWords.get(key), s = st && stories.find((x) => x.id === st); if (s) give(storyHit(s, 125 * w));
      (everyday.get(key) ?? []).forEach((id, i) => { const t = traits[traitAt.get(id)! - nG]; give(traitHit(t, (112 - i * 5) * w)); });
    };
    for (const s of stories) if (s.rsid === q || (q.length > 3 && clean(s.title).startsWith(q))) give(storyHit(s, 126));
    put2(q, 1); if (short !== q) put2(short, 0.98);
    if (!everyday.has(q) && !everyday.has(short) && q.length > 2) {
      // half-typed ("coff") or misspelt ("lactoze") everyday words
      const max = q.length > 7 ? 2 : q.length > 4 ? 1 : 0; let near: [string, number] | null = null;
      for (const k of new Set([...everyday.keys(), ...storyWords.keys()])) {
        const s = k.startsWith(q) ? 0.8 + 0.15 * q.length / k.length : max && !post.has(q) ? 0.84 - 0.08 * distance(q, k, max) - (distance(q, k, max) > max ? 1 : 0) : 0;
        if (s > (near?.[1] ?? 0)) near = [k, s];
      }
      if (near) put2(near[0], near[1]);
    }
    for (const key of new Set([q, short])) for (const p of whole.get(key) ?? []) { const d = p >> 1; give(docHit(d, (p & 1 ? 84 : d < nG ? 110 : 104) + fame[d] * 8)); }
    if (!(chrom && /^chr(om)? ?\w+$/.test(q))) for (const { doc, s } of text(q, ws).sort((a, b) => b.s - a.s).slice(0, Math.max(60, limit * 2))) give(docHit(doc, s));
    return [...hits.values()].sort((a, b) => b.score - a.score).slice(0, limit);
  };
}
