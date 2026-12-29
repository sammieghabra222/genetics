import type { Base, Story, View } from '../../types';
import { letterSpan, type Ctx, type PanelView } from '../ctx';
import { BASE_COLOR } from '../color';
import { artFor } from '../art';
import { big, clamp, h, isTouch, link, num, reduced, s } from '../dom';

const STEPS = ['The question', 'The dive', 'The flip'];

export function storyPanel(ctx: Ctx, st: Story): PanelView {
  const { engine, store } = ctx;
  const art = artFor(st);
  const copies: [Base, Base] = [st.ref, st.ref];
  let last = 0, arrived = false, dead = false;

  // progress: a stitched line with three knots
  const knots = STEPS.map((n) => h('li', null, h('span', null, n)));
  const steps = h('ol', { class: 'steps', 'aria-label': 'Story progress' }, ...knots);
  const setStep = (n: number): void => knots.forEach((k, i) => { k.className = i < n ? 'done' : i === n ? 'now' : ''; if (i === n) k.setAttribute('aria-current', 'step'); else k.removeAttribute('aria-current'); });

  // the dive
  const count = h('strong'), passing = h('span', { class: 'small' }), fill = h('i');
  const dive = h('div', { class: 'dive' }, count, h('span', { class: 'small' }, 'letters across'), h('div', { class: 'dive-bar', 'aria-hidden': 'true' }, fill), passing);

  // the flip
  const beads = [0, 1].map((i) => {
    const face = h('span', { class: 'bead-face' });
    const btn = h('button', { type: 'button', class: 'bead', onclick: () => flip(i) }, face);
    return { btn, face, el: h('div', { class: 'bead-col' }, btn, h('span', { class: 'small' }, i ? 'From the other' : 'From one parent')) };
  });
  const verb = isTouch() ? 'Tap' : 'Click';
  const tip = h('p', { class: 'flip-tip' }, `${verb} a bead to swap its letter`);
  const back = h('button', { type: 'button', class: 'btn', hidden: true, onclick: () => launch() }, 'Fly back to the letter');
  const flipBox = h('div', { class: 'flip', role: 'group', 'aria-label': 'Your two copies of this letter' },
    s('svg', { class: 'flip-thread', viewBox: '0 0 380 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, s('path', { d: 'M-5 54 C50 34 80 66 130 50 S230 36 260 52 S340 66 390 44', fill: 'none', stroke: 'currentColor', 'stroke-width': 8 })),
    beads[0].el, beads[1].el);

  const label = h('p', { class: 'outcome-label' }), detail = h('p', { class: 'outcome-detail' }), odds = h('div', { class: 'odds' });
  const outcome = h('div', { class: 'outcome', 'aria-live': 'polite' }, label, odds, detail);

  const alts = (): number => copies.filter((c) => c === st.alt).length;
  function paintBead(i: number): void {
    const b = beads[i], c = copies[i], other = c === st.ref ? st.alt : st.ref;
    b.face.textContent = c;
    b.btn.style.setProperty('--bead', BASE_COLOR[c]);
    b.btn.setAttribute('aria-label', `Copy from ${i ? 'your other' : 'one'} parent: ${c}. Swap it to ${other}`);
  }
  function paintOutcome(): void {
    const o = st.outcomes[alts()];
    label.textContent = o.label; detail.textContent = o.detail;
    const rows = o.odds ?? [];
    // keep bars in place between states so their widths can animate
    const all = [...new Set(st.outcomes.flatMap((k) => (k.odds ?? []).map((r) => r.label)))];
    odds.hidden = !rows.length;
    if (!odds.childElementCount) for (const name of all) odds.append(h('div', { class: 'odd', 'data-k': name }, h('span', null, name), h('span', { class: 'odd-track' }, h('i')), h('b')));
    odds.querySelectorAll<HTMLElement>('.odd').forEach((el) => {
      const pct = rows.find((r) => r.label === el.dataset.k)?.pct ?? 0;
      el.querySelector('i')!.style.width = `${clamp(pct, 0, 100)}%`;
      el.querySelector('b')!.textContent = pct > 0 && pct < 1 ? 'under 1%' : `${+pct.toFixed(1)}%`;
    });
    art.set(alts());
  }
  function flip(i: number): void {
    if (!arrived) return;
    copies[i] = copies[i] === st.ref ? st.alt : st.ref;
    last = i;
    tip.textContent = 'The big thread shows the copy you touched last';
    engine.setEdit(copies[i] === st.ref ? null : { pos: st.pos, to: copies[i] });
    const { btn } = beads[i];
    if (reduced()) { paintBead(i); } else {
      btn.classList.remove('is-flipping'); void btn.offsetWidth; btn.classList.add('is-flipping');
      window.setTimeout(() => { if (!dead) paintBead(i); }, 130);
    }
    paintOutcome();
  }

  const stage = h('div', { class: 'stage-box' }, dive);
  function arrive(): void {
    if (arrived) return;
    arrived = true;
    setStep(2);
    body.classList.add('is-flip');
    stage.replaceChildren(flipBox, tip, back, outcome);
    if (document.activeElement === document.body || document.activeElement === title) beads[0].btn.focus({ preventScroll: true });
  }
  async function launch(): Promise<void> {
    back.hidden = true;
    if (!arrived) setStep(1);
    const ok = await ctx.fly({ chrom: st.chrom, center: st.pos, span: letterSpan() }, `one letter in ${st.gene}, on chromosome ${st.chrom}`);
    if (dead) return;
    if (ok) arrive();
    else if (!arrived) { passing.textContent = 'You took the wheel.'; if (!dive.contains(resume)) dive.append(resume); }
  }
  const resume = h('button', { type: 'button', class: 'btn', onclick: () => { resume.remove(); void launch(); } }, 'Carry on to the letter');

  const i = store.stories.indexOf(st), next = store.stories[(i + 1) % store.stories.length];
  const title = h('h2', { tabindex: '-1' }, st.title);
  const body = h('div', null,
    h('div', { class: 'pad pad-top story-head' }, steps, title, h('p', { class: 'hook' }, st.hook)),
    art.el,
    h('div', { class: 'pad' },
      stage,
      art.key ? h('p', { class: 'small quiet art-key' }, `In the picture: ${art.key.charAt(0).toLowerCase()}${art.key.slice(1)}`) : null,
      h('h3', null, 'What is going on'),
      h('p', null, st.explain),
      h('p', { class: 'caveat' }, st.caveat),
      h('p', { class: 'small quiet' }, `The letter is ${st.rsid}, number ${num(st.pos)} on chromosome ${st.chrom}. It sits in `,
        h('button', { type: 'button', class: 'inline', onclick: () => ctx.go({ k: 'gene', id: st.gene }) }, st.gene),
        ...(st.affects && st.affects !== st.gene ? [' and changes how ', h('button', { type: 'button', class: 'inline', onclick: () => ctx.go({ k: 'gene', id: st.affects }) }, st.affects), ' behaves'] : []), '.'),
      h('p', { class: 'small quiet' }, 'Sources: ', ...st.sources.flatMap((x, k) => [k ? ', ' : '', link(x.label, x.url)])),
      next && next !== st ? h('button', { type: 'button', class: 'next-story', onclick: () => ctx.go({ k: 'story', id: next.id }) }, h('span', { class: 'small' }, 'Next thread'), h('span', { class: 'next-title' }, next.title)) : null));

  paintBead(0); paintBead(1);
  setStep(0);
  art.set(0, true); paintOutcome();

  return {
    title: st.title, body, cls: 'panel-story',
    pins: (chrom) => (chrom === st.chrom ? [{ id: st.id, pos: st.pos, label: st.rsid }] : []),
    start() { window.setTimeout(() => { if (!dead) void launch(); }, reduced() ? 0 : 700); },
    onPin(id) { if (id !== st.id) return false; void launch(); return true; },
    onBase(pos) { if (pos !== st.pos || !arrived) return false; flip(last); return true; },
    onView(v: View) {
      const here = v.chrom === st.chrom && Math.abs(v.center - st.pos) < v.span * 0.6 && v.level === 'letters';
      if (!arrived) {
        const span = v.level === 'all' ? 2.48e8 : v.span;
        count.textContent = big(span);
        fill.style.width = `${clamp(1 - Math.log(span / 30) / Math.log(2.48e8 / 30), 0, 1) * 100}%`;
        if (!dive.contains(resume)) passing.textContent = v.chrom === st.chrom ? (v.span < 3e5 ? `Inside ${st.gene}` : `Down chromosome ${st.chrom}`) : 'Finding the right skein';
      } else back.hidden = here;
    },
    destroy() { dead = true; art.destroy(); engine.setEdit(null); },
  };
}
