import { h, link, num } from '../dom';
import { compareDistances, fstPercent, type Reference } from './comparison';
import type { Peoples } from './data';

export function explainPair(d: Peoples, i: number, j: number, pick: (k: number) => void) {
  const A = d.pops[i], B = d.pops[j];
  const { digits, distance, smaller, equal, larger, total, references, similar, contrast } = compareDistances(d, i, j);
  const fmt = (v: number) => fstPercent(d, v);
  const syrian = [A, B].some((p) => p.id === 'hosyrian');
  const levant = syrian && [A, B].some((p) => p.id === 'holebanesemuslim');
  const headline = distance <= 0 ? 'Near zero at this precision'
    : larger / total >= 0.9 ? 'Among the closest pairs here'
    : smaller / total >= 0.9 ? 'Among the most distant pairs here'
    : larger > total / 2 ? 'Closer than most pairs here'
    : smaller > total / 2 ? 'Farther apart than most pairs here'
    : 'Near the middle of this study';
  const summary = h('div', { class: 'nb-summary' },
    h('div', { class: 'fst-score' },
      h('strong', null, fmt(distance)),
      h('div', null, h('b', null, 'Genetic differentiation'),
        h('p', { class: 'small quiet' }, 'FST ' + distance.toFixed(digits)))),
    h('p', { class: 'small' }, 'This percentage measures differences in how often DNA variants occur between samples, relative to genetic diversity. It doesn’t count how many DNA letters differ.'),
    distance <= 0 ? h('p', { class: 'small' }, distance < 0
      ? 'Sampling can produce a negative estimate. We show it as approximately zero.'
      : 'A rounded zero still allows small differences between samples.') : null,
    h('p', { class: 'fst-rank small quiet' }, h('b', null, headline + '. '),
      `Of ${num(total)} pairs${d.kind === 'regional' ? ' including ancient samples' : ' shown from this study'}, ${num(larger)} are farther apart.`),
    h('details', { class: 'fst-example small' },
      h('summary', null, 'What does a difference look like?'),
      h('p', null, 'Imagine one position where the DNA letter can be A or G. In one sample, 30 of 100 copies carry G. In the other, 32 do. Both have the same two letters, with a small difference in how often G occurs.'),
      h('p', { class: 'quiet' }, 'These counts illustrate one position. They are made up for this example and do not come from this pair.'),
      link('How researchers measure genetic distance', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC3759727/')));

  const scope = h('div', { class: 'pair-scope small' },
    [A, B].some((p) => p.region === 'Ancient DNA') ? h('p', null, 'This comparison includes ancient DNA. The percentage cannot tell you how much ancestry comes from an ancient population.') : null,
    syrian ? h('p', null, 'The table uses one broad Syrian label. It gives no separate estimate for Syrian Sunnis.') : null,
    d.kind === 'global'
      ? h('p', null, 'This study includes individual DNA positions. Scroll down to see which letters were more frequent in each sample.')
      : h('p', null, 'This comparison gives an overall distance. It cannot tell us which genes, chromosomes or traits account for it.'));

  function rank(k: number) {
    const distances = d.neighbours(k).map((x) => fmt(Math.max(0, x.d)));
    const match = fmt(Math.max(0, distance));
    const first = distances.indexOf(match) + 1;
    const ties = distances.filter((v) => v === match).length;
    return h('p', null, `From ${d.pops[k].name} · ${ties > 1 ? 'tied at ' : ''}#${first} of ${distances.length}`);
  }
  const se = d.kind === 'regional' ? d.error(i, j) : null;
  const detail = d.kind === 'regional'
    ? `The table rounds distances and standard errors to three decimal places. The standard error for this pair ${se ? 'is ' + se.toFixed(digits) : 'rounds to 0.000, so smaller uncertainty is hidden'}.`
    : d.kind === 'southern'
      ? `The study compared ${d.pops[i].n} and ${d.pops[j].n} participants in South Africa. The table reports mean FST for eight language groups.`
      : d.kind === 'communities'
        ? `The samples include ${d.pops[i].n} and ${d.pops[j].n} people. The comparison uses ${d.markers(i, j)} DNA repeat markers.`
        : `The samples include ${d.pops[i].n} and ${d.pops[j].n} people. The ${num(d.snps.pos.length)} positions include many selected for differences in frequency.`;
  const methods = h('details', { class: 'atlas-history' },
    h('summary', null, 'Rankings and uncertainty'),
    h('p', null, 'We multiply FST by 100 to show genetic differentiation as a percentage. Compare values within the same study because the markers and methods vary.'),
    rank(i), rank(j),
    h('p', null, `${num(smaller)} pairs have a smaller estimate, ${num(equal)} tie including this pair, and ${num(larger)} have a larger estimate. Comparisons use the precision shown and group negative estimates with zero.`),
    h('p', null, detail),
    h('p', null, 'Small gaps can reflect sampling and rounding. These rankings describe study samples and cannot determine an individual’s ancestry or beliefs.'));

  const name = (r: Reference) => d.pops[r.k].name;
  const label = (k: number) => d.pops[k].name + (d.pops[k].region === 'Ancient DNA' ? ' (ancient)' : '');
  function explain(r: Reference): string {
    if (!r.gap) return r.left < 0 || r.right < 0
      ? `Both estimates for the ${label(r.k)} sample are consistent with zero.`
      : `Both are the same distance from the ${label(r.k)} sample at the precision shown.`;
    const nearer = r.left < r.right ? A : B;
    return `The ${nearer.name} sample is closer to the ${label(r.k)} sample in this study.`;
  }
  const chart = (r: Reference, max: number) => {
    const line = (label: string, v: number, cls: string) =>
      h('div', { class: 'fst-line' },
        h('span', null, label),
        h('span', { class: 'fst-track', 'aria-hidden': 'true' },
          h('span', { class: cls, style: { width: Math.max(0, v / max * 100) + '%' } })),
        h('b', null, fmt(v)));
    return h('div', { class: 'fst-bars' }, line(A.name, r.left, 'fst-a'), line(B.name, r.right, 'fst-b'));
  };
  const scale = Math.max(similar.left, similar.right, contrast.left, contrast.right, 1e-8);
  const examples = h('section', { class: 'fst-context' },
    h('h4', { class: 'cmp-h' }, 'How they compare with others'),
    h('p', { class: 'small quiet' }, 'Each bar shows genetic differentiation (FST as a percentage) from a third sample. Shorter means closer. Both examples use the same scale.'),
    h('h5', null, 'Similar distances'), h('p', null, explain(similar)), chart(similar, scale),
    contrast.gap && contrast.k !== similar.k ? h('div', null,
      h('h5', null, 'Different distances'), h('p', null, explain(contrast)), chart(contrast, scale)) : null,
    h('p', { class: 'small quiet' }, 'These examples show the smallest and largest gaps between the two estimates. Small differences may reflect sampling or rounding.'),
    levant ? h('p', { class: 'fst-study' },
      'In a separate study, a plot of genetic similarity placed some Lebanese Muslim participants near Syrian, Jordanian and Palestinian participants. ',
      link('Haber et al. (2013), Figure 2', 'https://journals.plos.org/plosgenetics/article?id=10.1371/journal.pgen.1003316#pgen-1003316-g002')) : null);

  const select = h('select', { class: 'fst-select', 'aria-label': 'Choose a third sample' },
    ...[...references].sort((a, b) => name(a).localeCompare(name(b))).map((r) =>
      h('option', { value: r.k }, label(r.k))));
  const result = h('div', { 'aria-live': 'polite' });
  function update() {
    const r = references.find((x) => x.k === Number(select.value))!;
    const range = Math.max(r.left, r.right, scale);
    result.replaceChildren(h('p', null, explain(r)), chart(r, range),
      h('button', { type: 'button', class: 'nb-back', onclick: () => pick(r.k) }, `Compare ${A.name} with ${name(r)} →`));
  }
  select.value = String((references.find((r) => r.k !== similar.k && r.k !== contrast.k && r.left > 0 && r.right > 0) ?? references[0]).k);
  select.addEventListener('change', update);
  update();
  const explore = h('section', { class: 'fst-explore' }, h('h4', { class: 'cmp-h' }, 'Try another reference'), select, result);

  const shared = h('details', { class: 'atlas-history' },
    h('summary', null, 'Samples close to both'),
    h('p', null, 'Sorted by the larger FST percentage. Choose a row to change the second sample.'),
    h('div', { class: 'nb-pair small quiet' }, h('span', null, 'Sample'), h('span', null, A.name), h('span', null, B.name)),
    ...references.slice(0, 5).map(({ k, left, right }) => h('button', { class: 'nb-pair', type: 'button', onclick: () => pick(k) },
      h('span', null, label(k)), h('span', null, fmt(left)), h('span', null, fmt(right)))));
  return { summary, scope, examples, explore, methods, shared };
}
