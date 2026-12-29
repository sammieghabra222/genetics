// The one side panel. On phones it is a bottom sheet with three resting heights.
import type { PanelView } from './ctx';
import { clamp, h, icon, isPhone, onPhoneChange } from './dom';

type Snap = 'peek' | 'half' | 'full';
export interface Sheet {
  el: HTMLElement;
  open(p: PanelView): void;
  close(): void;
  height(): number; // covered px on phones at rest, capped at the half height
  snap(s: Snap): void;
}

export function createSheet(onClose: () => void, onRest: () => void): Sheet {
  const grab = h('button', { type: 'button', class: 'grab', 'aria-label': 'Resize panel' }, h('i'));
  const shut = h('button', { type: 'button', class: 'icon-btn sheet-close', 'aria-label': 'Close panel', onclick: () => onClose() }, icon('close'));
  const scroll = h('div', { class: 'sheet-scroll' });
  const el = h('aside', { class: 'sheet', hidden: true }, grab, shut, scroll);
  let snap: Snap = 'half', timer = 0;
  const px = (s: Snap): number => { const H = innerHeight; return s === 'peek' ? 116 : s === 'half' ? Math.round(clamp(H * 0.55, 300, H - 190)) : H - 72; };
  const rest = (s: Snap): void => {
    snap = s;
    el.dataset.snap = s;
    if (isPhone()) el.style.height = `${px(s)}px`; else el.style.height = '';
    grab.setAttribute('aria-label', s === 'full' ? 'Shrink panel' : 'Expand panel');
    document.documentElement.style.setProperty('--sheet', isPhone() && !el.hidden ? `${px(s)}px` : '0px');
    onRest();
  };
  onPhoneChange(() => rest(snap));
  addEventListener('resize', () => rest(snap));

  // drag from the grab bar, or from the content when it is scrolled to the top
  let y0 = 0, h0 = 0, id = -1, moved = false, vy = 0, ly = 0, lt = 0;
  const down = (e: PointerEvent): void => { if (!isPhone()) return; id = e.pointerId; y0 = ly = e.clientY; lt = e.timeStamp; h0 = el.offsetHeight; moved = false; vy = 0; grab.setPointerCapture(id); };
  const move = (e: PointerEvent): void => {
    if (e.pointerId !== id) return;
    if (!moved && Math.abs(e.clientY - y0) < 5) return;
    moved = true;
    el.classList.add('dragging');
    vy = (e.clientY - ly) / Math.max(1, e.timeStamp - lt); ly = e.clientY; lt = e.timeStamp;
    const v = clamp(h0 + y0 - e.clientY, 90, px('full'));
    el.style.height = `${v}px`;
    document.documentElement.style.setProperty('--sheet', `${v}px`);
  };
  const up = (e: PointerEvent): void => {
    if (e.pointerId !== id) return;
    id = -1;
    el.classList.remove('dragging');
    if (!moved) return;
    const want = el.offsetHeight - vy * 220;
    rest((['peek', 'half', 'full'] as Snap[]).reduce((a, b) => (Math.abs(px(b) - want) < Math.abs(px(a) - want) ? b : a)));
  };
  grab.addEventListener('pointerdown', down);
  grab.addEventListener('pointermove', move);
  grab.addEventListener('pointerup', up);
  grab.addEventListener('pointercancel', up);
  grab.addEventListener('click', () => { if (!moved) rest(snap === 'peek' ? 'half' : snap === 'half' ? 'full' : 'half'); moved = false; });

  return {
    el,
    open(p) {
      clearTimeout(timer);
      el.className = `sheet ${p.cls}`;
      el.setAttribute('aria-label', p.title);
      scroll.replaceChildren(p.body);
      el.style.setProperty('--sheet-top', p.top ?? 'var(--paper)');
      scroll.scrollTop = 0;
      const was = el.hidden;
      el.hidden = false;
      if (was) { el.classList.add('entering'); void el.offsetWidth; el.classList.remove('entering'); }
      rest('half');
    },
    close() { el.hidden = true; scroll.replaceChildren(); rest('half'); },
    height: () => (el.hidden || !isPhone() ? 0 : Math.min(px(snap), px('half'))),
    snap: rest,
  };
}
