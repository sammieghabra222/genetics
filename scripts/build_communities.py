"""Build aggregate Hudson FST estimates from Pemberton et al. 2013, File S1."""
import hashlib
import json
from pathlib import Path
import re
import sys
import zipfile

import numpy as np

SHA256 = 'b37950db15c9dc7cb387294d8f67b472c3f72a6085bb99f710f814ab507e2aac'
REGIONS = {
    'AFRICA': ('Africa', 'AFR'), 'AFROEUROPEAN': ('US and Cape Town samples', 'DIA'),
    'AMERICA': ('Americas', 'AMR'), 'LATINO': ('Latin America', 'LAT'),
    'CENTRAL_SOUTH_ASIA': ('Central and South Asia', 'CSA'),
    'EAST_ASIA': ('East Asia and Siberia', 'EAS'), 'EUROPE': ('Europe', 'EUR'),
    'MIDDLE_EAST': ('Middle East and North Africa', 'MID'), 'OCEANIA': ('Oceania', 'OCE'),
}
# Keep study codes and original labels alongside the searchable display names.
NAMES = {
    '465': 'Yoruba (HGDP)', '1159': 'Yoruba (Tishkoff)',
    '488': 'Biaka', '489': 'Mbuti', '512': 'Odia', '602': 'Han (northern China)',
    '629': 'Uyghur', '690': 'Tundra Nenets', '813': 'Ojibwe', '831': 'Ngäbe',
    '832': 'Cabécar', '835': 'Guaraní', '836': 'Aché', '842': 'Zenú',
    '848': 'Wounaan', '881': 'Central Valley', '887': 'Rio Grande do Sul',
    '901': 'Ashkenazi Jewish', '902': 'Moroccan Jewish', '903': 'Tunisian Jewish',
    '904': 'Turkish Jewish', '1042': 'Māori', '1044': 'Truku',
    '1274': '!Xun / Kxoe', '1249': 'Tutsi / Hutu (pooled)',
}
# The study gives only a state or country for these two groups.
APPROX = {'1212': (35.5, -79), '1222': (-25, 134)}


def readable(value):
    return re.sub(r'(?<=[a-z])(?=[A-Z])', ' ', value).replace('-', ' · ')


def metadata(row, n):
    code, label, location, region, origin, lat, lon = row
    lat, lon = APPROX.get(code, (lat, lon))
    group, region_id = REGIONS[region]
    where = readable(location)
    aka = [label, readable(label)]
    demonym = {
        'Kenya': 'Kenyan', 'Tanzania': 'Tanzanian', 'Cameroon': 'Cameroonian',
        'Nigeria': 'Nigerian', 'Ghana': 'Ghanaian', 'Ethiopia': 'Ethiopian',
        'Chad': 'Chadian', 'Sudan': 'Sudanese', 'Rwanda': 'Rwandan',
        'Canada': 'Canadian', 'Mexico': 'Mexican', 'Colombia': 'Colombian',
        'Brazil': 'Brazilian', 'Peru': 'Peruvian', 'Argentina': 'Argentinian',
        'Chile': 'Chilean', 'Guatemala': 'Guatemalan', 'Pakistan': 'Pakistani',
        'Taiwan': 'Taiwanese', 'India': 'Indian', 'China': 'Chinese',
    }.get(location)
    if demonym:
        aka.append(demonym)
    if 1001 <= int(code) <= 1037:
        aka += ['Papua New Guinea', 'PNG']
    if code in ('1041', '1042'):
        aka.append('Samoa' if code == '1041' else 'New Zealand')
    if code in ('1277', '1280'):
        aka.append('Ethiopian Jewish' if code == '1277' else 'Yemenite Jewish')
    return dict(id='ms' + code, label=label, name=NAMES.get(code, readable(label)),
                where=where, region=group, regionId=region_id, n=n, origin=origin,
                lat=float(lat), lon=float(lon), approximate=code in APPROX, aka=aka)


def estimates(genotypes, groups, sizes):
    # Each valid locus contributes once to the pair's denominator. Zero
    # frequency vectors exclude failed calls from both matrix products.
    n = len(sizes)
    frequencies, heterozygosity, valid = [], [], []
    for calls in genotypes.T:
        called = calls != -9
        alleles, index = np.unique(calls[called], return_inverse=True)
        counts = np.zeros((n, len(alleles)))
        np.add.at(counts, (groups[called], index), 1)
        total = counts.sum(axis=1)
        ok = total >= 2 * sizes * 0.8
        freq = counts / np.maximum(1, total[:, None])
        freq[~ok] = 0
        frequencies.append(freq)
        heterozygosity.append((1 - (freq * freq).sum(axis=1)) * total / np.maximum(1, total - 1) * ok)
        valid.append(ok)
    f = np.hstack(frequencies)
    v = np.array(valid, dtype=float)
    shared = v.T @ v
    between = shared - f @ f.T
    within = np.array(heterozygosity).T @ v
    fst = 1 - (within + within.T) / (2 * between)
    return fst, shared.astype(int)


def build(path):
    if hashlib.sha256(path.read_bytes()).hexdigest() != SHA256:
        raise ValueError('Expected the Stanford File S1 archive, version 1.1')
    with zipfile.ZipFile(path) as z:
        def lines(part):
            return z.read('pembertonEtAl2013.' + part).decode('ascii').splitlines()[1:]
        coords = {r[0]: r for r in (s.split('\t') for s in lines('coordinates.txt'))}
        keep = {tuple(r[:2]) for r in (s.split() for s in lines('subsets.txt')) if r[16] == '1'}
        by_code = {}
        lines_stru = iter(lines('MS5795.stru'))
        for one, two in zip(lines_stru, lines_stru):
            k, l = one.split(maxsplit=5), two.split(maxsplit=5)
            assert k[:5] == l[:5]
            if tuple(k[:2]) in keep:
                keep.remove(tuple(k[:2]))
                by_code.setdefault(k[1], []).extend((k[-1], l[-1]))
        assert not keep and sum(map(len, by_code.values())) == 5435 * 2
    ids = sorted((k for k, v in by_code.items() if len(v) >= 12), key=int)
    sizes = np.array([len(by_code[k]) // 2 for k in ids])
    pops = [metadata(coords[k], int(n)) for k, n in zip(ids, sizes)]
    calls = np.fromstring(' '.join(r for k in ids for r in by_code[k]), sep=' ', dtype=np.int16)
    fst, shared = estimates(calls.reshape(-1, 645), np.repeat(np.arange(len(ids)), 2 * sizes), sizes)
    pairs = np.triu_indices(len(ids), 1)
    assert np.isfinite(fst).all() and np.allclose(fst, fst.T) and shared.min() >= 300
    print(len(ids), 'samples,', sizes.sum(), 'people,', len(pairs[0]), 'pairs,',
          shared[pairs].min(), 'to', shared[pairs].max(), 'markers, min Fst', fst[pairs].min())
    out = dict(pops=pops, fst=fst[pairs].round(5).tolist(), markers=shared[pairs].tolist())
    target = Path(__file__).resolve().parents[1] / 'public/data/communities.json'
    target.write_text(json.dumps(out, separators=(',', ':')))


if __name__ == '__main__':
    build(Path(sys.argv[1]))
