import type { ChromId, Engine, Pin, SearchHit, Store, View } from '../types';

export type Route =
  | { k: 'home' }
  | { k: 'gene' | 'trait' | 'story'; id: string }
  | { k: 'at'; chrom: ChromId; pos: number; span?: number }
  | { k: 'peoples'; a?: string; b?: string };

export interface Ctx {
  store: Store;
  engine: Engine;
  /** Go somewhere as a user action: adds a history entry, opens the panel, flies. */
  go(r: Route): void;
  choose(hit: SearchHit): void;
  /** Resolves true on arrival, false if something else took over. */
  fly(t: { chrom: ChromId; center?: number; span?: number } | 'all', label: string): Promise<boolean>;
  say(text: string): void;
  refreshPins(): void;
}

/** What a panel gives back to the shell. */
export interface PanelView {
  title: string;
  body: HTMLElement;
  cls: string;
  top?: string; // colour behind the grab bar on phones
  pins?(chrom: ChromId): Pin[];
  onView?(v: View): void;
  onPin?(id: string): boolean;
  onBase?(pos: number): boolean;
  start?(fly: boolean): void;
  destroy?(): void;
}

export const chromName = (id: ChromId): string => `Chromosome ${id}`;
/** Visible widths used when flying to things. */
export const SPAN = { letters: 34, geneMin: 3000 };
/** Letters that fit beside an open panel while staying big enough to read. */
export const letterSpan = (): number => {
  const w = innerWidth, free = w <= 760 ? w - 48 : w - 590 - (w <= 1180 ? 92 : 190);
  return Math.round(Math.min(SPAN.letters, Math.max(12, free / 19)));
};
