#!/usr/bin/env python3
"""Build Unravel's static data files from public genome databases. Standard library only.

    python3 -I scripts/build_data.py --raw /path/to/raw [--out public/data] [--download]

Raw files stay outside the repo. Sources, versions and known limits: docs/DATA.md.
Everything written is GRCh38, 1-based, inclusive.
"""
import argparse, bisect, collections, csv, gzip, html, json, math, os, re, shutil, struct, subprocess, sys, zipfile
import xml.etree.ElementTree as ET

UCSC = 'https://hgdownload.soe.ucsc.edu/goldenPath/hg38/'
NCBI = 'https://ftp.ncbi.nlm.nih.gov/'
GWAS = 'https://ftp.ebi.ac.uk/pub/databases/gwas/releases/latest/'
FILES = {
    'cytoBand.txt.gz': UCSC + 'database/cytoBand.txt.gz',
    'ncbiRefSeqSelect.txt.gz': UCSC + 'database/ncbiRefSeqSelect.txt.gz',
    'ncbiRefSeqCurated.txt.gz': UCSC + 'database/ncbiRefSeqCurated.txt.gz',
    'hg38.2bit': UCSC + 'bigZips/hg38.2bit',
    'Homo_sapiens.gene_info.gz': NCBI + 'gene/DATA/GENE_INFO/Mammalia/Homo_sapiens.gene_info.gz',
    'gene_summary.gz': NCBI + 'gene/DATA/gene_summary.gz',
    'gene2pubmed.gz': NCBI + 'gene/DATA/gene2pubmed.gz',
    'MANE.GRCh38.v1.5.summary.txt.gz': NCBI + 'refseq/MANE/MANE_human/release_1.5/MANE.GRCh38.v1.5.summary.txt.gz',
    'variant_summary.txt.gz': NCBI + 'pub/clinvar/tab_delimited/variant_summary.txt.gz',
    'MGCONSO.RRF.gz': NCBI + 'pub/medgen/MGCONSO.RRF.gz',
    'MGDEF.RRF.gz': NCBI + 'pub/medgen/MGDEF.RRF.gz',
    '00-common_all.vcf.gz': NCBI + 'snp/organisms/human_9606/VCF/00-common_all.vcf.gz',
    'gwas.zip': GWAS + 'gwas-catalog-associations_ontology-annotated-full.zip',
    'gwas-efo-trait-mappings.tsv': GWAS + 'gwas-efo-trait-mappings.tsv',
    'ghr-summaries.xml': 'https://medlineplus.gov/download/ghr-summaries.xml',
}
CHROMS = [str(i) for i in range(1, 23)] + ['X', 'Y']
CSET = set(CHROMS)
SHARDS, CAP, GENE_TRAITS = 64, 110, 40  # the contract allows up to 150 pins; 110 keeps shards near 1.5 MB
COMP = str.maketrans('ACGT', 'TGCA')
csv.field_size_limit(1 << 30)


def log(*a): print(*a, file=sys.stderr, flush=True)


def shard_of(s):
    """Same as shardOf() in src/types.ts (FNV-1a over UTF-16 units; ids are ASCII)."""
    h = 2166136261
    for ch in s: h = ((h ^ ord(ch)) * 16777619) & 0xffffffff
    return h % SHARDS


def dump(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f: json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))


def sentences(text, limit):
    """Whole leading sentences, up to about `limit` characters."""
    text = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', text))).strip()
    out = ''
    for s in re.split(r'(?<=[a-z0-9)\]"%][.!?]) (?=[A-Z0-9])', text):
        if out and len(out) + len(s) + 1 > limit: break
        out = (out + ' ' + s).strip()
    if len(out) > limit * 1.7: out = out[:limit].rsplit(' ', 1)[0] + '…'
    return out


# ---------------------------------------------------------------- sequence

class TwoBit:
    def __init__(self, path):
        self.f = open(path, 'rb'); f = self.f
        sig, _, n, _ = struct.unpack('<4I', f.read(16)); assert sig == 0x1A412743
        self.off, self.hdr = {}, {}
        for _ in range(n):
            name = f.read(f.read(1)[0]).decode(); self.off[name] = struct.unpack('<I', f.read(4))[0]

    def header(self, c):
        if c not in self.hdr:
            f = self.f; f.seek(self.off['chr' + c])
            size, nb = struct.unpack('<2I', f.read(8))
            st = struct.unpack(f'<{nb}I', f.read(4 * nb)); sz = struct.unpack(f'<{nb}I', f.read(4 * nb))
            mb = struct.unpack('<I', f.read(4))[0]; f.seek(8 * mb + 4, 1)
            self.hdr[c] = (size, st, sz, f.tell())
        return self.hdr[c]

    def get(self, c, start, end):
        size, st, sz, off = self.header(c)
        a, b = max(0, start - 1), min(size, end)
        if b <= a: return ''
        self.f.seek(off + a // 4); raw = self.f.read((b - 1) // 4 - a // 4 + 1)
        s = [('TCAG'[(raw[(i // 4) - a // 4] >> (6 - 2 * (i % 4))) & 3]) for i in range(a, b)]
        for i in range(max(0, bisect.bisect_right(st, a) - 1), len(st)):
            if st[i] >= b: break
            for j in range(max(a, st[i]), min(b, st[i] + sz[i])): s[j - a] = 'N'
        return ''.join(s)


# ---------------------------------------------------------------- names

def norm(s):
    """Key for deciding that two names are the same thing: case, punctuation, possessives, UK/US spelling, word order."""
    s = s.lower().replace('’', "'")
    s = re.sub(r"'s\b|s'(?=\s)", '', s)
    s = re.sub(r'\((disease|disorder|finding|human)\)', '', s)
    for a, b in (('tumour', 'tumor'), ('anaemia', 'anemia'), ('leukaemia', 'leukemia'), ('oedema', 'edema'), ('haem', 'hem'),
                 ('colour', 'color'), ('oesoph', 'esoph'), ('coeliac', 'celiac'), ('disorder', 'disease'), (' mellitus', ''),
                 ('syndromes', 'syndrome'), ('diseases', 'disease')): s = s.replace(a, b)
    roman = {'i': '1', 'ii': '2', 'iii': '3', 'iv': '4', 'v': '5', 'vi': '6', 'vii': '7'}
    w = [roman.get(x, x) for x in re.findall(r'[a-z0-9]+', s)]
    return ' '.join(sorted(x for x in w if x not in ('of', 'the', 'and', 'to', 'in', 'with', 'type')))


US = [(r'aemi', 'emi'), (r'([Hh])aem(?!ophilus)', r'\1em'), (r'([Tt])umour', r'\1umor'), (r'([Cc])olour', r'\1olor'), (r'\b([Oo])edema', r'edema'),
      (r'\b([Oo])esoph', r'esoph'), (r'([Cc])oeliac', r'\1eliac'), (r'([Bb])ehaviour', r'\1ehavior')]


def sentence_case(s):
    for a, b in US: s = re.sub(a, b, s)
    s = re.sub(r'\s+', ' ', s).strip(' ,;')
    letters = [c for c in s if c.isalpha()]
    if len(letters) > 12 and sum(c.isupper() for c in letters) > .8 * len(letters): s = s.lower()
    if len(s) > 1 and s[0].islower() and not s[1].isupper(): s = s[0].upper() + s[1:]
    return s


# Plain names for the traits people look for most. Everything else goes through trait_name()'s rules.
PLAIN = {
    'body height': 'Height', 'body weight': 'Body weight', 'BMI-adjusted waist-hip ratio': 'Waist-to-hip ratio (adjusted for BMI)',
    'bone tissue density': 'Bone density', 'heel bone mineral density': 'Heel bone density',
    'high density lipoprotein cholesterol measurement': 'HDL cholesterol', 'low density lipoprotein cholesterol measurement': 'LDL cholesterol',
    'triglyceride measurement': 'Triglycerides (blood fats)', 'total cholesterol measurement': 'Total cholesterol',
    'type 2 diabetes mellitus': 'Type 2 diabetes', 'type 1 diabetes mellitus': 'Type 1 diabetes', 'glomerular filtration rate': 'Kidney filtration rate',
    'erythrocyte count': 'Red blood cell count', 'leukocyte quantity': 'White blood cell count', 'erythrocyte volume': 'Red blood cell size',
    'HbA1c measurement': 'Long-term blood sugar (HbA1c)', 'glucose measurement': 'Blood sugar (glucose)', 'fasting blood glucose measurement': 'Fasting blood sugar',
    'coronary artery disorder': 'Coronary artery disease', 'androgenetic alopecia': 'Pattern baldness',
    'chronotype measurement': 'Morning or evening person (chronotype)', 'sleep duration trait': 'Sleep duration', 'intelligence': 'Intelligence test scores',
    'electrocardiography': 'Heart rhythm trace (ECG)', 'pulse pressure measurement': 'Pulse pressure', 'urate measurement': 'Uric acid level',
    'forced expiratory volume': 'Lung capacity (FEV1)', 'FEV/FVC ratio': 'Lung function (FEV1/FVC ratio)', 'vital capacity': 'Lung volume (vital capacity)',
    'major depressive disorder': 'Depression (major depressive disorder)', 'unipolar depression': 'Depression (major depressive disorder)',
    'coffee consumption measurement': 'Coffee drinking', 'coffee consumption': 'Coffee drinking', 'cups of coffee per day measurement': 'Coffee drinking',
    'eye color': 'Eye color', 'eye colour measurement': 'Eye color', 'hair color': 'Hair color', 'strand of hair color': 'Hair color',
    'hair colour measurement': 'Hair color', 'hair color measurement': 'Hair color', 'skin pigmentation': 'Skin color', 'skin pigmentation measurement': 'Skin color',
    'balding measurement': 'Pattern baldness', 'self reported educational attainment': 'Educational attainment',
    'blood glucose amount': 'Blood sugar (glucose)', 'uric acid measurement': 'Uric acid level', 'chromosome, telomeric region length': 'Telomere length',
    'telomere length': 'Telomere length', 'hematological measurement': 'Blood cell measures (mixed)', 'protein measurement': 'Blood protein levels (mixed)',
    'blood protein amount': 'Blood protein levels (mixed)', 'amount of metabolite in blood': 'Blood metabolite levels (mixed)',
    'metabolite measurement': 'Blood metabolite levels (mixed)', 'amount of metabolite in blood serum': 'Blood metabolite levels (mixed)',
    'lipid measurement': 'Blood fats (mixed)', 'health trait': 'General health', 'health measurement': 'General health', 'neuroimaging measurement': 'Brain scan measures',
    'brain attribute': 'Brain structure', 'brain measurement': 'Brain structure', 'mitochondrial DNA measurement': 'Mitochondrial DNA amount',
    'cerebral cortex area attribute': 'Brain surface area', 'complex trait': 'Combined traits (mixed)', 'size': 'Size (mixed)', 'aortic measurement': 'Aorta size',
    'cardiovascular measurement': 'Heart and blood vessel measures (mixed)', 'eye measurement': 'Eye measures (mixed)', 'anthropometric measurement': 'Body measurements (mixed)',
    'sensory perception of bitter taste': 'Bitter taste', 'sensory perception of sweet taste': 'Sweet taste', 'base metabolic rate': 'Resting metabolism (basal metabolic rate)',
    'lobe attachment': 'Earlobe attachment', 'strand of hair shape': 'Hair shape (curly or straight)', 'life span determination trait': 'Lifespan', 'life span trait': 'Lifespan',
    'alcohol consumption characteristic': 'Alcohol drinking', 'alcohol drinking': 'Alcohol drinking', 'daytime rest measurement': 'Daytime napping', 'trait in response to ethanol': 'Response to alcohol',
    'response to ethanol': 'Response to alcohol', 'atrial fibrillation': 'Atrial fibrillation (irregular heartbeat)', 'risk-taking behaviour': 'Risk taking',
    'gut microbiome measurement': 'Gut microbes (microbiome)', 'myocardial infarction': 'Heart attack (myocardial infarction)', 'refractive error measurement': 'Glasses prescription (refractive error)',
    'stroke': 'Stroke', 'wellbeing measurement': 'Wellbeing', 'eczematoid dermatitis': 'Eczema', 'wet earwax': 'Earwax type',
    'myopia': 'Short sight (myopia)', 'sunburn': 'Sunburn', 'suntan': 'Tanning', 'amount of cystatin-C (human) in blood': 'Cystatin C', 'cystatin C measurement': 'Cystatin C', 'tea consumption measurement': 'Tea drinking',
    'alcohol consumption measurement': 'Alcohol drinking amount', 'handedness': 'Handedness (left or right)',
}
# Clinical names for the same everyday thing, joined under one name in both sources.
SAME = {norm(a): b for b, xs in {
    'Breast cancer': ['breast cancer', 'breast carcinoma', 'carcinoma of breast', 'malignant neoplasm of breast'],
    'Prostate cancer': ['prostate cancer', 'prostate carcinoma', 'carcinoma of prostate', 'malignant tumor of prostate', 'malignant neoplasm of prostate'],
    'Lung cancer': ['lung cancer', 'lung carcinoma', 'carcinoma of lung', 'malignant neoplasm of lung', 'malignant tumor of lung'],
    'Ovarian cancer': ['ovarian cancer', 'ovarian carcinoma', 'carcinoma of ovary', 'malignant tumor of ovary', 'ovarian neoplasm'],
    'Colorectal cancer': ['colorectal cancer', 'colorectal carcinoma', 'carcinoma of colon and rectum'],
    'Pancreatic cancer': ['pancreatic cancer', 'pancreatic carcinoma', 'carcinoma of pancreas', 'malignant tumor of pancreas'],
    'Stomach cancer': ['gastric cancer', 'gastric carcinoma', 'stomach cancer', 'malignant tumor of stomach'],
    'Bladder cancer': ['bladder cancer', 'urinary bladder carcinoma', 'bladder carcinoma', 'malignant tumor of urinary bladder'],
    'Sickle cell disease': ['sickle cell disease', 'sickle cell anemia', 'hb ss disease', 'sickle cell-hemoglobin ss disease'],
    'Familial breast cancer': ['familial cancer of breast', 'hereditary breast cancer'],
    'Alzheimer’s disease': ['alzheimer disease', 'alzheimers disease'], 'Parkinson’s disease': ['parkinson disease', 'idiopathic parkinsonism', 'idiopathic parkinson disease'],
    'Crohn’s disease': ['crohn disease'], 'Huntington’s disease': ['huntington disease'], 'Celiac disease': ['celiac disease'],
    'ADHD (attention deficit hyperactivity disorder)': ['attention deficit hyperactivity disorder', 'attention deficit-hyperactivity disorder'],
    'Depression (major depressive disorder)': ['major depressive disorder', 'unipolar depression'],
    'Coronary artery disease': ['coronary artery disorder', 'coronary artery disease', 'coronary heart disease'],
    'Heart attack (myocardial infarction)': ['myocardial infarction', 'acute myocardial infarction'],
    'Earwax type (wet or dry)': ['apocrine gland secretion, variation in'], 'Alcohol flush reaction': ['alcohol sensitivity, acute'],
    'Ability to taste bitter PTC': ['phenylthiocarbamide tasting', 'thiourea tasting'], 'Lactase persistence (digesting milk as an adult)': ['lactase persistence', 'nonpersistence of intestinal lactase'],
    'Glasses prescription (refractive error)': ['refractive error', 'refractive error measurement'], 'Short sight (myopia)': ['myopia'],
    'Red hair and fair skin': ['skin/hair/eye pigmentation, variation in, 2', 'skin/hair/eye pigmentation 2, red hair/fair skin'],
    'Phenylketonuria (PKU)': ['phenylketonuria'], 'Motor neurone disease (ALS)': ['amyotrophic lateral sclerosis'],
}.items() for a in xs}

DESCR = {
    'body height': 'How tall someone is. Thousands of letters each nudge height by a tiny amount, usually a millimeter or less, and childhood food and health matter too.',
    'body mass index': 'Weight relative to height. Many genes each have a small effect, alongside food, activity, sleep and surroundings.',
    'eye color': 'The color of the iris, set mainly by how much of the pigment melanin it holds.',
    'hair color': 'Set by how much melanin, and which kind, ends up in the hair.',
    'freckles': 'Small spots of concentrated pigment in the skin, more common in people whose skin is light and burns easily.',
    'androgenetic alopecia': 'The common, gradual hair loss that runs in families, affecting men more often than women.',
    'chronotype measurement': 'Whether someone naturally feels most awake early or late in the day.',
    'sleep duration trait': 'How long people usually sleep.',
    'handedness': 'Which hand someone prefers. Genes explain only a small part of it.',
    'coffee consumption measurement': 'How much coffee people say they drink. Several of the linked genes help the body break down caffeine.',
    'high density lipoprotein cholesterol measurement': 'One of the particles that carries cholesterol in the blood, often called "good" cholesterol.',
    'low density lipoprotein cholesterol measurement': 'One of the particles that carries cholesterol in the blood, often called "bad" cholesterol because high levels raise the risk of heart disease.',
    'triglyceride measurement': 'The main type of fat carried in the blood.',
    'bone tissue density': 'How much mineral is packed into bone. Lower density means bones break more easily.',
    'systolic blood pressure': 'The top number in a blood pressure reading: the pressure as the heart beats.',
    'diastolic blood pressure': 'The bottom number in a blood pressure reading: the pressure between heartbeats.',
    'educational attainment': 'Years of schooling. Links here are tiny and tangled up with family, money and place. They say little about any one person.',
    'intelligence': 'Scores on thinking tests. Each linked letter has a tiny effect, and upbringing, schooling and health matter too.',
}


def trait_name(t):
    if t in PLAIN: return PLAIN[t]
    if norm(t) in SAME: return SAME[norm(t)]
    if re.match(r'^X-\d+( |$)', t): return 'Unidentified metabolite ' + t.split(' ')[0]
    s = t.replace(' (human)', '')
    s = re.sub(r'^amount of (.+?) in blood(?: serum)?$', r'\1 in blood', s)
    s = re.sub(r'^amount of ', '', s) if s != t.replace(' (human)', '') else re.sub(r'^amount of (.+)$', r'\1 level', s)
    s = re.sub(r'^blood (.+) amount$', r'\1 in blood', s)
    s = re.sub(r' amount$', ' level', s)
    s = re.sub(r'^trait in response to ', 'Response to ', s)
    s = re.sub(r' measurement$', '', s)
    s = re.sub(r' trait$', '', s)
    return sentence_case(s)


DROP = re.compile(r'^(|-|na|not provided|not specified|none provided|not applicable|see cases|(more than )?\d+ conditions|'
                  r'inborn genetic diseases?|cardiovascular phenotype|(reclassified - )?variant of (unknown|uncertain) significance|'
                  r'.*allelehighlyvariable|benign|pathogenic|unknown|no known disease|normal|healthy)$', re.I)
NOT_DISEASE = re.compile(r'\bresponse\b|resistance to|resistance or susceptibility to|persistence|flush|blood group|quantitative trait|tast(ing|e)|pigmentation|'
                         r'\bprotection|earwax|metaboli[sz]er|dosage|toxicity|efficacy|longevity|stature|odor|\bcolou?r\b', re.I)


# ---------------------------------------------------------------- steps

def load_genes(raw):
    log('genes')
    rows = [l.rstrip('\n').split('\t') for l in gzip.open(raw('Homo_sapiens.gene_info.gz'), 'rt', encoding='utf-8')][1:]
    info = {}
    for p in rows:
        if p[9] != 'biological-region' and (p[2] not in info or p[12] == 'O'): info[p[2]] = p
    syn = collections.defaultdict(set)
    for s, p in info.items():
        for a in p[4].split('|'): syn[a].add(s)
    mane, mane_name = {}, {}
    for l in gzip.open(raw('MANE.GRCh38.v1.5.summary.txt.gz'), 'rt'):
        p = l.split('\t')
        if p[9] == 'MANE Select': mane[p[3]] = p[5]; mane_name[p[3]] = p[4]

    tx = collections.defaultdict(list)
    for rank, fn in enumerate(('ncbiRefSeqSelect.txt.gz', 'ncbiRefSeqCurated.txt.gz')):
        for l in gzip.open(raw(fn), 'rt'):
            p = l.split('\t'); c = p[2][3:]
            if c not in CSET: continue
            sym = p[12]
            if sym not in info and len(syn[sym]) == 1: sym = next(iter(syn[sym]))
            # MANE Select first, then RefSeq Select, then the longest curated transcript. X before Y for shared (PAR) genes.
            ln = sum(int(b) - int(a) for a, b in zip(p[9].split(',')[:-1], p[10].split(',')[:-1]))
            tx[sym].append(((p[1] != mane.get(p[12]), rank, c == 'Y', not p[1].startswith('NM_'), -ln, int(p[4])), c, p))

    # Fame: papers per gene, sharing out papers that list many genes.
    ids = {p[1]: s for s, p in info.items()}
    papers = collections.defaultdict(list)
    for l in gzip.open(raw('gene2pubmed.gz'), 'rt'):
        if l.startswith('9606\t'):
            _, g, pm = l.rstrip('\n').split('\t')
            if g in ids: papers[pm].append(ids[g])
    fame = collections.Counter()
    for gs in papers.values():
        for g in gs: fame[g] += 1 / len(gs)
    top = math.log1p(max(fame.values()))

    genes, models = {}, {c: {} for c in CHROMS}
    for sym, ts in tx.items():
        i = info.get(sym); _, c, p = min(ts)
        coding = p[1].startswith('NM_')
        if not coding and not (i and i[12] == 'O' and i[9] in ('ncRNA', 'snoRNA', 'snRNA', 'rRNA', 'scRNA')): continue
        ex = [[int(a) + 1, int(b)] for a, b in zip(p[9].split(',')[:-1], p[10].split(',')[:-1])]
        cds = [int(p[6]) + 1, int(p[7])] if int(p[7]) > int(p[6]) else None
        name = (i[11] if i and i[11] != '-' else i[8] if i else mane_name.get(sym, '')) or sym
        # Short alternative names. Long protein descriptions add weight without helping search.
        al = [a for a in (i[4].split('|') if i else []) if a not in ('-', sym)]
        if p[12] != sym: al.append(p[12])
        genes[sym] = dict(symbol=sym, name=name, chrom=c, start=int(p[4]) + 1, end=int(p[5]), strand=p[3], coding=int(coding),
                          aliases='|'.join(al[:8]), score=round((math.log1p(fame[sym]) / top) ** 1.4 * (1 if coding else .7), 3),
                          gid=i[1] if i else '')
        models[c][sym] = {'cds': cds, 'exons': ex}
    return genes, models


def load_medgen(raw):
    log('medgen')
    names, cui_of = collections.defaultdict(list), {}
    for l in gzip.open(raw('MGCONSO.RRF.gz'), 'rt', encoding='utf-8'):
        p = l.split('|')
        if l[0] == '#' or p[12] == 'Y': continue
        if p[6].startswith('MONDO:'): cui_of.setdefault(p[6].replace(':', '_'), p[0])
        if p[8] in ('MONDO', 'GTR', 'ORDO', 'HPO', 'MSH', 'NCI') and len(p[11]) <= 60: names[p[0]].append(p[11])
    # Only definition sources that may be reused; GeneReviews and OMIM text is left out.
    order = {'MedlinePlus Genetics': 0, 'MONDO': 1, 'ORDO': 2, 'ORPHANET': 2, 'NCI': 3, 'MSH': 4, 'HPO': 5}
    defs = {}
    for l in gzip.open(raw('MGDEF.RRF.gz'), 'rt', encoding='utf-8'):
        p = l.rstrip('\n').split('|')
        if len(p) < 5 or p[-3] not in order or p[-2] == 'Y': continue
        if p[0] not in defs or order[p[-3]] < defs[p[0]][0]: defs[p[0]] = (order[p[-3]], '|'.join(p[1:-3]))
    return names, cui_of, {k: v[1] for k, v in defs.items()}


def load_medlineplus(raw):
    log('medlineplus')
    genes, conds = {}, {}
    for el in ET.parse(raw('ghr-summaries.xml')).getroot():
        for x in el.iter(): x.tag = x.tag.split('}')[-1]
        paras = [''.join(p.itertext()) for p in el.iter('p')]
        if not paras: continue
        syn = [s.text for s in el.iter('synonym') if s.text]
        if el.tag == 'gene-summary': genes[el.findtext('gene-symbol')] = sentences(paras[0], 420)
        elif el.tag == 'health-condition-summary':
            for n in [el.findtext('name')] + syn: conds.setdefault(norm(n), sentences(paras[0], 420))
            conds[norm(el.findtext('name'))] = sentences(paras[0], 420)
    return genes, conds


def read_gwas(raw):
    log('gwas')
    z = zipfile.ZipFile(raw('gwas.zip')); member = next(n for n in z.namelist() if n.endswith('.tsv'))
    def rows():
        import io
        return csv.DictReader(io.TextIOWrapper(z.open(member), encoding='utf-8', newline=''), delimiter='\t', quoting=csv.QUOTE_NONE)
    parent, term = collections.defaultdict(collections.Counter), {}
    with open(raw('gwas-efo-trait-mappings.tsv'), encoding='utf-8') as f:
        for d in csv.DictReader(f, delimiter='\t', quoting=csv.QUOTE_NONE):
            if d['EFO term']:
                u = d['EFO URI'].rsplit('/', 1)[-1]; parent[u][d['Parent term'] or ''] += 1; term[u] = d['EFO term']
    todo = []
    for d in rows():
        t, u = d['MAPPED_TRAIT'].strip(), [x.strip().rsplit('/', 1)[-1] for x in d['MAPPED_TRAIT_URI'].split(',') if x.strip()]
        if not t or not u: continue
        if len(u) == 1: term[u[0]] = t
        todo.append((t, u, d['SNPS'], d['CHR_ID'], d['CHR_POS'], d['STRONGEST SNP-RISK ALLELE'], d['P-VALUE'], d['PVALUE_MLOG'],
                     d['INITIAL SAMPLE SIZE'], d['DISEASE/TRAIT'], d['MAPPED_GENE'], d['SNP_ID_CURRENT']))
    return todo, term, {u: c.most_common(1)[0][0] for u, c in parent.items()}


def main_terms(uris, term, reported):
    """For 'A x B interaction' studies the hits are about A, so B (sleep, sex, pets...) is not credited with them."""
    if len(uris) == 1 or 'interaction' not in reported.lower(): return uris
    m = re.split(r' x | \(', reported, maxsplit=1)
    if len(m) < 2: return uris
    tok = lambda s: {w[:7].rstrip('s') for w in re.findall(r'[a-z0-9]{3,}', s.lower())} - {'measure', 'trait', 'level'}
    base, mod = tok(m[0]), tok(m[1])
    keep = [u for u in uris if len(tok(term.get(u, '')) & base) >= len(tok(term.get(u, '')) & mod)]
    return keep or uris


# Reported study titles that describe a design or a subgroup, not another name for the trait.
NOISY = re.compile(r' (or|in|x|and|vs\.?|among|after|with|to|for) |pleiotropy|interaction|adjusted|adjustment|analysis|ICD|factor|\bscore\b|inv-norm|PC\d|\?|/|:', re.I)


def people(s):
    n = sum(int(x.replace(',', '')) for x in re.findall(r'(?<![\w.])\d[\d,]*(?![\w.]*\d)', s))
    return n if n > 1 else 0


REVIEW = {'practice guideline': (1, 'in a practice guideline'), 'reviewed by expert panel': (.95, 'reviewed by expert panel'),
          'criteria provided, multiple submitters, no conflicts': (.82, 'several submitters agree'),
          'criteria provided, single submitter': (.62, 'one submitter')}


def clinvar_rows(raw):
    log('clinvar')
    with gzip.open(raw('variant_summary.txt.gz'), 'rt', encoding='utf-8') as f:
        col = {n: i for i, n in enumerate(next(f).lstrip('#').rstrip('\n').split('\t'))}
        for l in f:
            if '\tGRCh38\t' not in l: continue
            p = l.rstrip('\n').split('\t')
            if p[col['Assembly']] != 'GRCh38': continue
            parts = [x.strip() for x in re.split('[/;]', p[col['ClinicalSignificance']])]
            low = [x.lower() for x in parts]
            ok = [x for x, y in zip(parts, low) if y in ('risk factor', 'association', 'drug response', 'protective', 'affects', 'confers sensitivity', 'likely risk allele',
                  'established risk allele') or y.startswith(('pathogenic', 'likely pathogenic'))]
            if ok: yield {k: p[i] for k, i in col.items()}, ok


def main():
    ap = argparse.ArgumentParser()
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    ap.add_argument('--raw', required=True); ap.add_argument('--out', default=os.path.join(here, 'public', 'data'))
    ap.add_argument('--download', action='store_true', help='fetch any missing raw file with curl')
    a = ap.parse_args()
    raw = lambda n: os.path.join(a.raw, n)
    if a.download:
        for n, u in FILES.items():
            if not os.path.exists(raw(n)):
                log('download', n)
                subprocess.run(['curl', '-fsS', '--retry', '8', '--retry-all-errors', '-C', '-', '-o', raw(n) + '.part', u], check=True)
                os.rename(raw(n) + '.part', raw(n))
    missing = [n for n in FILES if not os.path.exists(raw(n))]
    if missing: sys.exit('missing raw files (try --download): ' + ', '.join(missing))

    stats = collections.Counter()
    seq = TwoBit(raw('hg38.2bit'))
    size = {c: seq.header(c)[0] for c in CHROMS}
    genes, models = load_genes(raw)
    medgen_names, cui_of, defs = load_medgen(raw)
    mlp_gene, mlp_cond = load_medlineplus(raw)

    # chromosomes
    bands = collections.defaultdict(list)
    for l in gzip.open(raw('cytoBand.txt.gz'), 'rt'):
        c, s, e, n, st = l.rstrip('\n').split('\t')
        if c[3:] in CSET: bands[c[3:]].append([int(s) + 1, int(e), n, st])
    nc = collections.Counter(g['chrom'] for g in genes.values() if g['coding'])
    chroms = []
    for c in CHROMS:
        b = sorted(bands[c]); cen = [x for x in b if x[3] == 'acen']; assert b[-1][1] == size[c]
        chroms.append({'id': c, 'length': size[c], 'centromere': [cen[0][0], cen[-1][1]], 'bands': b, 'geneCount': nc[c]})

    # gene lookup by position
    by = {c: sorted((g['start'], g['end'], s) for s, g in genes.items() if g['chrom'] == c) for c in CHROMS}
    starts = {c: [x[0] for x in v] for c, v in by.items()}; longest = {c: max(e - s for s, e, _ in v) for c, v in by.items()}
    memo = {}
    def gene_at(c, pos, prefer=()):
        k = (c, pos)
        if k not in memo:
            memo[k] = []
            i = bisect.bisect_right(starts[c], pos) - 1
            while i >= 0 and starts[c][i] >= pos - longest[c]:
                if by[c][i][1] >= pos: memo[k].append(by[c][i][2])
                i -= 1
            memo[k].sort(key=lambda s: (-genes[s]['coding'], -genes[s]['score']))
        for s in prefer:
            if s in memo[k]: return s
        return memo[k][0] if memo[k] else ''

    # ---- traits: tid -> record
    T = {}
    def rec(tid): return T.setdefault(tid, {'names': collections.Counter(), 'aka': collections.Counter(), 'ids': set(), 'cv': {}, 'gw': {}, 'cui': None, 'same': None, 'gwas': collections.Counter(), 'genes': set()})

    assoc, term, parent = read_gwas(raw)
    rs_want, coord = set(), {}
    parsed = []
    for t, uris, snps, chrom, pos, risk, p, mlog, n, reported, mapped, cur in assoc:
        ids = [x.strip() for x in re.split(r'[;,]| x ', snps) if x.strip()]
        cs = [x.strip() for x in re.split(r'[;,]| x ', chrom)]; ps = [x.strip() for x in re.split(r'[;,]| x ', pos)]
        rk = [x.strip() for x in re.split(r'[;,]| x ', risk)]
        placed = len(cs) == len(ps) == len(ids)
        for i, v in enumerate(ids):
            v = v if not re.match(r'^rs\d+$', v, re.I) else v.lower()
            c, q = (cs[i], ps[i]) if placed else ('', '')
            if c in CSET and q.isdigit() and 1 <= int(q) <= size[c]: coord[v] = (c, int(q))
            if v.startswith('rs'): rs_want.add(v)
            al = rk[i].rsplit('-', 1)[-1].upper() if i < len(rk) and '-' in rk[i] else ''
            parsed.append((uris, v, al, p, mlog, n, reported, mapped))
    del assoc

    # ---- alleles: dbSNP common variants (forward strand, checked against the genome)
    log('dbsnp')
    alle = {}
    with gzip.open(raw('00-common_all.vcf.gz'), 'rt') as f:
        for l in f:
            if l[0] == '#': continue
            p = l.split('\t', 5)
            if p[2] in rs_want: alle[p[2]] = (p[0], int(p[1]), p[3], p[4].split(','))

    for v, e in alle.items():
        if v in coord: stats['gwas position checked against dbSNP'] += 1; stats['gwas position differs from dbSNP'] += (e[0], e[1]) != coord[v] and not (max(map(len, [e[2]] + e[3])) > 1 and abs(e[1] - coord[v][1]) <= 2)  # indels: VCF counts from the base before

    # ---- ClinVar
    for d, sig in clinvar_rows(raw):
        vid, c = d['VariationID'], d['Chromosome']
        pos, ref, alt = 0, '', ''
        if c in CSET:
            if d['PositionVCF'].isdigit(): pos, ref, alt = int(d['PositionVCF']), d['ReferenceAlleleVCF'], d['AlternateAlleleVCF']
            elif d['Start'].isdigit(): pos = int(d['Start'])
            if not 1 <= pos <= size[c]: pos = 0
        if not re.fullmatch('[ACGT]+', ref) or not re.fullmatch('[ACGT]+', alt): ref = alt = ''
        if pos and ref:
            if seq.get(c, pos, pos + len(ref) - 1) != ref: stats['clinvar ref mismatch'] += 1; pos, ref, alt = 0, '', ''
            else: stats['clinvar ref checked'] += 1
        if pos == 0: stats['clinvar unplaced'] += 1
        rs = 'rs' + d['RS# (dbSNP)'] if d['RS# (dbSNP)'].isdigit() and int(d['RS# (dbSNP)']) > 0 else ''
        if rs in rs_want and pos:
            if len(ref) == len(alt) == 1:
                e = alle.setdefault(rs, (c, pos, ref, []))
                if e[:3] == (c, pos, ref) and alt not in e[3]: e[3].append(alt)
            coord.setdefault(rs, (c, pos))
        wt, words = REVIEW.get(d['ReviewStatus'], (.4, 'no review criteria given'))
        main = sig[0]; lo = main.lower()
        if not lo.startswith('pathogenic'): wt *= .85 if lo.startswith('likely path') else .7
        subs = int(d['NumberSubmitters'] or 0)
        if 'multiple' in d['ReviewStatus']: wt = min(1, wt + .18 * min(subs, 60) / 60); words = f'{subs} submitters agree'
        if len(ref) > 30 or len(alt) > 30: ref = alt = ''
        prefer = d['GeneSymbol'].split(';')
        gene = (gene_at(c, pos, prefer) if pos else '') or next((g for g in prefer if g in genes and len(prefer) < 4), '')
        if d['Type'].startswith('copy number') : wt *= .5; gene = gene if len(prefer) == 1 else ''
        label = '/'.join(dict.fromkeys(x if i == 0 else x.lower() for i, x in enumerate(sig[:3])))
        v = (vid, rs, c, pos, ref, alt, gene, round(wt, 3), f'{label}, {words}', d['Type'] == 'single nucleotide variant', subs)
        names = [x.strip() for x in re.split(r'[|;]', d['PhenotypeList'])]; pids = re.split(r'[|;]', d['PhenotypeIDS'])
        if len(pids) != len(names): pids = [''] * len(names); stats['clinvar id/name count mismatch'] += 1
        for nm, pid in zip(names, pids):
            if DROP.match(nm): continue
            same = SAME.get(norm(nm))
            m = re.search(r'MedGen:(CN?\d+)', pid); mondo = re.findall(r'MONDO:MONDO:(\d+)', pid)
            r = rec('same:' + same if same else 'cui:' + m.group(1) if m else 'n:' + norm(nm))
            r['names'][nm] += 1; r['same'] = same; r['cv'][vid] = v; r['ids'].update('MONDO_' + x for x in mondo)
            if m: r['cui'] = m.group(1)

    # Same condition under several concept ids: merge on identical normalised name, then on shared MONDO id.
    def absorb(a, b):
        A, B = T[a], T.pop(b)
        A['names'] += B['names']; A['aka'] += B['aka']; A['ids'] |= B['ids']; A['cv'].update(B['cv']); A['cui'] = A['cui'] or B['cui']; A['same'] = A['same'] or B['same']
    by_norm = {}
    for tid in sorted(T, key=lambda t: -len(T[t]['cv'])):
        k = norm(T[tid]['names'].most_common(1)[0][0]) or tid
        if k in by_norm: absorb(by_norm[k], tid); stats['clinvar duplicates merged'] += 1
        else: by_norm[k] = tid
    by_mondo = {}
    for tid in sorted(T, key=lambda t: -len(T[t]['cv'])):
        if tid not in T: continue
        for m in T[tid]['ids']:
            if len(T[tid]['ids']) == 1: by_mondo.setdefault(m, tid)

    # ---- GWAS terms, joined to a ClinVar condition when the MONDO id or the name is the same
    # The catalog uses several ids for some terms, so terms with the same plain name are one trait here,
    # except that a measured level ("insomnia measurement") stays apart from the disease ("insomnia").
    is_dis = lambda u, t: (bool(re.search('disorder|disease|cancer', parent.get(u, ''), re.I)) or u.startswith(('MONDO', 'Orphanet'))) and not re.search('measurement|response', t)
    def rec_same(name): rec('same:' + name)['same'] = name; return 'same:' + name
    g2t = {}
    for u, t in term.items():
        same = SAME.get(norm(t))
        hit = rec_same(same) if same else by_mondo.get(u) or by_norm.get(norm(t))
        if hit not in T: hit = None
        if not hit and u in cui_of and 'cui:' + cui_of[u] in T: hit = 'cui:' + cui_of[u]
        g2t[u] = hit or ('g:' if t in PLAIN or not is_dis(u, t) else 'd:') + norm(trait_name(t))
    seen_g = set()
    for uris, v, al, p, mlog, n, reported, mapped in parsed:
        keep = main_terms(uris, term, reported)
        try: ml = float(mlog)
        except ValueError: ml = 0
        for u in keep:
            if u not in term: stats['gwas term without name'] += 1; continue
            r = rec(g2t[u]); r['gwas'][u] += 1; seen_g.add(u)
            if len(uris) == 1 and not NOISY.search(reported): r['aka'][re.sub(r'\s*\([^)]*\)', '', reported)] += 1
            k = (ml * (.6 if len(keep) > 1 else 1))
            if v not in r['gw'] or k > r['gw'][v][0]: r['gw'][v] = (k, ml, p, n, al, mapped, len(keep))
    del parsed

    def gwas_alleles(v, risk):
        """ref/alt only when dbSNP or ClinVar lists them at the same place and the genome agrees."""
        e = alle.get(v); at = coord.get(v)
        if not at: return '', ''
        base = seq.get(at[0], at[1], at[1])
        if not e or (e[0], e[1]) != at or len(e[2]) != 1 or e[2] != base: return (base if base in 'ACGT' else ''), ''
        alts = [x for x in e[3] if len(x) == 1 and x in 'ACGT']
        if len(alts) == 1 and len(e[3]) == 1: return base, alts[0]
        # Several alternatives: believe the reported allele only if its complement could not be another option.
        if risk in alts and risk.translate(COMP) not in alts + [base]: return base, risk
        return base, ''

    # ---- finish each trait
    log('traits', len(T))
    index, shards, gene_traits, used = [], collections.defaultdict(dict), collections.defaultdict(dict), {}
    unplaced_traits = 0
    for tid in [t for t, r in T.items() if not r['cv'] and not r['gw']]: del T[tid]
    order = sorted(T.items(), key=lambda kv: (-len(kv[1]['cv']) - len(kv[1]['gw']), kv[0]))
    for tid, r in order:
        us = [x for x, _ in r['gwas'].most_common()]; u = us[0] if us else None
        efo = next((term[x] for x in us if term[x] in PLAIN), term[u] if u else None)
        cvname = r['same'] or (sentence_case(r['names'].most_common(1)[0][0]) if r['names'] else '')
        name = PLAIN[efo] if efo in PLAIN else cvname or trait_name(efo)
        par = parent.get(u, '') if u else ''
        if u and not r['cv']: kind = 'disease' if any(is_dis(x, term[x]) for x in us) else 'trait'
        else: kind = 'trait' if NOT_DISEASE.search(name) or name in ('Height', 'Lifespan') else 'disease'
        slug = re.sub(r'[^a-z0-9]+', '-', name.lower().replace('’', '').replace("'", '')).strip('-')[:64].strip('-') or 'trait'
        if slug in used:
            if efo and not r['cv'] and re.search('measurement|amount', efo): name += ' (measured)'; slug = slug[:58].strip('-') + '-level'
            base, i = slug, 2
            while slug in used: slug = f'{base}-{i}'; i += 1
        used[slug] = 1

        out, all_ids, hits = {}, set(), {}
        def credit(g, w): h = hits.setdefault(g, [0, 0]); h[0] = max(h[0], w); h[1] += 1
        for vid, rs, c, pos, ref, alt, gene, wt, ev, snv, subs in sorted(r['cv'].values(), key=lambda v: (-v[7], -v[9], -v[10])):
            key = rs if rs and rs not in out else 'clinvar:' + vid
            all_ids.add(key)
            if gene: r['genes'].add(gene); credit(gene, wt)
            if not pos: continue
            out[key] = (wt + .001 * snv, dict(id=key, chrom=c, pos=pos, ref=ref, alt=alt, gene=gene, source='ClinVar', strength=round(wt, 2),
                        evidence=ev, url=f'https://www.ncbi.nlm.nih.gov/clinvar/variation/{vid}'))
        for v, (k, ml, p, n, al, mapped, nt) in r['gw'].items():
            all_ids.add(v)
            at = coord.get(v)
            if not at: continue
            st = min(1, .1 + .9 * max(0, math.log10(max(k, 5) / 5)) / math.log10(60))
            gene = gene_at(*at, prefer=re.split(r', | - ', mapped))
            if gene:
                r['genes'].add(gene)
                w = st * (1 if par not in ('Other measurement', 'Lipid or lipoprotein measurement', 'Inflammatory measurement') else .75)
                credit(gene, w)
            if v in out: continue
            num = people(n); m, _, ex = p.upper().partition('E')
            ptxt = f'p = {m}e{ex}' if ex and float(m or 0) and ml < 300 else f'p = {p}' if p and float(p or 0) and ml < 300 else 'p below 1e-300'
            ev = ptxt + (f' in a study of {num:,} people' if num else '') + (' (suggestive, not firm)' if ml < 7.3 else '')
            out[v] = (st + ml * 1e-7, v, at, al, gene, ev)
        # For a gene's own list: strength first, helped by many hits and by the trait being mostly about this gene.
        for g, (w, n) in hits.items(): gene_traits[g][slug] = w + .3 * min(1, math.log10(1 + n) / 3) + .3 * min(1, n / max(8, len(all_ids)))
        # strongest first, but give every place a turn before any place gets seconds
        ranked = sorted(out.values(), key=lambda x: -x[0]); first, seen = [], set()
        for x in ranked:
            g, c, q = (x[1]['gene'], x[1]['chrom'], x[1]['pos']) if isinstance(x[1], dict) else (x[4], *x[2])
            k = g or (c, q // 500000)
            if k not in seen: first.append(x)
            seen.add(k)
        # A condition caused by one gene can have thousands of pins; a dozen or so show the pattern and keep files small.
        cap = min(CAP, 12 + max(0, len(first) - 4))
        n = min(len(ranked), cap)
        ids = {}
        for x in ranked[:10] + first[:max(10, cap * 4 // 5)] + ranked:
            if len(ids) < n: ids[x[1]['id'] if isinstance(x[1], dict) else x[1]] = x
        pick = sorted(ids.values(), key=lambda x: -x[0])
        vs = []
        for x in pick:
            if isinstance(x[1], dict): vs.append(x[1]); continue
            st, v, (c, q), al, gene, ev = x
            ref, alt = gwas_alleles(v, al)
            vs.append(dict(id=v, chrom=c, pos=q, ref=ref, alt=alt, gene=gene, source='GWAS Catalog', strength=round(min(1, st), 2), evidence=ev,
                           url=f'https://www.ebi.ac.uk/gwas/variants/{v}' if v.startswith('rs') else 'https://www.ebi.ac.uk/gwas/'))
            stats['gwas shown'] += 1; stats['gwas shown with alt'] += bool(alt)

        cui = r['cui'] or next((cui_of[x] for x in us if x in cui_of), None)
        cands = [name] + list(r['names']) + ([efo] if efo else [])
        desc = DESCR.get(efo or '', '') or next((mlp_cond[norm(x)] for x in cands if norm(x) in mlp_cond), '') or sentences(defs.get(cui, ''), 420) \
            or next((mlp_cond[k] for k in (norm(re.sub(r',? (type )?\d+[a-zA-Z]?$', '', x)) for x in cands) if k in mlp_cond), '')  # "X syndrome 1": describe the X syndrome group
        if not vs: desc = (desc + ' ' if desc else '') + 'The source lists links, but none with a known position on this map.'; unplaced_traits += 1
        aka, have = [], {norm(name)}
        extra = [n for n, _ in r['names'].most_common(4)[1:]] + [term[x] for x in us[:4]] + \
                sorted(dict.fromkeys(medgen_names.get(cui, [])), key=len)[:12] + [n for n, c in r['aka'].most_common(3) if c > 1]
        for x in extra:
            if len(aka) >= 4: break
            if 2 < len(x) <= 60 and not re.fullmatch(r'[A-Z]{2,}\d+[A-Z]?', x) and norm(x) not in have: have.add(norm(x)); aka.append(sentence_case(x))
        index.append(dict(id=slug, name=name, aka=aka, kind=kind, links=len(all_ids), genes=len(r['genes'])))
        shards[shard_of(slug)][slug] = {'description': desc, 'variants': vs}
        stats['variants shown'] += len(vs); stats['links total'] += len(all_ids)
        stats['traits in both sources'] += bool(r['cv'] and r['gw'])
    index.sort(key=lambda x: (-x['links'], x['id']))

    # ---- write
    log('write')
    if os.path.isdir(a.out):
        for d in ('exons', 'gene-info', 'traits'): shutil.rmtree(os.path.join(a.out, d), ignore_errors=True)
    dump(os.path.join(a.out, 'chromosomes.json'), chroms)
    gl = sorted(genes.values(), key=lambda g: (CHROMS.index(g['chrom']), g['start'], g['symbol']))
    dump(os.path.join(a.out, 'genes.json'), {k: [g[k] for g in gl] for k in ('symbol', 'name', 'chrom', 'start', 'end', 'strand', 'coding', 'aliases', 'score')})
    ncbi, by_id = {}, {g['gid']: s for s, g in genes.items()}
    for l in gzip.open(raw('gene_summary.gz'), 'rt', encoding='utf-8'):
        if l.startswith('9606\t'):
            p = l.rstrip('\n').split('\t')
            if p[1] in by_id: ncbi[by_id[p[1]]] = sentences(re.sub(r'\s*\[(provided|supplied) by.*$', '', p[3]), 420)
    for c in CHROMS:
        dump(os.path.join(a.out, 'exons', c + '.json'), models[c])
        gi = {}
        for s in models[c]:
            text, src = (mlp_gene[s], 'MedlinePlus Genetics') if s in mlp_gene else (ncbi.get(s, ''), 'NCBI Gene' if ncbi.get(s) else '')
            tr = [t for t, _ in sorted(gene_traits.get(s, {}).items(), key=lambda x: (-x[1], x[0]))[:GENE_TRAITS]]
            if text or tr: gi[s] = {'summary': text, 'summarySource': src, 'traits': tr}
            stats['genes with summary'] += bool(text)
        dump(os.path.join(a.out, 'gene-info', c + '.json'), gi)
    dump(os.path.join(a.out, 'traits.json'), index)
    for i in range(SHARDS): dump(os.path.join(a.out, 'traits', f'{i}.json'), shards[i])

    # Real sequence around each story letter, so stories work offline.
    win = {}
    for c, p in (('15', 28120472), ('2', 135851076), ('11', 5227002), ('16', 89919709), ('16', 48224287), ('12', 111803962), ('7', 141973545)):
        win.setdefault(c, []).append({'start': p - 3000, 'seq': seq.get(c, p - 3000, p + 3000)})
    dump(os.path.join(a.out, 'seq-local.json'), win)

    stats.update({'genes': len(genes), 'coding genes': sum(g['coding'] for g in genes.values()), 'traits': sum(x['kind'] == 'trait' for x in index),
                  'diseases': sum(x['kind'] == 'disease' for x in index), 'traits with no placed variant': unplaced_traits, 'gwas terms used': len(seen_g)})
    for k, v in sorted(stats.items()): print(f'{k}: {v:,}')


if __name__ == '__main__': main()
