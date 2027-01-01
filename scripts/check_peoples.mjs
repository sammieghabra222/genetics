import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false, logLevel: 'error', server: { middlewareMode: true, ws: false, watch: null },
  appType: 'custom', optimizeDeps: { noDiscovery: true },
});
const original = globalThis.fetch;
try {
  globalThis.fetch = async (url) => new Response(await readFile(new URL('../public' + url, import.meta.url)));
  const { loadCommunities, loadRegional, loadPeoples, southernPanel } = await vite.ssrLoadModule('/src/ui/peoples/data.ts');
  const panels = await Promise.all([loadCommunities(), loadRegional(), loadPeoples(), southernPanel()]);
  const [communities, region, world, southern] = panels;
  const { compareDistances, fstPercent } = await vite.ssrLoadModule('/src/ui/peoples/comparison.ts');
  assert.equal(fstPercent(region, 0.002), '0.2%');
  assert.equal(fstPercent(southern, 0.0005), '0.05%');
  assert.equal(fstPercent(communities, 0.00001), '0.001%');
  assert.equal(fstPercent(world, 0.11798), '11.798%');
  assert.deepEqual(panels.map((p) => p.pops.length), [258, 101, 76, 8]);
  const ids = new Set();
  for (const d of panels) {
    for (const [i, p] of d.pops.entries()) {
      assert.match(p.id, /^[a-z0-9]+$/);
      assert(!ids.has(p.id));
      ids.add(p.id);
      assert(Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180);
      assert.equal(d.dist(i, i), 0);
      assert.equal(d.neighbours(i).length, d.pops.length - 1);
      let prev = -Infinity;
      for (const { j, d: distance } of d.neighbours(i)) {
        assert(j !== i && Number.isFinite(distance) && distance >= prev && Math.abs(distance) <= 1);
        assert.equal(d.dist(j, i), distance);
        const percent = fstPercent(d, distance);
        if (distance <= 0) assert.equal(percent, '≈0%');
        else assert(Math.abs(parseFloat(percent) / 100 - distance) < 1e-10);
        if (d === communities) assert(d.markers(i, j) >= 442 && d.markers(i, j) <= 645);
        if (d === region) assert(d.error(i, j) >= 0 && d.error(i, j) === d.error(j, i));
        prev = distance;
      }
    }
  }
  const { loadAtlas, areas, histories, searchAtlas, sharedSamples, areaSamples } = await vite.ssrLoadModule('/src/ui/peoples/atlas.ts');
  const { entries, byId, places } = await loadAtlas(panels);
  assert.equal(entries.length, 2679);
  assert.equal(entries.filter((e) => e.kind === 'dna').length, 377);
  assert.equal(new Set(entries.map((e) => e.id)).size, entries.length);
  assert.equal(byId.size, ids.size + 764 + 1428 + 141);
  for (const entry of entries) {
    assert.match(entry.id, /^[a-z0-9]+$/);
    const { zone, lat, lon } = places[entry.place];
    assert(areas.some(([area]) => area === zone) && histories[zone]);
    assert(Math.abs(lat) <= 90 && Math.abs(lon) <= 180);
    assert.equal(entry.samples.length > 0, entry.kind === 'dna');
    for (const { panel, i } of entry.samples) assert.equal(byId.get(panel.pops[i].id), entry);
  }
  const hits = (q, all = false) => searchAtlas(entries, q).filter((e) => all || e.kind === 'dna').map((e) => e.id);
  for (const q of ['Syrian Sunni', 'Sunni Syrian', 'سوري سني']) {
    assert.deepEqual(hits(q, true), ['epr65202000']);
    assert.deepEqual(hits(q), []);
  }
  assert.deepEqual(hits('Syria'), ['hosyrian']);
  assert.deepEqual(hits('Assyrian'), ['hoassyrian']);
  assert.deepEqual(hits('Maasai').sort(), ['ms1108', 'ms1214', 'ms1215']);
  assert.deepEqual(hits('Maasai Kenya').sort(), ['ms1214', 'ms1215']);
  assert.deepEqual(hits('Maori'), ['ms1042']);
  assert.equal(hits('Baining').length, 3);
  assert.equal(hits('Lebanese').length, 3);
  assert.deepEqual(hits('Muslim Lebanese'), ['holebanesemuslim']);
  assert.deepEqual(hits('unknown group', true), []);
  assert.equal(hits('Yoruba').length, 1);
  assert.equal(hits('Iraqi Kurdish', true).includes('meiraqikurds'), true);
  assert.equal(byId.get('gasp63').research.n, 152);
  assert.equal(entries.filter((e) => e.kind === 'study').length, 110);
  assert.equal(entries.filter((e) => e.research).length, 141);
  assert.equal(byId.get('ms465').samples.length, 5);
  const pairs = (a, b) => sharedSamples(byId.get(a), byId.get(b));
  assert(pairs('ms465', 'gbr').every((pair) => pair.panel === world));
  assert.equal(pairs('ms465', 'gbr').length, 2);
  assert.deepEqual(pairs('hosyrian', 'ms1214'), []);
  assert.deepEqual(pairs('epr65202000', 'hohan'), []);
  assert.equal(hits('Han Chinese')[0], 'ms601');
  assert.equal(hits('Ancient DNA').length, 19);
  assert.deepEqual(areaSamples(entries, searchAtlas(entries, 'Sunni Syrian')).map((e) => e.id), ['hosyrian']);
  for (const han of ['hohan', 'ms601', 'han', 'chb', 'gasp58']) {
    assert.equal(byId.get(han), byId.get('hohan'));
    for (const ids of [[han, 'hosyrian'], ['hosyrian', han]]) {
      const results = pairs(...ids);
      assert.equal(results.length, 1);
      const [{ panel, a, b }] = results;
      assert.equal(panel, region);
      assert.equal(panel.dist(a, b), 0.102);
      assert.equal(panel.error(a, b), 0.001);
      assert.equal(fstPercent(panel, panel.dist(a, b)), '10.2%');
    }
  }
  assert.deepEqual(pairs('chs', 'hosyrian'), []);
  assert.deepEqual(pairs('ms602', 'hosyrian'), []);
  assert.equal(pairs('hohan', 'ms465').length, 7);
  assert.equal(panels.reduce((sum, p) => sum + p.pops.length * (p.pops.length - 1) / 2, 0), 41081);
  assert.equal(southern.dist(6, 7), 0.0005);
  assert.equal(southern.dist(0, 2), 0.0006);
  assert.equal(southern.dist(4, 3), 0.0046);
  const index = (panel, id) => panel.pops.findIndex((p) => p.id === id);
  const a = index(region, 'holebanesemuslim'), b = index(region, 'hosyrian');
  const pair = compareDistances(region, a, b);
  assert.equal(pair.distance, 0.002);
  assert.deepEqual([pair.smaller, pair.equal, pair.larger, pair.total], [58, 90, 4902, 5050]);
  assert.equal(pair.references.length, 99);
  assert(pair.references.every(({ k }) => k !== a && k !== b));
  const values = ({ k, left, right }) => [region.pops[k].name, left, right];
  assert.deepEqual(values(pair.similar), ['Palestinian', 0.004, 0.004]);
  assert.deepEqual(values(pair.contrast), ['Yoruba', 0.133, 0.126]);
  assert.deepEqual(values(pair.references.find(({ k }) => k === index(region, 'holebanesechristian'))), ['Lebanese Christian', 0.001, 0.004]);
  assert.deepEqual(values(pair.references.find(({ k }) => k === index(region, 'hojordanian'))),
    ['Jordanian', 0.001, 0.002]);
  const reversed = compareDistances(region, b, a);
  for (const key of ['similar', 'contrast']) {
    const { left, right, ...rest } = pair[key];
    assert.deepEqual(reversed[key], { ...rest, left: right, right: left });
  }
  for (const panel of panels) {
    const result = compareDistances(panel, 0, 1);
    assert.equal(result.total, panel.pops.length * (panel.pops.length - 1) / 2);
    assert(result.equal >= 1);
    assert(result.references.every(({ gap }) => gap >= result.similar.gap && gap <= result.contrast.gap));
  }
  assert.equal(region.dist(index(region, 'hosyrian'), index(region, 'holebanese')), 0.001);
  assert.equal(region.dist(index(region, 'hosyrian'), index(region, 'hojordanian')), 0.002);
  assert.equal(region.error(index(region, 'hosyrian'), index(region, 'hojordanian')), 0);
  assert.equal(communities.pops.reduce((sum, p) => sum + p.n, 0), 5397);
  assert.equal(communities.dist(index(communities, 'ms1214'), index(communities, 'ms1108')).toFixed(4), '0.0009');
  assert.equal(world.compare(1, 2).hist.reduce((a, b) => a + b), 15185);
  console.log(`Verified ${ids.size} study samples, all within-study distances and search fixtures`);
} finally {
  globalThis.fetch = original;
  await vite.close();
}
