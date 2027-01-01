"""Import aggregate estimates from Lazaridis et al. (2016), Supplementary Table 3."""
import hashlib
import itertools
import json
from pathlib import Path
import sys
from xml.etree import ElementTree as ET
import zipfile

SHA256 = 'cfc6f6e6b4c50531ef05a532fcffad04b4478fb1b9bebe53853e59db6aba0dc6'
HERE = Path(__file__).resolve().parent


def groups():
    for line in (HERE / 'west_eurasia.txt').read_text().splitlines():
        if not line or line.startswith('#'):
            continue
        if line.startswith('['):
            region = line[1:-1]
            continue
        label, name, where, coords, aliases = line.split('|')
        lat, lon = map(float, coords.split())
        yield dict(id='ho' + label.lower().replace('_', ''), label=label, name=name,
                   where=where, region=region, lat=lat, lon=lon,
                   aka=[label.replace('_', ' ')] + list(filter(None, aliases.split(','))))


def build(path):
    if hashlib.sha256(path.read_bytes()).hexdigest() != SHA256:
        raise ValueError('Expected the PMC5003663.1 version of Supplementary Table 3')
    with zipfile.ZipFile(path) as z:
        strings = [''.join(t.itertext()) for t in ET.fromstring(z.read('xl/sharedStrings.xml'))]
        root = ET.fromstring(z.read('xl/worksheets/sheet1.xml'))
        cells = {}
        for c in root.findall('.//{*}c'):
            v = c.findtext('{*}v')
            if v is not None:
                cells[c.get('r')] = strings[int(v)] if c.get('t') == 's' else float(v)

    assert cells['A2'] == 'Fst below and its standard error above the diagonal'
    columns = {v: k[:-1] for k, v in cells.items() if k.rstrip('0123456789') + '4' == k}
    rows = {cells[f'A{i}']: i for i in range(5, 106)}
    assert columns.keys() == rows.keys()
    pops = list(groups())
    assert len({p['id'] for p in pops}) == len(pops) == len(rows)
    assert {p['label'] for p in pops} == rows.keys()
    fst, se = [], []
    for a, b in itertools.combinations(pops, 2):
        first, last = sorted((a['label'], b['label']), key=rows.get)
        fst.append(cells[columns[first] + str(rows[last])])
        se.append(cells[columns[last] + str(rows[first])])
    assert all(0 <= v <= 1 for v in fst + se)
    target = HERE.parent / 'public/data/west-eurasia.json'
    target.write_text(json.dumps(dict(pops=pops, fst=fst, se=se), separators=(',', ':')))
    print(f'{len(pops)} samples, {len(fst)} pairs')


if __name__ == '__main__':
    build(Path(sys.argv[1]))
