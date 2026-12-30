#!/usr/bin/env python3
"""Sample allele frequencies per population, genome wide.

The gnomAD HGDP + 1000 Genomes VCFs carry an allele count and an allele number
for every one of the 78 sampled populations right there in the INFO column, but
each chromosome's file runs to tens of gigabytes because the genotypes of all
4,000 people sit in the same lines. So instead of reading them whole we pull a
few 12 MB slices from random offsets of each chromosome, decompress whatever
whole BGZF blocks land inside, and keep the common variants we find. A random
draw of file offsets is a random draw of variants, which is all the comparison
needs.

  python3 -I scripts/grab_peoples.py --out /path/to/raw            # the counts
  python3 -I scripts/grab_peoples.py --out /path/to/raw --meta     # who they are

Then: python3 -I scripts/build_peoples.py --raw /path/to/raw
"""
from __future__ import annotations

import argparse
import collections
import concurrent.futures
import gzip
import json
import os
import random
import sys
import urllib.request
import zlib

BUCKET = 'https://storage.googleapis.com/gcp-public-data--gnomad/release/3.1.2/vcf/genomes'
VCF = BUCKET + '/gnomad.genomes.v3.1.2.hgdp_tgp.%s.vcf.bgz'
META = BUCKET + '/gnomad.genomes.v3.1.2.hgdp_1kg_subset_sample_meta.tsv.bgz'
LISTING = ('https://storage.googleapis.com/storage/v1/b/gcp-public-data--gnomad/o'
           '?prefix=release/3.1.2/vcf/genomes/gnomad.genomes.v3.1.2.hgdp_tgp.&fields=items(name,size)')

CHUNK = 12_000_000
SLICES = 12          # random slices per chromosome
CHROMS = [f'chr{i}' for i in range(1, 23)]
MIN_POPS = 60        # a usable line has counts for at least this many populations
MIN_SPREAD = 0.10    # and the commonest and rarest populations differ by this much


def get(url: str, rng: tuple[int, int] | None = None, tries: int = 3) -> bytes:
    headers = {'Range': f'bytes={rng[0]}-{rng[1]}'} if rng else {}
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=300) as r:
                return r.read()
        except Exception:
            if attempt == tries - 1:
                raise
    return b''


def bgzf_blocks(d: bytes) -> bytes:
    """Decompress every whole BGZF block in a slice, ignoring the ragged ends."""
    i = d.find(b'\x1f\x8b\x08\x04')
    out = bytearray()
    while 0 <= i < len(d) - 28 and d[i:i + 4] == b'\x1f\x8b\x08\x04':
        xlen = int.from_bytes(d[i + 10:i + 12], 'little')
        extra, size, j = d[i + 12:i + 12 + xlen], None, 0
        while j < len(extra) - 3:
            a, b, slen = extra[j], extra[j + 1], int.from_bytes(extra[j + 2:j + 4], 'little')
            if (a, b) == (66, 67):
                size = int.from_bytes(extra[j + 4:j + 6], 'little') + 1
            j += 4 + slen
        if not size or i + size > len(d):
            break
        try:
            out += zlib.decompress(d[i:i + size], 31)
        except zlib.error:
            break
        i += size
    return bytes(out)


def harvest(raw: bytes, out) -> int:
    kept = 0
    for line in bgzf_blocks(raw).split(b'\n')[1:-1]:   # the ends are part lines
        f = line.split(b'\t', 9)
        if len(f) < 8:
            continue
        ref, alt = f[3], f[4]
        if len(ref) != 1 or len(alt) != 1 or ref not in b'ACGT' or alt not in b'ACGT':
            continue
        ac: dict[str, str] = {}
        an: dict[str, str] = {}
        for part in f[7].decode('ascii', 'replace').split(';'):
            key, _, val = part.partition('=')
            if not val:
                continue
            if key.startswith('AC_'):
                key = key[3:]
                if not key.endswith(('_XX', '_XY')) and key not in ('raw', 'XX', 'XY'):
                    ac[key] = val
            elif key.startswith('AN_'):
                key = key[3:]
                if not key.endswith(('_XX', '_XY')) and key not in ('raw', 'XX', 'XY'):
                    an[key] = val
        pops = sorted(set(ac) & set(an))
        if len(pops) < MIN_POPS:
            continue
        try:
            freqs = [int(ac[p]) / int(an[p]) for p in pops if int(an[p]) > 0]
        except ValueError:
            continue
        if len(freqs) < MIN_POPS or max(freqs) - min(freqs) < MIN_SPREAD:
            continue
        counts = ','.join(f'{p}:{ac[p]}/{an[p]}' for p in pops)
        out.write(f"{f[0].decode()}\t{f[1].decode()}\t{ref.decode()}\t{alt.decode()}\t{counts}\n")
        kept += 1
    return kept


def one_slice(chrom: str, seed: int, size: int, out_dir: str) -> str:
    path = os.path.join(out_dir, f'{chrom}_{seed}.tsv')
    if os.path.exists(path):
        return f'{chrom} {seed} already there'
    off = random.Random(f'{chrom}:{seed}').randrange(int(size * 0.03), int(size * 0.95))
    raw = get(VCF % chrom, (off, off + CHUNK - 1))
    with open(path + '.part', 'w') as fh:
        n = harvest(raw, fh)
    os.replace(path + '.part', path)
    return f'{chrom} {seed} {n}'


def grab_meta(out_dir: str) -> None:
    """Who was sampled, where, and how many of them."""
    blob = get(META)
    text = gzip.decompress(blob).decode('utf8', 'replace').split('\n')
    head = text[0].split('\t')
    mi = head.index('hgdp_tgp_meta')
    count: collections.Counter[str] = collections.Counter()
    info: dict[str, dict] = {}
    for line in text[1:]:
        f = line.split('\t')
        if len(f) <= mi:
            continue
        try:
            m = json.loads(f[mi])
        except ValueError:
            continue
        pop = m.get('population')
        if not pop:
            continue
        key = pop.lower().replace(' ', '')
        count[key] += 1
        info.setdefault(key, {
            'region': m.get('genetic_region'), 'lat': m.get('latitude'),
            'lon': m.get('longitude'), 'project': m.get('project'),
        })
    out = {k: {**info[k], 'n': count[k]} for k in count}
    with open(os.path.join(out_dir, 'popmeta.json'), 'w') as fh:
        json.dump(out, fh, indent=1)
    print(f'{len(out)} populations -> popmeta.json')


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True, help='folder to write the .tsv slices into')
    ap.add_argument('--slices', type=int, default=SLICES, help=f'random slices per chromosome (default {SLICES})')
    ap.add_argument('--meta', action='store_true', help='also fetch the sample metadata')
    ap.add_argument('--jobs', type=int, default=8)
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)

    if args.meta:
        grab_meta(args.out)

    sizes = {
        item['name'].split('.hgdp_tgp.')[1].split('.vcf')[0]: int(item['size'])
        for item in json.load(urllib.request.urlopen(LISTING))['items']
        if item['name'].endswith('.vcf.bgz')
    }
    jobs = [(c, s) for c in CHROMS for s in range(args.slices)]
    done = 0
    with concurrent.futures.ThreadPoolExecutor(args.jobs) as pool:
        futures = [pool.submit(one_slice, c, s, sizes[c], args.out) for c, s in jobs]
        for fut in concurrent.futures.as_completed(futures):
            done += 1
            print(f'[{done}/{len(jobs)}] {fut.result()}', flush=True)
    total = sum(1 for fn in os.listdir(args.out) if fn.endswith('.tsv') for _ in open(os.path.join(args.out, fn)))
    print(f'{total} variant lines in {args.out}', file=sys.stderr)


if __name__ == '__main__':
    main()
