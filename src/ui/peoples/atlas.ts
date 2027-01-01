import { fold, type Peoples } from './data';

export interface Point { lat: number; lon: number }
export interface Place extends Point { name: string; zone: string; aka: string[] }
interface Geography { outlines: Record<string, string>; places: Record<string, Place>; assigned: Record<string, string> }
interface Group { id: string; name: string; place: string }
interface Study extends Group { study: 'almarri' | 'gasp'; n?: number }
interface Historical extends Group, Point { aka: string[]; year: string; region: string; ref: string; lang: string; line: number }
export interface Sample { panel: Peoples; i: number }
export interface Entry extends Group {
  kind: 'dna' | 'group' | 'history' | 'study';
  terms: string[];
  samples: Sample[];
  historical?: Historical;
  research?: Study;
}
export interface Atlas {
  places: Geography['places'];
  outlines: Geography['outlines'];
  entries: Entry[];
  byId: Map<string, Entry>;
}

export const areas = [
  ['North America', -104, 46, '#ff9271'], ['South America', -59, -17, '#ed83ae'],
  ['Europe', 15, 54, '#88a6ff'], ['Africa', 21, -5, '#ffc752'],
  ['West Asia & North Africa', 34, 30, '#ffa77b'], ['South & Central Asia', 76, 25, '#cf9aef'],
  ['East & Southeast Asia', 114, 38, '#69d5a8'], ['Oceania', 139, -21, '#60cfda'],
] as const;

// Each passage is about a regional event. It does not attribute the event
// to a particular person, named community, or study sample.
export const histories: Record<string, [string, string, string]> = {
  'North America': ['Beyond the ice sheets', 'Genetic and archaeological evidence places early movements south of the ice sheets that covered Canada roughly 17,500 to 14,600 years ago.', 'https://pubmed.ncbi.nlm.nih.gov/31296740/'],
  'South America': ['The Pampas', 'DNA from a person who lived in the Pampas about 10,000 years ago helps trace a long history of distinct populations in the Southern Cone, the Andes and eastern Brazil.', 'https://www.nature.com/articles/s41586-025-09731-3'],
  'West Asia & North Africa': ['The Levant through time', 'Ancient DNA from the eastern Mediterranean reveals both local continuity and arrivals from elsewhere. In coastal Lebanon, researchers traced several periods of migration across 4,000 years.', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC7332655/'],
  'Africa': ['The spread of Bantu languages', 'As Bantu-speaking populations moved across central, eastern and southern Africa, they mixed with different local communities along the way. The resulting patterns vary by region.', 'https://www.nature.com/articles/s41586-023-06770-6'],
  'South & Central Asia': ['Across the steppe', 'Ancient DNA traces movement from the Central Asian steppe into South Asia during the second millennium BCE. The contribution of this ancestry varies across South Asia today.', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC6822619/'],
  'Europe': ['Farming reaches Europe', 'Around 8,000 to 9,000 years ago, people from Anatolia began bringing farming into Europe. Their descendants mixed with communities already living there.', 'https://pubmed.ncbi.nlm.nih.gov/29960127/'],
  'Oceania': ['Voyages to Aotearoa', 'During the late 1200s, voyagers from eastern Polynesia crossed the Pacific to Aotearoa New Zealand in ocean-going waka. They were the ancestors of Māori.', 'https://teara.govt.nz/en/maori/page-2'],
  'East & Southeast Asia': ['North and south in China', 'DNA from ancient people in East Asia reveals more pronounced differences between northern and southern samples in the past. Later migrations brought these populations into closer contact.', 'https://pubmed.ncbi.nlm.nih.gov/32409524/'],
};

const placeTerms: Record<string, string[]> = {
  SYR: ['Syrian', 'سوري', 'سورية', 'سوريون'], LBN: ['Lebanese', 'لبناني'], IRQ: ['Iraqi', 'عراقي'],
  IRN: ['Iranian'], TUR: ['Turkish'], JOR: ['Jordanian'], SAU: ['Saudi'], NGA: ['Nigerian'],
  IND: ['Indian'], CHN: ['Chinese'], PAK: ['Pakistani'], ETH: ['Ethiopian'], KEN: ['Kenyan'],
  DEU: ['German'], ESP: ['Spanish'], FRA: ['French'], ITA: ['Italian'], RUS: ['Russian'],
  ZAF: ['South African'], JPN: ['Japanese'], EGY: ['Egyptian'], GBR: ['British'], GRC: ['Greek'],
};
const aliases: Record<string, string[]> = {
  'Sunni Arabs': ['Sunni', 'Sunnis', 'سني', 'السنة', 'سنة', 'سُنّي', 'عرب سنة'],
  'Sunnis (Arab)': ['Sunni Arabs', 'Sunni', 'سني'], 'Alawi': ['Alawite', 'Alawites', 'علوي'],
  'Iraqi Kurds': ['Kurdish', 'Kurd', 'كردي', 'أكراد'], 'Uygur': ['Uyghur'],
  'Kurds': ['Kurdish', 'Kurd', 'كردي', 'أكراد'], 'Druze': ['دروز', 'درزي'], 'Christians': ['مسيحي'],
  'Yezidis': ['Yazidi', 'Yazidis'], 'Azeri': ['Azerbaijani'], 'Bahais': ['Baha’i'],
  "Shi'a Arabs": ['Shia', 'Shia Arabs', 'Shiite'], "Shi'a Muslims (Arab)": ['Shia', 'Shia Arabs', 'Shiite'],
  'Greek Orthodox': ['Orthodox Christian'], 'Maronite Christians': ['Maronites', 'ماروني'],
};
const equivalents: Record<string, string> = {
  'Han': 'Han Chinese',
  'Yoruba (HGDP)': 'Yoruba', 'Yoruba (Tishkoff)': 'Yoruba', 'Pathan': 'Pashtun',
  'Xibo': 'Xibe', 'Toscani': 'Tuscan', 'Mongola': 'Mongolian',
};

export async function loadAtlas(panels: Peoples[]): Promise<Atlas> {
  async function read<T>(file: string): Promise<T> {
    const r = await fetch(`${import.meta.env.BASE_URL || '/'}data/atlas-${file}.json`);
    if (!r.ok) throw new Error(`Atlas ${file}: ${r.status}`);
    return r.json();
  }
  const [{ places, assigned, outlines }, groups, historical, studies] = await Promise.all([
    read<Geography>('places'), read<Group[]>('groups'), read<Historical[]>('history'), read<Study[]>('studies'),
  ]);
  const entries: Entry[] = [];
  const byId = new Map<string, Entry>();
  const samples = new Map<string, Entry>();
  // Co-list repeated labels within a place, retaining separate measurements.
  for (const panel of panels) panel.pops.forEach((p, i) => {
    const place = panel.kind === 'southern' ? 'ZAF' : assigned[p.id];
    const name = equivalents[p.name] ?? p.name;
    const key = place + '/' + name;
    let item = samples.get(key);
    if (!item) {
      item = { id: p.id, name, kind: 'dna', place, samples: [], terms: [] };
      entries.push(item);
      samples.set(key, item);
    }
    item.samples.push({ panel, i });
    item.terms.push(p.name, p.where, p.region, ...p.aka);
    byId.set(p.id, item);
  });
  for (const study of studies) {
    const profile = samples.get(study.place + '/' + (equivalents[study.name] ?? study.name));
    if (profile) {
      profile.research = study;
      byId.set(study.id, profile);
    } else {
      entries.push({ ...study, kind: 'study', terms: [], samples: [], research: study });
    }
  }
  for (const group of groups) {
    entries.push({ ...group, kind: 'group', terms: [], samples: [] });
  }
  for (const record of historical) {
    entries.push({ ...record, kind: 'history', historical: record, terms: [record.region, ...record.aka], samples: [] });
  }
  for (const e of entries) {
    const p = places[e.place];
    e.terms.push(e.name, ...aliases[e.name] ?? [], p.name, p.zone, ...p.aka, ...placeTerms[e.place] ?? []);
    e.terms = [...new Set(e.terms.map(fold).filter(Boolean))];
    byId.set(e.id, e);
  }
  return { entries, byId, places, outlines };
}

export function searchAtlas(items: Entry[], input: string): Entry[] {
  const q = fold(input);
  if (!q) return [];
  const tokens = q.split(' ');
  const hits: { item: Entry; score: number }[] = [];
  for (const item of items) {
    const starts = (word: string) => item.terms.some((term) => (' ' + term).includes(' ' + word));
    if (!tokens.every(starts)) continue;
    const name = fold(item.name);
    const exact = name === q || item.samples.some(({ panel, i }) => fold(panel.pops[i].name) === q);
    const score = exact ? 10 : name.startsWith(q) ? 8 : item.terms.includes(q) ? 6
      : tokens.some((word) => (' ' + name).includes(' ' + word)) ? 4 : 2;
    hits.push({ item, score: score + (item.kind === 'dna' ? 1 : 0) });
  }
  return hits.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name)).map((x) => x.item);
}

// Keep each measured pair separate, even when both profiles span several studies.
export function sharedSamples(from: Entry, to: Entry) {
  if (from === to) return [];
  return from.samples.flatMap(({ panel, i: a }) => to.samples
    .filter((s) => s.panel === panel)
    .map(({ i: b }) => ({ panel, a, b })));
}

// Area suggestions require a separate choice. They never inherit a community's label.
export function areaSamples(entries: Entry[], matches: Entry[]) {
  const places = new Set(matches.map((item) => item.place));
  if (places.size !== 1) return [];
  return entries.filter((item) => item.kind === 'dna' && places.has(item.place) &&
    !matches.includes(item) && item.samples.some(({ panel, i }) => panel.pops[i].region !== 'Ancient DNA'));
}
