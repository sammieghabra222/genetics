import type { Level, View } from '../types';
import { h, isTouch } from './dom';

const KEY = 'unravel.hints';
type HintId = 'pull' | 'sleeve' | 'deeper' | 'bead';
const WORDS: Record<HintId, [mouse: string, touch: string]> = {
  pull: ['Scroll down to pull the thread, or drag the loose end', ''],
  sleeve: ['Drag to travel. Click a colored sleeve to meet a gene', 'Drag to travel. Tap a colored sleeve to meet a gene'],
  deeper: ['Keep scrolling down to reach the letters', 'Keep spreading to reach the letters'],
  bead: ['Click a bead to see which letter it is', 'Tap a bead to see which letter it is'],
};
const NEXT: Partial<Record<HintId, Level[]>> = { pull: ['thread', 'gene', 'letters'], deeper: ['letters'] };

export function createHints(): { el: HTMLElement; view(v: View): void; used(id: HintId): void; block(on: boolean): void } {
  let done: string[] = [];
  try { done = JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]; } catch { /* private mode */ }
  const el = h('p', { class: 'hint', hidden: true });
  let level: Level = 'all', timer = 0, shown: HintId | null = null, blocked = false;
  const used = (id: HintId): void => {
    if (!done.includes(id)) {
      done.push(id);
      try { localStorage.setItem(KEY, JSON.stringify(done)); } catch { /* fine */ }
    }
    if (shown === id) hide();
  };
  const hide = (): void => { shown = null; el.hidden = true; };
  const wanted = (): HintId | null => {
    const id = ({ all: null, chromosome: 'pull', thread: 'sleeve', gene: 'deeper', letters: 'bead' } as const)[level];
    return !id || (id === 'pull' && isTouch()) || blocked || done.includes(id) ? null : id;
  };
  const queue = (): void => {
    clearTimeout(timer);
    const id = wanted();
    if (shown && shown !== id) hide();
    if (!id || shown) return;
    timer = window.setTimeout(() => {
      const now = wanted();
      if (now !== id) return;
      shown = id; el.textContent = WORDS[id][isTouch() ? 1 : 0]; el.hidden = false;
    }, 1100);
  };
  queue();
  return {
    el, used,
    view(v) {
      if (v.level === level) return;
      if (!blocked) for (const id of Object.keys(NEXT) as HintId[]) if (NEXT[id]!.includes(v.level) && shown === id) used(id);
      level = v.level; queue();
    },
    block(on) { if (on !== blocked) { blocked = on; queue(); } },
  };
}
