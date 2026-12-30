#!/usr/bin/env python3
"""Build the data behind the "closest neighbours" map.

Input: allele counts per population, sampled genome-wide from the gnomAD
HGDP + 1000 Genomes release (see scripts/grab_peoples.py).

Output:
  public/data/peoples.json      populations, variants, distances, map layout
  public/data/peoples-freq.bin  one byte per population per variant

Run:  python3 -I scripts/build_peoples.py --raw /path/to/raw
"""
from __future__ import annotations

import argparse
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from peoples_meta import ALIASES, MISSING, NAMES, REGIONS  # noqa: E402

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(HERE, 'public', 'data')

# A population needs this many sampled people to take part at all.
MIN_PEOPLE = 6
# A variant is kept only if every population was read deeply enough here.
MIN_CALL_RATE = 0.6
# How many variants to ship. The biggest differences are kept, then a random
# spread of the rest, so the matrix stays honest about the typical variant.
MAX_SNPS = 16000


def read_counts(raw_dir: str):
    """-> pops, rows {(chrom,pos): (ref, alt, ac[], an[])}"""
    pops: list[str] = []
    rows: dict[tuple[str, int], tuple] = {}
    files = sorted(f for f in os.listdir(raw_dir) if f.endswith('.tsv'))
    if not files:
        sys.exit(f'no .tsv files in {raw_dir}')
    for fn in files:
        with open(os.path.join(raw_dir, fn)) as fh:
            for line in fh:
                f = line.rstrip('\n').split('\t')
                if len(f) != 5:
                    continue
                chrom, pos, ref, alt, counts = f
                key = (chrom[3:] if chrom.startswith('chr') else chrom, int(pos))
                if key in rows:
                    continue
                ac: dict[str, int] = {}
                an: dict[str, int] = {}
                for part in counts.split(','):
                    name, _, pair = part.partition(':')
                    if name in ('XX', 'XY') or name not in NAMES:
                        continue
                    a, _, b = pair.partition('/')
                    ac[name], an[name] = int(a), int(b)
                if not pops:
                    pops = sorted(ac)
                if len(ac) != len(pops):
                    continue
                rows[key] = (ref, alt, ac, an)
    return pops, rows


def load_genes():
    """-> per chromosome, arrays of (start, end, symbol, name) sorted by start."""
    path = os.path.join(OUT, 'genes.json')
    g = json.load(open(path))
    by_chrom: dict[str, list] = {}
    for i, chrom in enumerate(g['chrom']):
        by_chrom.setdefault(chrom, []).append((g['start'][i], g['end'][i], g['symbol'][i], g['name'][i], g['coding'][i]))
    for chrom in by_chrom:
        by_chrom[chrom].sort()
    return by_chrom


def gene_at(genes, chrom: str, pos: int):
    """The gene a position falls in: a protein-coding one wins, then the shortest."""
    best = None
    for start, end, symbol, name, coding in genes.get(chrom, ()):
        if start > pos:
            break
        if end < pos:
            continue
        if best is None or (coding and not best[4]) or (coding == best[4] and end - start < best[1] - best[0]):
            best = (start, end, symbol, name, coding)
    return best


def hudson_fst(ac: np.ndarray, an: np.ndarray) -> np.ndarray:
    """Pairwise Fst, Hudson's estimator as a ratio of averages (Bhatia et al. 2013).

    Averaging numerator and denominator over variants before dividing is what
    keeps small samples from inflating the number.
    """
    n = ac.shape[0]
    p = ac / np.maximum(an, 1)
    # unbiased heterozygosity term for each population at each variant
    het = ac * (an - ac) / np.maximum(an * (an - 1), 1)
    fst = np.zeros((n, n))
    for i in range(n):
        for j in range(i + 1, n):
            num = (p[i] - p[j]) ** 2 - het[i] / np.maximum(an[i], 1) - het[j] / np.maximum(an[j], 1)
            den = p[i] * (1 - p[j]) + p[j] * (1 - p[i])
            ok = den > 0
            v = float(num[ok].sum() / den[ok].sum()) if ok.any() else 0.0
            fst[i, j] = fst[j, i] = max(0.0, v)
    return fst


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--raw', required=True, help='folder of .tsv allele-count files')
    args = ap.parse_args()

    meta = json.load(open(os.path.join(args.raw, 'popmeta.json')))
    # the metadata spells three populations differently from the VCF
    for a, b in (('bantusouthafrica', 'bantusafrica'), ('miao', 'miaozu'), ('yi', 'yizu')):
        if a in meta:
            meta[b] = meta.pop(a)

    pops, rows = read_counts(args.raw)
    print(f'{len(pops)} populations, {len(rows)} variants read', flush=True)

    keys = sorted(rows, key=lambda k: (int(k[0]) if k[0].isdigit() else 99, k[1]))
    ac = np.zeros((len(pops), len(keys)), dtype=np.int32)
    an = np.zeros((len(pops), len(keys)), dtype=np.int32)
    for j, key in enumerate(keys):
        _, _, a, b = rows[key]
        for i, p in enumerate(pops):
            ac[i, j], an[i, j] = a[p], b[p]

    # The sample metadata counts everyone sequenced; the release keeps only the
    # unrelated, high-quality ones, so the real size is the deepest read seen.
    cap = an.max(axis=1)
    big_enough = cap >= MIN_PEOPLE * 2
    for p, ok, c in zip(pops, big_enough, cap):
        if not ok:
            print(f'  leaving out {p}: only {c // 2} people with data', flush=True)
    ac, an, cap = ac[big_enough], an[big_enough], cap[big_enough]
    pops = [p for p, ok in zip(pops, big_enough) if ok]
    people = {p: int(c) // 2 for p, c in zip(pops, cap)}

    # drop variants that any population was read too thinly at
    keep = (an >= cap[:, None] * MIN_CALL_RATE).all(axis=0)
    print(f'{int(keep.sum())} variants pass the depth check', flush=True)
    ac, an = ac[:, keep], an[:, keep]
    keys = [k for k, ok in zip(keys, keep) if ok]

    freq = ac / np.maximum(an, 1)
    spread = freq.max(axis=0) - freq.min(axis=0)
    if len(keys) > MAX_SNPS:
        order = np.argsort(-spread)
        top = order[: MAX_SNPS // 2]
        rest = np.random.default_rng(7).choice(order[MAX_SNPS // 2:], MAX_SNPS - len(top), replace=False)
        sel = np.sort(np.concatenate([top, rest]))
        ac, an, freq = ac[:, sel], an[:, sel], freq[:, sel]
        keys = [keys[i] for i in sel]
        spread = spread[sel]
    print(f'{len(keys)} variants shipped', flush=True)

    # ---- distances ----
    print('working out distances…', flush=True)
    fst = hudson_fst(ac, an)

    # ---- map layout: principal components of the frequency matrix ----
    centred = freq - freq.mean(axis=0)
    scale = np.sqrt(np.maximum(freq.mean(axis=0) * (1 - freq.mean(axis=0)), 1e-6))
    x = centred / scale
    cov = x @ x.T / x.shape[1]
    vals, vecs = np.linalg.eigh(cov)
    order = np.argsort(-vals)
    pcs = vecs[:, order[:3]] * np.sqrt(np.maximum(vals[order[:3]], 0))
    var = (vals[order[:3]] / vals.sum() * 100).round(1).tolist()

    # ---- gene annotation ----
    print('naming genes…', flush=True)
    genes = load_genes()
    gene_sym, gene_name = [], []
    for chrom, pos in keys:
        g = gene_at(genes, chrom, pos)
        gene_sym.append(g[2] if g else '')
        gene_name.append(g[3] if g else '')

    # ---- write ----
    os.makedirs(OUT, exist_ok=True)
    q = np.clip(np.rint(freq * 254), 0, 254).astype(np.uint8)
    with open(os.path.join(OUT, 'peoples-freq.bin'), 'wb') as fh:
        fh.write(q.tobytes())

    pop_out = []
    for i, p in enumerate(pops):
        m = meta[p]
        name, where = NAMES[p]
        pop_out.append({
            'id': p, 'name': name, 'where': where,
            'panel': 'HGDP' if m['project'] == 'HGDP' else '1000 Genomes',
            'region': REGIONS.get(m['region'], m['region']), 'regionId': m['region'],
            'lat': round(m['lat'], 3), 'lon': round(m['lon'], 3), 'n': people[p],
            'pc': [round(float(v), 4) for v in pcs[i]],
            'aka': ALIASES.get(p, []),
        })

    tri = [round(float(fst[i, j]), 5) for i in range(len(pops)) for j in range(i + 1, len(pops))]
    out = {
        'built': '2026-12-30',
        'source': 'gnomAD v3.1.2 HGDP + 1000 Genomes release',
        'sourceUrl': 'https://gnomad.broadinstitute.org/downloads#v3-hgdp-1kg',
        'pops': pop_out,
        'fst': tri,
        'pcVariance': var,
        'snps': {
            'chrom': [k[0] for k in keys],
            'pos': [k[1] for k in keys],
            'ref': ''.join(rows[k][0] for k in keys),
            'alt': ''.join(rows[k][1] for k in keys),
            'gene': gene_sym,
            'geneName': gene_name,
        },
        'missing': [{'words': w, 'answer': a} for w, a in MISSING],
    }
    with open(os.path.join(OUT, 'peoples.json'), 'w') as fh:
        json.dump(out, fh, separators=(',', ':'))

    print('peoples.json', round(os.path.getsize(os.path.join(OUT, 'peoples.json')) / 1e6, 2), 'MB')
    print('peoples-freq.bin', round(os.path.getsize(os.path.join(OUT, 'peoples-freq.bin')) / 1e6, 2), 'MB')
    # a quick look at whether the numbers are sane
    names = {p['id']: p['name'] for p in pop_out}
    for probe in ('tuscan', 'druze', 'japanese', 'san', 'yri'):
        if probe not in pops:
            continue
        i = pops.index(probe)
        near = np.argsort(fst[i])
        near = [k for k in near if k != i][:4]
        print(' ', names[probe], '->', ', '.join(f'{names[pops[k]]} {fst[i, k]:.4f}' for k in near))


if __name__ == '__main__':
    main()
