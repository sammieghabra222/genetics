# Data

Everything in `public/data/` is made by `scripts/build_data.py` from public databases. All positions are GRCh38, 1-based, inclusive.
This build: 29 December 2026.

## Sources

| Source | Used for | File date | Reuse |
|---|---|---|---|
| UCSC hg38 `cytoBand` | bands, centromeres, lengths | 29 Oct 2022 | free to use, credit UCSC Genome Browser |
| UCSC hg38 `ncbiRefSeqSelect`, `ncbiRefSeqCurated` | gene and exon positions | 13 Aug 2025 | from NCBI RefSeq, public domain |
| UCSC `hg38.2bit` | letters, read live by the browser; reference checks in the build | 30 Apr 2015 | GRC reference assembly, public |
| NCBI Gene `gene_info`, `gene_summary`, `gene2pubmed` | names, aliases, fallback summaries, fame score | 29 Dec 2026 | public domain |
| MANE v1.5 | which transcript represents a gene | 4 Dec 2025 | NCBI and EMBL-EBI, free to use |
| ClinVar `variant_summary` | disease and drug response variants | 28 Dec 2026 | public domain, credit ClinVar; not for diagnosis |
| GWAS Catalog, all associations with ontology terms, and trait mappings | trait variants | 8 Dec 2026 release | EMBL-EBI terms of use, credit the NHGRI-EBI GWAS Catalog |
| MedlinePlus Genetics `ghr-summaries.xml` | plain summaries of genes and conditions | 29 Dec 2026 | public domain. "Courtesy of MedlinePlus from the National Library of Medicine" |
| NCBI MedGen `MGCONSO`, `MGDEF` | synonyms; short definitions from MONDO, Orphanet, NCI, MeSH and HPO only | 29 Dec 2026 | credit each source; MONDO and Orphanet are CC BY 4.0. GeneReviews and OMIM text is left out |
| dbSNP common variants, build 151 | ref and alt letters for GWAS variants | 23 Apr 2018 | public domain |
| gnomAD v3.1.2 HGDP + 1000 Genomes | allele frequency per sampled population, for the neighbours map | 3.1.2 release | free to use, credit gnomAD, HGDP and the 1000 Genomes Project |
| Natural Earth 1:110m land, via `world-atlas` | the coastlines on the map | — | public domain |

Story text and its percentages come from the papers listed in each story in `src/data/stories.ts`.

## The neighbours map

`public/data/peoples.json` and `public/data/peoples-freq.bin` are made by `scripts/grab_peoples.py`
and `scripts/build_peoples.py`, from the gnomAD HGDP + 1000 Genomes release.

- **Who.** 76 sampled populations: 52 from the Human Genome Diversity Project, 24 from the 1000 Genomes
  Project. Two more, the HGDP Colombian and Lahu samples, are dropped because fewer than six people in
  them survived gnomAD's quality filters. Names, coordinates, sample sizes and regions come from the
  release's own sample metadata, not from us. The display names and the search words are in
  `scripts/peoples_meta.py`, as is the list of things people may type that nothing here answers to.
- **Which variants.** 15,185 biallelic single-letter variants, drawn at random offsets across chromosomes
  1 to 22. A variant is kept only where every population was read to at least 60% of its usual depth, and
  where the commonest and rarest populations differ by at least 10 points, so the file is not mostly
  variants that say nothing. Half the slots go to the widest-spread variants and half to a random draw of
  the rest, so the shipped sample still shows how little the typical variant moves.
- **Distance** is Hudson's Fst as a ratio of averages (Bhatia et al. 2013), which is the estimator that
  does not blow up when a sample is small. Everything else the page shows, including which variants two
  peoples differ at most, is worked out in the browser from the frequency table.
- **`peoples-freq.bin`** is one byte per population per variant, row-major, population order as in
  `pops`: the alternate allele's frequency times 254, rounded.
- **Limits.** Most of the world was never sampled. Sample sizes run from 6 people to 179, so the small
  ones are noisy. These are populations sampled at a place, not races and not religions; the map says so
  rather than inventing a pin for a word with no sample behind it.

## Rebuild

About 4 GB of raw files and 3 minutes. Keep the raw folder outside the repo.

```
python3 -I scripts/build_data.py --raw /path/to/raw --download   # fetches what is missing
node scripts/check_data.mjs                                      # add --offline to skip the network checks
```

Python's standard library is enough. Delete a raw file to fetch a newer copy. The check covers story letters, exon bounds,
start codons, the browser sequence reader, every trait file and about 60 searches.

## How it is put together

- **Genes.** Protein-coding genes on chromosomes 1 to 22, X and Y, plus named non-coding RNA genes. Each gene is drawn as one transcript: MANE Select, else RefSeq Select, else the longest curated one. `score` comes from how many papers mention the gene.
- **Traits.** One entry per GWAS Catalog ontology term or ClinVar condition. Terms with the same plain name are joined. The two sources are joined when they share a MONDO id or a name (ignoring case, punctuation, word order and UK or US spelling), or through the short `SAME` list in the script.
- **ClinVar rows kept:** pathogenic, likely pathogenic, risk, association, drug response, protective and "affects". Labels such as "not provided", "not specified", "See cases", "12 conditions", "Inborn genetic diseases" and "Cardiovascular phenotype" are dropped.
- **`links`** counts distinct variants before any cap. The files list at most 110 per trait, strongest first, and spread across genes. Conditions tied to very few genes show about 12 to 20.
- **`strength`** is for drawing only. For GWAS it follows the p-value on a log scale. For ClinVar it follows the review status and number of submitters. The two are not comparable, and neither is the size of an effect.
- **"A x B interaction" studies** are credited to A. A study of cholesterol by sleep length is not evidence about sleep.
- **Ref and alt** are on the forward strand. Studies can report the opposite strand, so GWAS letters are filled only where dbSNP or ClinVar lists them at that position and the genome agrees. Otherwise `alt` is empty.

## Known limits

- GWAS variants with no GRCh38 position in the catalog are counted in `links` but have no pin. 1,415 traits have none at all.
- ClinVar gives one overall verdict per variant. When a variant lists several conditions, the verdict may rest mainly on one of them.
- ClinVar `links` measure how much a condition is tested as well as how genetic it is.
- GWAS participants are mostly of European ancestry. Links are statistical and usually do not show which letter or gene is the cause.
- Associations between p = 5e-8 and 1e-5 are included and marked "suggestive, not firm".
- `gene` is the gene the position falls inside, which is often not the gene it affects. Between genes it is empty.
- Genes shared by X and Y are shown on X only. The mitochondrial genome and alternate contigs are left out.
- About 80% of traits have no written description, mostly blood proteins, metabolites and rare subtypes.
- For large deletions and duplications the pin marks the start.

## Letters

`sequence()` first uses `seq-local.json`, 6 kb around each story letter, so stories work offline. Beyond that it reads 64 kB blocks of
`hg38.2bit` from `hgdownload.soe.ucsc.edu` with Range requests. If that fails it returns `N` and tries again on the next call after 4 seconds.
To inline data in a single file, set `globalThis.__UNRAVEL_DATA__ = { 'genes.json': …, 'traits/12.json': … }` before `createStore()`.
