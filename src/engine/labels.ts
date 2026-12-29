// DOM labels over the canvas: a keyed pool, so nodes keep their identity (and focus) while they move.
export interface LabelOpts { x: number; y: number; cls: string; text: string; sub?: string; button?: string; line?: number; scale?: number; color?: string; }
interface Node_ { el: HTMLElement; txt: HTMLElement; sub: HTMLElement | null; line: HTMLElement | null; o: Partial<LabelOpts>; seen: boolean; gone: number; }

const CSS = `
.ug{position:absolute;inset:0;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none;outline:none;cursor:grab;-webkit-tap-highlight-color:transparent}
.ug.is-hot{cursor:pointer}.ug.is-drag{cursor:grabbing}
.ug canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
.ug:focus-visible{box-shadow:inset 0 0 0 4px #2B1744}
.ug-labels{position:absolute;inset:0;pointer-events:none;color:var(--ug-ink);font-family:"Figtree Variable",Figtree,system-ui,sans-serif;font-weight:650;font-size:14px;line-height:1.15}
.ug-l{position:absolute;left:0;top:0;margin:0;padding:0;border:0;background:none;color:inherit;font:inherit;white-space:nowrap;opacity:0;transition:opacity .22s;will-change:transform}
.ug-l.on{opacity:1}.ug-l>span{display:block;transform:translate(-50%,-50%)}
.ug-l:focus-visible{outline:none}.ug-l:focus-visible>span{outline:3px solid var(--ug-ink);outline-offset:3px;border-radius:8px}
button.ug-l{pointer-events:auto;cursor:pointer}
button.ug-l>span::before{content:"";position:absolute;inset:-7px -8px;z-index:-1}
.ug-chrom{font-family:"Bagel Fat One","Figtree Variable",sans-serif;font-weight:400;font-size:var(--ug-num,24px)}
.ug-chrom>span{transition:transform .2s cubic-bezier(.3,1.6,.5,1)}.ug-chrom.hot>span{transform:translate(-50%,-62%) scale(1.22)}
.ug-line{position:absolute;left:-1px;width:2px;background:currentColor;opacity:.42;border-radius:2px;pointer-events:none}
.ug-gene.big>span{font-size:17px;font-weight:750}
.ug-gene.soft>span{opacity:.72}
.ug-gene.hot>span{background:#FFFDF8;color:#2B1744;border-radius:9px;padding:3px 8px;box-shadow:2px 3px 0 #2B174433;opacity:1}
.ug-pin>span{background:#FFFDF8;color:#2B1744;border-radius:10px;padding:5px 10px;font-size:13px;box-shadow:2px 3px 0 #2B174433;max-width:230px;overflow:hidden;text-overflow:ellipsis}
.ug-count{font-weight:800;font-size:13px;color:#fff}
.ug-tip>span{background:#FFFDF8;color:#2B1744;border-radius:12px;padding:7px 12px;font-size:14px;box-shadow:3px 4px 0 #0003;text-align:center}
.ug-tip small,.ug-chrom small{display:block;font:600 12.5px/1.25 "Figtree Variable",system-ui,sans-serif;opacity:.78;margin-top:1px}
.ug-hint>span{background:#FFFDF8;color:#2B1744;border-radius:16px;padding:9px 15px;font-size:15px;font-weight:700;box-shadow:3px 4px 0 #2B174433}
.ug-part>span{font-size:13px;font-weight:600;opacity:.85}
.ug-msg{position:absolute;inset:0;display:grid;place-content:center;gap:8px;text-align:center;padding:32px;background:#C9D3F7;color:#2B1744;font:500 17px/1.45 "Figtree Variable",system-ui,sans-serif}
.ug-msg b{font:400 30px/1.1 "Bagel Fat One",system-ui,sans-serif}
@media (prefers-reduced-motion:reduce){.ug-l,.ug-chrom>span{transition:none}}
`;
export function injectCSS() {
  if (document.getElementById('ug-css')) return;
  const s = document.createElement('style'); s.id = 'ug-css'; s.textContent = CSS; document.head.append(s);
}

export class Labels {
  root = document.createElement('div');
  private pool = new Map<string, Node_>();
  private cv = document.createElement('canvas').getContext('2d')!;
  private widths = new Map<string, number>();
  constructor(host: HTMLElement) { this.root.className = 'ug-labels'; host.append(this.root); }
  clearWidths() { this.widths.clear(); }
  width(text: string, font: string): number {
    const k = font + text; let w = this.widths.get(k);
    if (w === undefined) { this.cv.font = font; w = this.cv.measureText(text).width; this.widths.set(k, w); }
    return w;
  }
  begin() { for (const n of this.pool.values()) n.seen = false; }
  put(key: string, o: LabelOpts) {
    let n = this.pool.get(key);
    if (!n) {
      const el = document.createElement(o.button ? 'button' : 'div'); const txt = document.createElement('span');
      if (o.button) (el as HTMLButtonElement).type = 'button';
      el.append(txt); this.root.append(el); el.dataset.key = key;
      n = { el, txt, sub: null, line: null, o: {}, seen: true, gone: 0 }; this.pool.set(key, n);
      void el.offsetWidth;
    }
    n.seen = true; n.gone = 0;
    const p = n.o;
    if (p.x !== o.x || p.y !== o.y || p.scale !== o.scale) n.el.style.transform = `translate(${o.x.toFixed(1)}px,${o.y.toFixed(1)}px)` + (o.scale && o.scale !== 1 ? ` scale(${o.scale.toFixed(3)})` : '');
    if (p.cls !== o.cls || !n.el.classList.contains('on')) n.el.className = 'ug-l on ' + o.cls;
    if (p.text !== o.text || p.sub !== o.sub) {
      n.txt.textContent = o.text;
      if (o.sub) { const s = document.createElement('small'); s.textContent = o.sub; n.txt.append(s); }
    }
    if (o.button && p.button !== o.button) n.el.setAttribute('aria-label', o.button);
    if (p.line !== o.line) {
      if (o.line && !n.line) { n.line = document.createElement('i'); n.line.className = 'ug-line'; n.el.prepend(n.line); }
      if (n.line) {
        const h = Math.abs(o.line ?? 0); n.line.style.display = o.line ? '' : 'none';
        n.line.style.height = h + 'px'; n.line.style.top = (o.line ?? 0) > 0 ? '10px' : -h - 10 + 'px';
      }
    }
    if (p.color !== o.color) n.el.style.color = o.color ?? '';
    n.o = o;
  }
  end(now: number): boolean {
    let busy = false;
    for (const [k, n] of this.pool) if (!n.seen) {
      if (!n.gone) { n.gone = now; n.el.classList.remove('on'); (n.el as HTMLButtonElement).tabIndex = -1; busy = true; }
      else if (now - n.gone > 260) { n.el.remove(); this.pool.delete(k); }
      else busy = true;
    } else if (n.el.tabIndex < 0 && n.el.tagName === 'BUTTON') n.el.removeAttribute('tabindex');
    return busy;
  }
}
