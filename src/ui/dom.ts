// Tiny DOM helpers. All text goes through text nodes, so data strings can never become markup.
type Child = Node | string | number | null | undefined | false;
type Props = Record<string, unknown>;

function apply(el: Element, props: Props | null): void {
  if (!props) return;
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'style' && typeof v === 'object') {
      for (const [p, val] of Object.entries(v as Record<string, string>)) (el as HTMLElement).style.setProperty(p, val);
    } else el.setAttribute(k, v === true ? '' : String(v));
  }
}
function add(el: Element, kids: Child[]): void {
  for (const c of kids) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
}
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  apply(el, props ?? null);
  add(el, kids);
  return el;
}
export function s<K extends keyof SVGElementTagNameMap>(tag: K, props?: Props | null, ...kids: Child[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  apply(el, props ?? null);
  add(el, kids);
  return el;
}
export const attr = (el: Element, a: Record<string, string | number>): void => {
  for (const k in a) el.setAttribute(k, String(a[k]));
};

/** Only http(s) links from the data are ever turned into anchors. */
export function link(label: string, url: string, cls = ''): HTMLElement {
  if (!/^https?:\/\//i.test(url)) return h('span', null, label);
  return h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', class: cls || null }, label);
}

const reduceQuery = matchMedia('(prefers-reduced-motion: reduce)');
export const reduced = (): boolean => reduceQuery.matches;
const phoneQuery = matchMedia('(max-width: 760px)');
export const isPhone = (): boolean => phoneQuery.matches;
export const onPhoneChange = (cb: () => void): void => phoneQuery.addEventListener('change', cb);
export const isTouch = (): boolean => matchMedia('(pointer: coarse)').matches;

export const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (t: number): number => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };

type RGB = [number, number, number];
export const rgb = (hex: string): RGB => {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
/** Blend along a list of colour stops; t runs 0..stops-1. */
export function ramp(stops: string[], t: number): string {
  const u = clamp(t, 0, stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(u));
  const a = rgb(stops[i]), b = rgb(stops[i + 1]);
  return `rgb(${a.map((v, k) => Math.round(mix(v, b[k], u - i))).join(',')})`;
}

const nf = new Intl.NumberFormat('en-GB');
export const num = (n: number): string => nf.format(Math.round(n));
/** 12,345,678 -> "12.3 million" */
export function big(n: number): string {
  const f = (v: number): string => (v >= 100 ? String(Math.round(v)) : String(+v.toPrecision(2)));
  if (n >= 999.5e6) return `${f(n / 1e9)} billion`;
  if (n >= 999500) return `${f(n / 1e6)} million`;
  if (n >= 9950) return `${f(n / 1e3)} thousand`;
  return num(n >= 100 ? +n.toPrecision(2) : n);
}
export const plural = (n: number, one: string, many = one + 's'): string => `${num(n)} ${n === 1 ? one : many}`;

/** Small hand-cut icons, drawn as thick strokes to match the type. */
const PATHS: Record<string, string> = {
  search: 'M10.5 4.5a6 6 0 1 0 0 12a6 6 0 0 0 0-12M15 15l5 5',
  close: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  arrow: 'M5 12h13M12.5 6.5L18 12l-5.5 5.5',
  out: 'M9 6h9v9M18 6L6.5 17.5',
};
export function icon(name: keyof typeof PATHS | string, size = 22): SVGSVGElement {
  return s('svg', { viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true', class: 'icon' },
    s('path', { d: PATHS[name], fill: 'none', stroke: 'currentColor', 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
}

/** Frame loop that stops itself: `step` returns false when nothing is moving. */
export function ticker(step: (dt: number, now: number) => boolean): { wake(): void; stop(): void } {
  let id = 0, last = 0, dead = false;
  const run = (now: number): void => {
    id = 0;
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;
    if (dead) return;
    if (step(dt, now)) id = requestAnimationFrame(run); else last = 0;
  };
  return {
    wake() { if (!id && !dead) id = requestAnimationFrame(run); },
    stop() { dead = true; if (id) cancelAnimationFrame(id); },
  };
}
