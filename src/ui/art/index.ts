// Outcome pictures. Each takes the number of alt copies (0, 1, 2) and moves smoothly between states.
import type { Story } from '../../types';
import { h, reduced, s, ticker } from '../dom';
import { irisArt } from './iris';
import { braid, earwax, flush, milk, redCells, strandArt, tongue } from './pictures';

export interface Art {
  el: HTMLElement;
  /** v = number of alt copies; jump skips the animation */
  set(v: number, jump?: boolean): void;
  destroy(): void;
  key?: string; // one line that says how to read the picture
}
/** Builds an SVG and returns a painter. x = eased effect value, t = seconds (0 when motion is reduced). */
export type Picture = (svg: SVGSVGElement) => (x: number, t: number) => void;

function svgArt(pic: Picture, ground: string, key: string, effect: [number, number, number]): Art {
  const svg = s('svg', { viewBox: '0 0 368 224', 'aria-hidden': 'true' });
  const el = h('div', { class: 'art', style: { background: ground } }, svg);
  const paint = pic(svg);
  let x = effect[0], target = x;
  const start = performance.now();
  const loop = ticker((dt, now) => {
    x += (target - x) * (1 - Math.exp(-dt * 5));
    const still = Math.abs(target - x) < 0.002;
    if (still) x = target;
    paint(x, reduced() ? 0 : (now - start) / 1000);
    return !still || (!reduced() && el.isConnected);
  });
  paint(x, 0);
  return {
    el, key,
    set(v, jump) { target = effect[v]; if (jump || reduced()) x = target; loop.wake(); },
    destroy: () => loop.stop(),
  };
}

/** For pictures that run off both edges: fill the box instead of fitting inside it. */
function wide(a: Art): Art { a.el.firstElementChild!.setAttribute('preserveAspectRatio', 'xMidYMid slice'); return a; }

export function artFor(st: Story): Art {
  switch (st.rsid) {
    case 'rs12913832': return irisArt();
    case 'rs4988235': return svgArt(milk, '#A9C8F5', 'Joined beads are milk sugar. Lactase snips them into two smaller sugars you can absorb.', [0, 0.85, 1]);
    case 'rs334': return wide(svgArt(redCells, '#FFD9CC', 'Red blood cells, seen flat on and drifting through a small vessel.', [0, 1, 2]));
    case 'rs1805007': case 'rs1805008': case 'rs1805009': return svgArt(braid, '#BFE3D2', 'A braid, coloured by the most typical result.', [0, 0.35, 1]);
    case 'rs17822931': return svgArt(earwax, '#C5CDF5', 'A cotton bud, tastefully.', [0, 0.08, 1]);
    case 'rs671': return svgArt(flush, '#F7DF8F', 'The same drink, a few minutes later.', [0, 0.6, 1]);
    case 'rs713598': return svgArt(tongue, '#F9B9A6', 'What a very bitter bite can feel like.', [0, 0.6, 1]);
    default: return svgArt(strandArt(st.ref, st.alt), '#D9CFF5', 'Your two copies of this stretch of thread.', [0, 1, 2]);
  }
}
