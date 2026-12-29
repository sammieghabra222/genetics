import { clamp, rgb } from './dom';
import type { ChromId } from '../types';

const ORDER = [...Array.from({ length: 22 }, (_, i) => String(i + 1)), 'X', 'Y'];
let dye = (id: ChromId): string => {
  const i = Math.max(0, ORDER.indexOf(id));
  return `hsl(${(i * 137.5) % 360} 72% 58%)`;
};
/** main.ts hands over the engine's own dye function so panels match the yarn. */
export const useDyes = (fn: (id: ChromId) => string): void => { dye = fn; };

const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
export function dyeHex(id: ChromId): string {
  probe.fillStyle = '#888';
  probe.fillStyle = dye(id);
  const v = String(probe.fillStyle);
  return v.startsWith('#') ? v.slice(0, 7) : '#8888aa';
}
const lum = (hex: string): number => {
  const [r, g, b] = rgb(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Ink or cream, whichever reads better on this dye. */
export function inkOn(hex: string): string {
  const l = lum(hex), ink = lum('#2B1744'), cream = lum('#FFF6E9');
  return (l + 0.05) / (ink + 0.05) >= (cream + 0.05) / (l + 0.05) ? '#2B1744' : '#FFF6E9';
}
/** Lift a dye until ink text passes AA on it. */
export function paperDye(id: ChromId): string {
  const [r, g, b] = rgb(dyeHex(id));
  for (let t = 0.12; t < 1; t += 0.06) {
    const hex = '#' + [r, g, b].map((v) => clamp(Math.round(v + (255 - v) * t), 0, 255).toString(16).padStart(2, '0')).join('');
    if ((lum(hex) + 0.05) / (lum('#2B1744') + 0.05) >= 6) return hex;
  }
  return '#FFFDF8';
}
export const BASE_COLOR: Record<string, string> = { A: '#FF6B4A', T: '#FFC93C', G: '#3DBE8B', C: '#4C7DFF', N: '#B9B2C6' };
export const PAIR: Record<string, string> = { A: 'T', T: 'A', G: 'C', C: 'G', N: 'N' };
