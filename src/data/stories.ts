import type { Story } from '../types';

// Letters are on the forward strand of GRCh38 and were checked against the genome (scripts/check_data.mjs).
// Every claim below comes from a page listed in that story's `sources`. Percentages appear only where a paper
// reports outcomes by genotype and says who was studied.
const pmc = (id: string) => `https://pmc.ncbi.nlm.nih.gov/articles/${id}/`;
const medline = (path: string) => `https://medlineplus.gov/genetics/${path}/`;

export const stories: Story[] = [
  {
    id: 'eyes', title: 'Eye color', rsid: 'rs12913832', chrom: '15', pos: 28120472, ref: 'A', alt: 'G', gene: 'HERC2', affects: 'OCA2',
    hook: 'One letter does most of the work of making eyes blue.',
    explain: 'Eyes look brown when the iris holds a lot of a pigment called melanin, and blue when it holds little. This letter sits inside a gene called HERC2, but it works as a dimmer switch for the gene next door, OCA2, which helps make that pigment. Swap A for G on both copies and the dimmer turns down.',
    outcomes: [
      { label: 'Usually brown', detail: 'Both dimmers are up, so the iris gets plenty of pigment. In a study of 3,168 people in Queensland, Australia, mostly of northern European descent, 173 had this pair and 85% of them had brown eyes.',
        odds: [{ label: 'Brown', pct: 85 }, { label: 'Green or hazel', pct: 13.9 }, { label: 'Blue or gray', pct: 1.2 }] },
      { label: 'Often brown, sometimes green or hazel', detail: 'One dimmer is up and one is down. This is the hardest pair to guess: in the same Australian study, 1,063 people had it and their eyes came in every color.',
        odds: [{ label: 'Brown', pct: 55.5 }, { label: 'Green or hazel', pct: 37.5 }, { label: 'Blue or gray', pct: 7 }] },
      { label: 'Mostly blue', detail: 'Both dimmers are down, so there is little pigment. In the same Australian study, 1,932 people had this pair. Most had blue or gray eyes, and only 14 had brown.',
        odds: [{ label: 'Brown', pct: 0.7 }, { label: 'Green or hazel', pct: 27.1 }, { label: 'Blue or gray', pct: 72.2 }] },
    ],
    caveat: 'The percentages come from people of mostly northern European descent and will not fit everyone. Several other genes nudge eye color too, which is why two blue-eyed parents can, now and then, have a brown-eyed child.',
    sources: [
      { label: 'Sturm and colleagues, 2008 (percentages added up from Table 4)', url: pmc('PMC2427173') },
      { label: 'MedlinePlus Genetics: is eye color determined by genetics?', url: medline('understanding/traits/eyecolor') },
    ],
  },
  {
    id: 'milk', title: 'Milk as a grown-up', rsid: 'rs4988235', chrom: '2', pos: 135851076, ref: 'G', alt: 'A', gene: 'MCM6', affects: 'LCT',
    hook: 'Why some adults can drink milk and others regret it.',
    explain: 'Babies make lactase, an enzyme that breaks down the sugar in milk. In most people it fades after infancy. This letter sits inside a gene called MCM6, in a stretch that acts as a switch for the lactase gene, LCT, and the A version keeps the switch on.',
    outcomes: [
      { label: 'Lactase usually fades', detail: 'This is the most common pattern worldwide: about 65% of people digest milk sugar less well after infancy. Milk may bring bloating, gas or cramps, though many people manage small amounts, and cheese or yogurt is often fine.' },
      { label: 'Lactase usually stays on', detail: 'One A is enough. The gut keeps making lactase into adult life, so milk is usually no trouble.' },
      { label: 'Lactase usually stays on', detail: 'Both copies keep the switch on. For drinking milk, two copies work much like one.' },
    ],
    caveat: 'This is the version most common in people of European descent. Several groups in Africa keep their lactase thanks to different letters nearby, so two G copies here do not always mean trouble with milk.',
    sources: [
      { label: 'MedlinePlus Genetics: lactose intolerance', url: medline('condition/lactose-intolerance') },
      { label: 'MedlinePlus Genetics: the MCM6 gene', url: medline('gene/mcm6') },
      { label: 'Study of this letter in Finnish and British groups', url: pmc('PMC2830824') },
      { label: 'Lactase persistence letters found in Africa', url: pmc('PMC2672153') },
    ],
  },
  {
    id: 'sickle', title: 'Sickle cell', rsid: 'rs334', chrom: '11', pos: 5227002, ref: 'T', alt: 'A', gene: 'HBB', affects: 'HBB',
    hook: 'One changed letter can alter the shape of red blood cells.',
    explain: 'The HBB gene holds part of the recipe for hemoglobin, which carries oxygen in red blood cells. This one letter swaps a single building block of the protein. The changed hemoglobin can stick together in long, stiff rods that bend round cells into a sickle, or crescent, shape.',
    outcomes: [
      { label: 'Typical hemoglobin here', detail: 'Neither copy carries the sickle version, so this letter does not change the cells.' },
      { label: 'Sickle cell trait', detail: 'One copy of each. Most people with the trait have no symptoms, though rare problems can appear under extreme strain, such as severe dehydration or high altitude. Studies show it also protects against serious malaria, which helps explain why it is more common in families from places where malaria is widespread.' },
      { label: 'Sickle cell disease', detail: 'Two copies cause sickle cell anemia, a serious lifelong condition. Bent cells break down early and can block small blood vessels, which can bring tiredness, infections, episodes of severe pain and damage to organs. How it affects people varies widely.' },
    ],
    caveat: 'Sickle cell disease can also come from one sickle copy paired with a different HBB change. This page is not medical advice. A simple blood test can show whether someone carries the trait, and a doctor or genetic counsellor can talk it through.',
    sources: [
      { label: 'MedlinePlus Genetics: sickle cell disease', url: medline('condition/sickle-cell-disease') },
      { label: 'MedlinePlus Genetics: the HBB gene', url: medline('gene/hbb') },
      { label: 'NHLBI: sickle cell disease causes', url: 'https://www.nhlbi.nih.gov/health/sickle-cell-disease/causes' },
      { label: 'CDC: what is sickle cell trait?', url: 'https://www.cdc.gov/sickle-cell/sickle-cell-trait/' },
    ],
  },
  {
    id: 'hair', title: 'Red hair', rsid: 'rs1805007', chrom: '16', pos: 89919709, ref: 'C', alt: 'T', gene: 'MC1R', affects: 'MC1R',
    hook: 'Red hair can skip generations, waiting for a second copy.',
    explain: 'Hair gets its color from two pigments: a dark one and a red one. The MC1R gene tells the cells that make them to go for dark. The T version of this letter weakens that signal, so more of the red pigment is made.',
    outcomes: [
      { label: 'No push towards red here', detail: 'This letter leaves the dark pigment signal alone. Red hair is still possible, because MC1R has other letters that do the same job.' },
      { label: 'Usually not red', detail: 'One working copy is mostly enough to keep hair from turning red. People with one T are a little more likely to have fair skin or lighter hair, and they can pass the T on.' },
      { label: 'Very often red', detail: 'With both copies weakened, most people have red hair, usually with fair skin that burns easily. Not everyone does: some have blond or brown hair.' },
    ],
    caveat: 'Red hair often comes from two different MC1R changes, one from each parent, so looking at this letter alone misses many redheads. Other genes also play a part.',
    sources: [
      { label: 'MedlinePlus Genetics: the MC1R gene', url: medline('gene/mc1r') },
      { label: 'MC1R and hair and skin color, a review with figures for each version', url: pmc('PMC3095693') },
      { label: 'Hair color in UK Biobank, 2018', url: pmc('PMC6288091') },
    ],
  },
  {
    id: 'earwax', title: 'Earwax type', rsid: 'rs17822931', chrom: '16', pos: 48224287, ref: 'C', alt: 'T', gene: 'ABCC11', affects: 'ABCC11',
    hook: 'Yes, there is a letter for earwax.',
    explain: 'Earwax comes in two kinds: wet and sticky, or dry and flaky. ABCC11 makes a tiny pump that moves substances out of cells, and this letter changes one building block of it. With two T copies, earwax turns out dry.',
    outcomes: [
      { label: 'Wet earwax', detail: 'The sticky kind. In a group of 562 people in Japan, all 23 with this pair had wet earwax.', odds: [{ label: 'Wet', pct: 100 }, { label: 'Dry', pct: 0 }] },
      { label: 'Wet earwax', detail: 'One C is enough for wet earwax. In the same group in Japan, all 277 people with one of each had the wet kind.', odds: [{ label: 'Wet', pct: 100 }, { label: 'Dry', pct: 0 }] },
      { label: 'Dry earwax', detail: 'The flaky kind. In the same group in Japan, all 262 people with this pair had dry earwax. It is most common in northern and eastern Asia, and close to universal in some groups there.', odds: [{ label: 'Wet', pct: 0 }, { label: 'Dry', pct: 100 }] },
    ],
    caveat: 'This is one of the rare traits where a single letter decides nearly everything. A clean 100% in a few hundred people is still not a promise for every person. The same letter is linked to underarm scent glands: people with two T copies tend to have fewer and smaller ones.',
    sources: [
      { label: 'ABCC11 and the glands behind earwax, with counts from Japan (Table 3)', url: pmc('PMC3539816') },
      { label: 'NCBI Bookshelf: the ABCC11 gene', url: 'https://www.ncbi.nlm.nih.gov/books/NBK2333/' },
    ],
  },
  {
    id: 'flush', title: 'The alcohol flush', rsid: 'rs671', chrom: '12', pos: 111803962, ref: 'G', alt: 'A', gene: 'ALDH2', affects: 'ALDH2',
    hook: 'Why one drink turns some faces pink.',
    explain: 'Your body turns alcohol into acetaldehyde, which is toxic, and then the ALDH2 enzyme clears it away. The A version of this letter makes an enzyme that barely works. Acetaldehyde builds up, and the face flushes.',
    outcomes: [
      { label: 'Clears it quickly', detail: 'The enzyme works as usual, so this letter does not cause flushing.' },
      { label: 'Often flushes', detail: 'One A cuts the enzyme’s work by far more than half. Drinking often brings flushing, though some people get used to it, and that matters: with one A, drinking is linked to a higher risk of cancer of the food pipe (oesophagus), most of all in heavy drinkers.' },
      { label: 'Strong reaction', detail: 'The enzyme has no detectable activity. Drinking feels so unpleasant that people with two A copies usually cannot drink much at all.' },
    ],
    caveat: 'This letter is mostly found in people of East Asian descent, where roughly 36% flush after drinking. This is not medical advice.',
    sources: [
      { label: 'Brooks and colleagues, 2009: the flush and oesophageal cancer', url: pmc('PMC2659709') },
      { label: 'Study of ALDH2 activity and acetaldehyde by genotype', url: pmc('PMC4376259') },
    ],
  },
  {
    id: 'bitter', title: 'Bitter taste', rsid: 'rs713598', chrom: '7', pos: 141973545, ref: 'C', alt: 'G', gene: 'TAS2R38', affects: 'TAS2R38',
    hook: 'Some tongues pick up a bitterness that others miss.',
    explain: 'TAS2R38 builds a sensor on your tongue for certain bitter chemicals. This letter changes one building block of the sensor. The G version catches the bitterness well, and the C version mostly lets it slip by.',
    outcomes: [
      { label: 'Often barely bitter', detail: 'Both copies build the less sensitive sensor. In a study of 84 adults in Connecticut, USA, mostly of European descent, 26 had this type. Over half found a bitter test chemical (PROP) no more than moderately bitter.',
        odds: [{ label: 'Weak or moderate', pct: 57.7 }, { label: 'Strong', pct: 34.6 }, { label: 'Very strong', pct: 7.7 }] },
      { label: 'Usually tastes bitter', detail: 'One sensitive sensor is enough for most people. In the same small US study, 37 adults had this type, and most called the test chemical strongly bitter or more.',
        odds: [{ label: 'Weak or moderate', pct: 13.5 }, { label: 'Strong', pct: 62.2 }, { label: 'Very strong', pct: 24.3 }] },
      { label: 'Bitter, often very strong', detail: 'Both copies build the sensitive sensor. In the same small US study, 21 adults had this type, and nearly half found the test chemical very strongly bitter.',
        odds: [{ label: 'Weak or moderate', pct: 4.8 }, { label: 'Strong', pct: 47.6 }, { label: 'Very strong', pct: 47.6 }] },
    ],
    caveat: 'The study was small, and it grouped people by three letters in this gene that usually travel together; this is one of the three. Other genes and plain habit shape taste too, so this will not tell you whether you like sprouts.',
    sources: [
      { label: 'Duffy and colleagues, 2004: PROP bitterness by TAS2R38 type (Table 2)', url: pmc('PMC1397913') },
      { label: 'TAS2R38 types and bitter taste in 980 people', url: pmc('PMC3020389') },
    ],
  },
];
