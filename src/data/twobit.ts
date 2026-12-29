// Reads letters straight out of UCSC's hg38.2bit with HTTP Range requests, so the site never ships 3 billion letters.
// Format: https://genome.ucsc.edu/FAQ/FAQformat.html#format7
const BLOCK = 64 * 1024;          // 64 kB = 262,144 letters
const MAX_BLOCKS = 48;            // about 3 MB of recently seen sequence
const RETRY_MS = 4000;            // after a failure, leave the network alone for a moment

interface Head { size: number; nStart: Uint32Array; nSize: Uint32Array; dna: number; }

export function createTwoBit(url: string) {
  let index: Promise<Map<string, number>> | null = null, downUntil = 0;
  const heads = new Map<string, Promise<Head>>();
  const blocks = new Map<number, Promise<Uint8Array>>();

  async function range(from: number, length: number): Promise<Uint8Array> {
    if (Date.now() < downUntil) throw new Error('sequence server resting');
    try {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 15000);
      try {
        const r = await fetch(url, { headers: { Range: `bytes=${from}-${from + length - 1}` }, signal: ctl.signal });
        // A server that ignores Range would send all 800 MB: refuse it.
        if (r.status !== 206) { ctl.abort(); throw new Error(`range request got ${r.status}`); }
        return new Uint8Array(await r.arrayBuffer());
      } finally { clearTimeout(timer); }
    } catch (e) { downUntil = Date.now() + RETRY_MS; globalThis.dispatchEvent?.(new Event('unravel:offline')); throw e; }
  }
  /** Cached until it fails, so a failed load can be tried again. */
  function keep<K, V>(map: Map<K, Promise<V>>, k: K, make: () => Promise<V>): Promise<V> {
    let p = map.get(k);
    if (!p) { p = make(); map.set(k, p); p.catch(() => { if (map.get(k) === p) map.delete(k); }); }
    return p;
  }

  function readIndex(): Promise<Map<string, number>> {
    index ??= range(0, 16 * 1024).then((b) => {
      const v = new DataView(b.buffer), out = new Map<string, number>();
      if (v.getUint32(0, true) !== 0x1a412743) throw new Error('not a 2bit file');
      const n = v.getUint32(8, true);
      let p = 16;
      for (let i = 0; i < n && p < b.length; i++) {
        const len = b[p]; if (p + 5 + len > b.length) break;
        out.set(String.fromCharCode(...b.subarray(p + 1, p + 1 + len)), v.getUint32(p + 1 + len, true)); p += 5 + len;
      }
      return out;
    }).catch((e) => { index = null; throw e; });
    return index;
  }

  const head = (chrom: string): Promise<Head> => keep(heads, chrom, async () => {
    const off = (await readIndex()).get(`chr${chrom}`);
    if (off === undefined) throw new Error(`chr${chrom} not in file`);
    // N blocks come first, and are few. Mask (lowercase) blocks are many and not needed: skip past them by count.
    let b = await range(off, 16 * 1024);
    let v = new DataView(b.buffer);
    const size = v.getUint32(0, true), nb = v.getUint32(4, true), maskAt = 8 + nb * 8;
    if (maskAt + 4 > b.length) { b = await range(off, maskAt + 4); v = new DataView(b.buffer); }
    const ints = (at: number): Uint32Array => Uint32Array.from({ length: nb }, (_, i) => v.getUint32(at + i * 4, true));
    return { size, nStart: ints(8), nSize: ints(8 + nb * 4), dna: off + maskAt + 4 + v.getUint32(maskAt, true) * 8 + 4 };
  });

  /** Neighbouring blocks that are missing are fetched in one request. */
  function load(first: number, last: number): Promise<Uint8Array>[] {
    for (let i = first; i <= last; i++) {
      if (blocks.has(i)) continue;
      let j = i; while (j < last && !blocks.has(j + 1)) j++;
      const run = range(i * BLOCK, (j - i + 1) * BLOCK), a = i;
      for (let k = i; k <= j; k++) void keep(blocks, k, () => run.then((b) => b.slice((k - a) * BLOCK, (k - a + 1) * BLOCK)));
      i = j;
    }
    const out: Promise<Uint8Array>[] = [];
    for (let i = first; i <= last; i++) { const p = blocks.get(i)!; blocks.delete(i); blocks.set(i, p); out.push(p); } // newest last
    for (const k of blocks.keys()) { if (blocks.size <= Math.max(MAX_BLOCKS, out.length)) break; blocks.delete(k); }
    return out;
  }

  /** 1-based, inclusive, and already inside the chromosome. Rejects if the network fails. */
  return async function read(chrom: string, start: number, end: number): Promise<string> {
    const h = await head(chrom), a = start - 1, b = Math.min(end, h.size);
    const byte0 = h.dna + (a >> 2), byte1 = h.dna + ((b - 1) >> 2), first = Math.floor(byte0 / BLOCK);
    const got = await Promise.all(load(first, Math.floor(byte1 / BLOCK)));
    const out = new Uint8Array(b - a);
    for (let i = a; i < b; i++) {
      const at = h.dna + (i >> 2), blk = got[Math.floor(at / BLOCK) - first];
      out[i - a] = 'TCAG'.charCodeAt((blk[at % BLOCK] >> (6 - 2 * (i & 3))) & 3);
    }
    for (let i = 0; i < h.nStart.length; i++) {
      const s = Math.max(a, h.nStart[i]), e = Math.min(b, h.nStart[i] + h.nSize[i]);
      if (s < e) out.fill(78, s - a, e - a);
    }
    let str = ''; for (let i = 0; i < out.length; i += 8192) str += String.fromCharCode(...out.subarray(i, i + 8192));
    return str;
  };
}
