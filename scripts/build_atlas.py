"""Rebuild the atlas directory from pinned public sources. See docs/DATA.md."""
import csv
import hashlib
import json
from pathlib import Path
import re
import sys
import zipfile
from xml.etree import ElementTree as ET

OUT = Path(__file__).resolve().parents[1] / 'public/data'


def source(folder, name, sha):
    path = folder / name
    if hashlib.sha256(path.read_bytes()).hexdigest() != sha:
        raise ValueError(f'Unexpected version of {name}')
    return path.read_text(encoding='utf-8')


# ETH state names with no direct match in Natural Earth.
CODES = {
    'Congo': 'COG', 'Congo, Democratic Republic of (Zaire)': 'COD',
    'Bosnia-Herzegovina': 'BIH', 'Cape Verde': 'CPV', "Cote D'Ivoire": 'CIV',
    'East Timor': 'TLS', 'German Federal Republic': 'DEU', 'Italy/Sardinia': 'ITA',
    "Korea, People's Republic of": 'PRK', 'Korea, Republic of': 'KOR',
    'Kyrgyz Republic': 'KGZ', 'Macedonia': 'MKD', 'Rumania': 'ROU',
    'Surinam': 'SUR', 'Swaziland': 'SWZ', 'Vietnam, Democratic Republic of': 'VNM',
    'United States of America': 'USA', 'Brunei': 'BRN', 'Laos': 'LAO',
    'Russia': 'RUS', 'Gambia': 'GMB',
}
AREAS = {
    'Northern America': 'North America', 'Central America': 'North America',
    'Caribbean': 'North America', 'South America': 'South America',
    'Northern Africa': 'West Asia & North Africa', 'Western Asia': 'West Asia & North Africa',
    'Central Asia': 'South & Central Asia', 'Southern Asia': 'South & Central Asia',
    'Eastern Asia': 'East & Southeast Asia', 'South-Eastern Asia': 'East & Southeast Asia',
    'Australia and New Zealand': 'Oceania', 'Melanesia': 'Oceania', 'Polynesia': 'Oceania',
    'Micronesia': 'Oceania',
}


def simplify(points):
    """Keep coastline detail to about a tenth of a degree at atlas zoom."""
    x, y = points[0]
    dx, dy = points[-1][0] - x, points[-1][1] - y
    length = dx * dx + dy * dy or 1
    far, index = 0.12 ** 2, None
    for i, (a, b) in enumerate(points[1:-1], 1):
        u = max(0, min(1, ((a-x)*dx + (b-y)*dy) / length))
        d = (a-x-u*dx)**2 + (b-y-u*dy)**2
        if d > far:
            far, index = d, i
    if index is None:
        return [points[0], points[-1]]
    return simplify(points[:index+1])[:-1] + simplify(points[index:])


def geography(features):
    places, rings, outlines = {}, [], {}
    for feature in features:
        p, geo = feature['properties'], feature['geometry']
        code = p['ADM0_A3']
        region = AREAS.get(p['SUBREGION'], p['REGION_UN'])
        if code == 'IRN':
            region = 'West Asia & North Africa'
        places[code] = dict(name=p['NAME_LONG'], zone=region, lat=round(p['LABEL_Y'], 2),
                            lon=round(p['LABEL_X'], 2), aka=[p['NAME'], p['NAME_AR']])
        polygons = geo['coordinates'] if geo['type'] == 'MultiPolygon' else [geo['coordinates']]
        for polygon in polygons:
            ring = polygon[0]
            x, y = zip(*ring)
            rings.append((min(x), max(x), min(y), max(y), ring, code))
            simple = simplify(ring)
            if len(simple) >= 4 and code != 'ATA':
                path = 'M' + ' '.join(f'{(a+180)/.36:.1f},{(90-b)/.36:.1f}' for a, b in simple[:-1]) + 'Z'
                outlines[code] = outlines.get(code, '') + path

    def locate(y, x):
        for left, right, bottom, top, ring, code in rings:
            if not (left <= x <= right and bottom <= y <= top):
                continue
            inside = False
            for (a, b), (c, d) in zip(ring, ring[1:]):
                if (b > y) != (d > y) and x < (c-a)*(y-b)/(d-b)+a:
                    inside = not inside
            if inside:
                return code
        return None
    return places, locate, outlines


def genome_asia(folder, names):
    path = folder / 'unravel-genomeasia.xlsx'
    if hashlib.sha256(path.read_bytes()).hexdigest() != '4a928f242c6cfe6aa4472a0531832951e1fadea7a2b186f63e83045c2656ecaa':
        raise ValueError('Expected GenomeAsia Table S1a from PMC7054211.1')
    with zipfile.ZipFile(path) as z:
        strings = [''.join(t.itertext()) for t in ET.fromstring(z.read('xl/sharedStrings.xml'))]
        root = ET.fromstring(z.read('xl/worksheets/sheet2.xml'))
    labels = {'Kyrgyzystan': 'KGZ', 'Korea': 'kpen', 'KOREA': 'kpen', 'USA': 'USA'}
    labels.update(names)
    rows = {}
    for row in root.findall('.//{*}row'):
        cells = {}
        for c in row.findall('{*}c'):
            value = c.findtext('{*}v')
            if value is not None:
                cells[c.get('r')[0]] = strings[int(value)] if c.get('t') == 's' else value
        label = cells.get('D', '')
        if cells.get('B') not in ('SAS', 'SEA', 'NEA', 'OCE') or not label or label.isupper():
            continue
        code = labels[cells['C']]
        name = re.sub(r'(?<=[a-z])(?=[A-Z])', ' ', label)
        key = code, name
        if key not in rows:
            rows[key] = dict(id='gasp'+row.get('r'), name=name, place=code, n=0, study='gasp')
        rows[key]['n'] += int(cells['F'])
    return list(rows.values())


def build(folder):
    geo = source(folder, 'unravel-countries.json', '3e458fc036ad0a66411f2c1e6cac49c5d7bfb81cb1123bc513b22511a2b7fdeb')
    places, locate, outlines = geography(json.loads(geo)['features'])
    names = {v['name']: k for k, v in places.items()}
    names.update(CODES)
    places['RUS']['name'] = 'Russia'
    places['KOR']['name'] = 'South Korea'
    places['PRK']['name'] = 'North Korea'
    places['TUR']['aka'].append('Türkiye')
    places['USA']['aka'].extend(['America', 'USA'])
    places['GBR']['aka'].extend(['UK', 'Britain'])
    epr = source(folder, 'unravel-epr.csv', '8b4637484fb0963e6fc72306139deab655145589c9c851f312e8b231ca66cbd7')
    places['kpen'] = dict(name='Korean Peninsula', zone='East & Southeast Asia', lat=38, lon=127, aka=['Korea'])
    studies = genome_asia(folder, names)
    # Almarri et al. Figure 1A. Preserve study labels without inferring subgroup distances.
    for name, place in [('Iraqi Arabs', 'IRQ'), ('Iraqi Kurds', 'IRQ'), ('Emirati', 'ARE'), ('Yemeni', 'YEM')]:
        studies.append(dict(id='me'+name.lower().replace(' ', ''), name=name, place=place, study='almarri'))
    groups = []
    for row in csv.DictReader(epr.splitlines()):
        name = row['group'].strip()
        # Skip catch-all and colour-only categories, including residual labels.
        if row['to'] != '2023' or re.match(r'^(other\b|others\b|whites\b|blacks$|indigenous peoples$)', name, re.I):
            continue
        state = row['statename']
        code = names.get(state) or names[state.split(' (')[0]]
        groups.append(dict(id='epr'+row['gwgroupid'], name=name, place=code))

    raw = source(folder, 'unravel-dplace-societies.csv', 'b8ccd185c28fe428c8e8d3588bb3cfc1b8eef220c34f219d60ef81ab90cac4e0')
    societies = {}
    order = ['ea', 'sccs', 'binford', 'wnai']
    records = [dict(r, line=i) for i, r in enumerate(csv.DictReader(raw.splitlines()), 2)
               if r['type'] == 'society' and r['xd_id']]
    for row in sorted(records, key=lambda r: order.index(r['Contribution_ID'].split('-')[-1])):
        key = row['xd_id']
        aliases = [s.strip() for s in row['alt_names_by_society'].split(';') if s.strip()]
        if key in societies:
            record = societies[key]
            record['aka'] = sorted(set(record['aka'] + [row['Name']] + aliases) - {record['name']})
            continue
        lat, lon = round(float(row['Latitude']), 3), round(float(row['Longitude']), 3)
        code = locate(lat, lon)
        if not code:
            # Offshore, rounded or small-island points keep the original source region.
            area = row['region']
            code = 'dp' + re.sub('[^a-z]', '', area.lower())
            if 'Africa' in area:
                zone = 'West Asia & North Africa' if area == 'Northern Africa' else 'Africa'
            elif area in ('Russian Far East', 'Indo-China', 'Malesia', 'Eastern Asia'):
                zone = 'East & Southeast Asia'
            elif area in ('Subarctic America', 'Western Canada', 'Southeastern U.S.A.'):
                zone = 'North America'
            elif area == 'Southern South America':
                zone = 'South America'
            else:
                zone = 'Oceania'
            places.setdefault(code, dict(name=area, zone=zone, lat=lat, lon=lon, aka=[]))
        societies[key] = dict(id=key, name=row['Name'], aka=aliases, place=code,
                              lat=lat, lon=lon, year=row['main_focal_year'], region=row['region'],
                              ref=row['ID'], lang=row['Glottocode'], line=row['line'])
    names.update({'the Gambia': 'GMB', 'Canary Islands': 'ESP', 'Scotland': 'GBR',
                  'Central Israel': 'ISR', 'New Guinea': 'PNG', 'New Britain': 'PNG',
                  'New Hanover': 'PNG', 'New Ireland': 'PNG', 'Bougainville': 'PNG', 'Mussau': 'PNG'})
    # Keep cross-border and diaspora labels regional instead of attributing them to a single state.
    for code, name, zone, lat, lon in [
        ('lev', 'Levant', 'West Asia & North Africa', 33, 35),
        ('cau', 'Caucasus', 'West Asia & North Africa', 43, 44),
        ('cee', 'Central and Eastern Europe', 'Europe', 51, 20),
        ('mes', 'Northern Mesopotamia', 'West Asia & North Africa', 36.5, 43),
        ('mic', 'Micronesia', 'Oceania', 7, 152),
        ('ber', 'Bering Strait region', 'North America', 65, -168),
        ('sib', 'Northeast Siberia', 'East & Southeast Asia', 66, 171),
        ('amu', 'Lower Amur region', 'East & Southeast Asia', 52, 140),
        ('kal', 'Kalahari', 'Africa', -20, 21),
        ('eeu', 'Eastern Europe', 'Europe', 55, 43),
        ('pre', 'Prehistoric Europe', 'Europe', 48, 15),
        ('sca', 'Scandinavia', 'Europe', 58, 15),
        ('ste', 'Eurasian steppe', 'South & Central Asia', 50, 51),
        ('weu', 'Western Europe', 'Europe', 47, 7),
    ]:
        places[code] = dict(name=name,zone=zone,lat=lat,lon=lon,aka=[])
        names[name] = code
    names['Southern Levant'] = 'lev'
    assigned = {}
    for file in ('peoples', 'west-eurasia', 'communities'):
        for p in json.loads((OUT / (file+'.json')).read_text())['pops']:
            label = p['where'].split(', ')[-1].split(' · ')[0]
            code = names.get(label) or locate(p['lat'], p['lon'])
            if file == 'west-eurasia' and 'Caucasus' in p['where']:
                code = 'cau'
            code = {'ms1041': 'WSM', 'ms489': 'COD'}.get(p['id'], code)
            assert code in places, p['id']
            assigned[p['id']] = code
    societies['xd586']['place'] = 'SYR'  # source identifies Syria, rounded point on the border
    used = {r['place'] for r in groups+studies+list(societies.values())} | set(assigned.values()) | {'ZAF'}
    def save(filename, obj):
        (OUT / filename).write_text(json.dumps(obj, ensure_ascii=False, separators=(',', ':')))
    print(len(groups),len(societies),len(used),len(studies))
    save('atlas-studies.json', studies)
    save('atlas-places.json',dict(outlines=outlines,places={k:v for k,v in places.items() if k in used},assigned=assigned))
    save('atlas-history.json',list(societies.values()))
    save('atlas-groups.json',groups)


if __name__ == '__main__':
    build(Path(sys.argv[1]))
