import { h, icon, link } from './dom';

export function createAbout(): { el: HTMLDialogElement; open(): void } {
  const close = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: () => el.close() }, icon('close'));
  const src = (name: string, url: string, what: string): HTMLElement => h('li', null, link(name, url), h('span', null, what));
  const el = h('dialog', { class: 'about', 'aria-labelledby': 'about-title' },
    h('div', { class: 'about-head' }, h('h2', { id: 'about-title' }, 'What you are looking at'), close),
    h('p', null, 'The human genome is about 3.1 billion letters, wound up in 24 kinds of chromosome. Unravel lets you pull on any of them and follow the thread down to single letters.'),
    h('h3', null, 'What is real'),
    h('p', null, 'The letters, the lengths of the chromosomes, where each gene sits, the dark and light bands, and every pinned variant come from public research databases. The picture uses the standard human reference sequence, a patchwork from a handful of volunteers, so it is nobody’s genome in particular.'),
    h('h3', null, 'What is simplified'),
    h('ul', null,
      h('li', null, 'Thickness is not to scale. Drawn true, the thread would be far too thin to see.'),
      h('li', null, 'Real chromosomes pack themselves in loops and tangles, much messier than a neat skein. For most of a cell’s life they are not even bundled up.'),
      h('li', null, 'The colors are ours. DNA has none.'),
      h('li', null, 'You have two copies of chromosomes 1 to 22. We hang one of each, plus X and Y.'),
      h('li', null, 'Most traits come from many small nudges plus your surroundings. “Linked to” means people who have the letter show the trait a little more often. It does not mean the letter causes it.')),
    h('h3', null, 'About the neighbours map'),
    h('p', null, 'The map shows the 76 places on Earth where people were sampled for the two big open reference projects. They are sampled populations, not races and not religions: a faith is something people join and leave, so it has no DNA of its own, and the handful of religious communities on the map are there because they were sampled as communities, not because belief is heritable. Most of the world is missing, and where it is missing the map says so instead of guessing.'),
    h('p', null, 'Two peoples almost never differ in which letters they carry, only in how common each letter is. Every comparison is built from a genome-wide sample of 15,185 common variants, so it is a fair sample rather than a cherry-picked one, but it is a sample: the numbers would shift a little with a different draw. The distance shown is Fst. Groups with only a handful of people sequenced carry more noise, which is why each one shows its sample size.'),
    h('h3', null, 'Not medical advice'),
    h('p', null, 'Nothing here can tell you about your own health. For that, talk to a doctor or a genetic counsellor.'),
    h('h3', null, 'Where it comes from'),
    h('ul', { class: 'sources' },
      src('GRCh38 reference genome', 'https://www.ncbi.nlm.nih.gov/grc/human', 'Letters and positions, served by the UCSC Genome Browser'),
      src('UCSC Genome Browser', 'https://genome.ucsc.edu/', 'Chromosome bands'),
      src('NCBI RefSeq and MANE, release 1.5', 'https://www.ncbi.nlm.nih.gov/refseq/MANE/', 'Where genes start, stop and splice'),
      src('GWAS Catalog, December 8, 2026', 'https://www.ebi.ac.uk/gwas/', 'Links between variants and traits, from NHGRI and EMBL-EBI'),
      src('ClinVar, December 28, 2026', 'https://www.ncbi.nlm.nih.gov/clinvar/', 'Variants and diseases, reported by labs'),
      src('MedlinePlus Genetics', 'https://medlineplus.gov/genetics/', 'Plain-language gene summaries'),
      src('NCBI Gene', 'https://www.ncbi.nlm.nih.gov/gene', 'Gene names and summaries'),
      src('gnomAD v3.1.2, HGDP and 1000 Genomes', 'https://gnomad.broadinstitute.org/downloads#v3-hgdp-1kg', 'Allele frequencies for the 76 sampled peoples, from the Human Genome Diversity Project and the 1000 Genomes Project'),
      src('Natural Earth', 'https://www.naturalearthdata.com/', 'The coastlines on the map')));
  el.addEventListener('click', (e) => { if (e.target === el) el.close(); });
  return { el, open: () => el.showModal() };
}
