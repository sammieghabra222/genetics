// Thin wrappers over three.js: each draws itself plus a flat offset drop shadow.
import {
  BufferAttribute, BufferGeometry, CanvasTexture, DataTexture, FloatType, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry,
  LinearFilter, LinearMipmapLinearFilter, Mesh, NearestFilter, RGBAFormat, Scene, ShaderMaterial, UnsignedByteType, Vector2, Vector3, Vector4,
  type IUniform,
} from 'three';
import * as G from './glsl';
import { BAND_W, BASE_COLORS } from './color';

export type Uniforms = Record<string, IUniform>;
export const shared = (): Uniforms => ({
  uVP: { value: new Vector4() }, uShOff: { value: new Vector2(8, -10) }, uShCol: { value: new Vector3() },
  uWave: { value: new Vector4(6, 0, 0, 1000) },
});

function mat(vs: string, fs: string, uniforms: Uniforms, o: { shadow?: boolean; blend?: boolean; depthWrite?: boolean } = {}) {
  return new ShaderMaterial({
    glslVersion: GLSL3, vertexShader: vs, fragmentShader: fs,
    uniforms: { ...uniforms, uShadow: { value: o.shadow ? 1 : 0 } },
    transparent: !!o.blend && !o.shadow, alphaToCoverage: !!o.blend && !!o.shadow, // shadows stay in the opaque pass so nothing they fall behind is covered
    depthTest: !o.shadow, depthWrite: o.shadow ? false : o.depthWrite ?? true,
  });
}
function add(scene: Scene, g: BufferGeometry, m: ShaderMaterial, order: number) {
  const mesh = new Mesh(g, m);
  mesh.frustumCulled = false; mesh.renderOrder = order; mesh.matrixAutoUpdate = false;
  scene.add(mesh);
  return mesh;
}
function floatTex(data: Float32Array, w: number, h: number) {
  const t = new DataTexture(data, w, h, RGBAFormat, FloatType);
  t.minFilter = t.magFilter = NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
}
export function bandsTex(data: Uint8Array, rows: number) {
  const t = new DataTexture(data as Uint8Array<ArrayBuffer>, BAND_W, rows, RGBAFormat, UnsignedByteType);
  t.minFilter = t.magFilter = LinearFilter; t.needsUpdate = true;
  return t;
}

/** A yarn: `cap` samples of centre line, 12 floats each: xyz radius | normal xyz, twist | band u, row, coil shading, along. */
export class Yarn {
  data: Float32Array; tex: DataTexture; geo: InstancedBufferGeometry; flat: InstancedBufferGeometry;
  main: Mesh; shadow: Mesh; fuzz: Mesh; u: Uniforms;
  private W = 1536; private sent = false;
  constructor(scene: Scene, base: Uniforms, cap: number, ring: number, bands: DataTexture, rows: number, xf: DataTexture | null, order: number, shadowRing = ring) {
    const h = Math.ceil((cap * 3) / this.W);
    this.data = new Float32Array(this.W * h * 4);
    this.tex = floatTex(this.data, this.W, h);
    this.geo = this.tube(ring); this.flat = this.tube(shadowRing); // shadows get away with a coarse tube
    this.u = {
      ...base, uPath: { value: this.tex }, uXf: { value: xf }, uW: { value: this.W }, uBase: { value: 0 }, uLobe: { value: 1 },
      uXform: { value: xf ? 1 : 0 }, uPly: { value: 1 }, uSkip: { value: -1 }, uBands: { value: bands }, uRows: { value: rows }, uDim: { value: 0 }, uPlyTint: { value: 0 },
    };
    const flat = { ...this.u, uShell: { value: 0 } };
    this.shadow = add(scene, this.flat, mat(G.YARN_V, G.YARN_F, flat, { shadow: true }), -10);
    this.main = add(scene, this.geo, mat(G.YARN_V, G.YARN_F, flat), order);
    this.fuzz = add(scene, this.geo, mat(G.YARN_V, G.YARN_F, { ...this.u, uShell: { value: 1 } }, { blend: true, depthWrite: false }), 20 + order);
  }
  private tube(ring: number) {
    const pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= ring; i++) pos.push(0, (i / ring) * Math.PI * 2, 0, 1, (i / ring) * Math.PI * 2, 0);
    for (let i = 0; i < ring; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx); g.instanceCount = 0;
    return g;
  }
  range(from: number, count: number) { this.u.uBase.value = from; this.geo.instanceCount = this.flat.instanceCount = Math.max(0, count); }
  visible(v: boolean, fuzz = v) { this.main.visible = this.shadow.visible = v; this.fuzz.visible = v && fuzz; }
  upload(samples: number) {
    // only the rows in use
    this.tex.clearUpdateRanges();
    if (this.sent) for (let r = 0, rows = Math.ceil((samples * 3) / this.W); r < rows; r++) this.tex.addUpdateRange(r * this.W * 4, this.W * 4);
    this.sent = true; this.tex.needsUpdate = true;
  }
}

/** Generic instanced batch with interleaved per-instance vec4s. */
export class Batch {
  arr: Record<string, Float32Array> = {}; attrs: InstancedBufferAttribute[] = [];
  geo = new InstancedBufferGeometry(); meshes: Mesh[] = []; count = 0;
  constructor(scene: Scene, uniforms: Uniforms, vs: string, fs: string, shape: { pos: number[]; idx: number[] }, public cap: number,
    attrs: [string, number][], o: { order: number; blend?: boolean; depthWrite?: boolean }) {
    this.geo.setAttribute('position', new BufferAttribute(new Float32Array(shape.pos), 3));
    this.geo.setIndex(shape.idx);
    for (const [name, size] of attrs) {
      const a = new InstancedBufferAttribute(new Float32Array(cap * size), size);
      a.setUsage(35048); this.arr[name] = a.array as Float32Array; this.attrs.push(a); this.geo.setAttribute(name, a);
    }
    this.geo.instanceCount = 0;
    this.meshes = [
      add(scene, this.geo, mat(vs, fs, uniforms, { shadow: true, blend: o.blend }), -10),
      add(scene, this.geo, mat(vs, fs, uniforms, { blend: o.blend, depthWrite: o.depthWrite }), o.order),
    ];
  }
  flush() {
    this.geo.instanceCount = this.count;
    for (const m of this.meshes) m.visible = this.count > 0;
    if (this.count) for (const a of this.attrs) { a.clearUpdateRanges(); a.addUpdateRange(0, this.count * a.itemSize); a.needsUpdate = true; }
  }
}
export const quad = { pos: [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], idx: [0, 1, 2, 0, 2, 3] };
export function sleeveShape(rows: number, ring: number) {
  const pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= ring; j++) pos.push(i / rows, (j / ring) * Math.PI * 2, 0);
  for (let i = 0; i < rows; i++) for (let j = 0; j < ring; j++) { const a = i * (ring + 1) + j, b = a + ring + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  return { pos, idx };
}
export function makeSleeves(scene: Scene, base: Uniforms, cap: number, rows: number, ring: number) {
  const vs = G.SLEEVE_V.replace('ROWS.', rows + '.');
  return new Batch(scene, base, vs, G.SLEEVE_F, sleeveShape(rows, ring), cap, [['a0', 4], ['a1', 4], ['a2', 4]], { order: 2 });
}
export function makeBeads(scene: Scene, base: Uniforms, cap: number, atlas: CanvasTexture) {
  const u = { ...base, uAtlas: { value: atlas }, uCol: { value: BASE_COLORS.map(c => new Vector3(...c)) } };
  return new Batch(scene, u, G.BEAD_V, G.BEAD_F, quad, cap, [['b0', 4], ['b1', 4], ['b2', 4]], { order: 30, blend: true });
}
export function makePins(scene: Scene, base: Uniforms, cap: number) {
  return new Batch(scene, base, G.PIN_V, G.PIN_F, quad, cap, [['p0', 4], ['p1', 4], ['p2', 1]], { order: 40, blend: true, depthWrite: false });
}
export function makeGround(scene: Scene) {
  const u = { uG: { value: new Vector3() } };
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(quad.pos), 3)); g.setIndex(quad.idx);
  const m = add(scene, g, new ShaderMaterial({ glslVersion: GLSL3, vertexShader: G.BG_V, fragmentShader: G.BG_F, uniforms: u, depthTest: false, depthWrite: false }), -100);
  return { u, mesh: m };
}
export function xfTex(n: number) { const data = new Float32Array(n * 2 * 4); return { data, tex: floatTex(data, n, 2) }; }

export function letterAtlas(): { tex: CanvasTexture; ready: Promise<void> } {
  const S = 256, cv = document.createElement('canvas'); cv.width = S * 5; cv.height = S;
  const tex = new CanvasTexture(cv); tex.minFilter = LinearMipmapLinearFilter; tex.magFilter = LinearFilter; tex.anisotropy = 4;
  const draw = () => {
    const c = cv.getContext('2d')!;
    c.fillStyle = '#000'; c.fillRect(0, 0, cv.width, S); c.fillStyle = '#fff';
    c.font = `${S * 0.82}px "Bagel Fat One", "Arial Rounded MT Bold", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    'ACGTN'.split('').forEach((ch, i) => {
      const m = c.measureText(ch);
      c.fillText(ch, S * (i + 0.5) + (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2, S / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
    });
    tex.needsUpdate = true;
  };
  draw();
  const ready = document.fonts.load('64px "Bagel Fat One"', 'ACGTN').then(draw, () => {});
  return { tex, ready };
}
