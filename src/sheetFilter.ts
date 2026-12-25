/** The From / To dates and the search of the Construction Activities tabs (and the Material Inventory). */
export interface SheetFilter {
  from: string;
  to: string;
  q: string;
}

export const NO_FILTER: SheetFilter = { from: "", to: "", q: "" };

/** The period as [first, last] date, whichever way round the two dates were chosen. */
export const periodOf = (f: SheetFilter): [string, string] => (f.from && f.to && f.from > f.to ? [f.to, f.from] : [f.from, f.to]);

/** Whether a From or a To date is set. */
export const isRanged = (f: SheetFilter) => Boolean(f.from || f.to);

/** Whether a yyyy-mm-dd date is in the period (no dates: every date is). */
export const inPeriodOf = (f: SheetFilter) => {
  const [lo, hi] = periodOf(f);
  return (date: string) => (!lo || date >= lo) && (!hi || date <= hi);
};

export const wordsOf = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean);

/** Every word typed is somewhere in the text (any order, any case). */
export const matchesWords = (text: string, q: string) => {
  const t = text.toLowerCase();
  return wordsOf(q).every((w) => t.includes(w));
};

/** The date filter and the search of a daily tab, kept by the tab so they stay when another day is opened. */
export interface DailyPeriod {
  filter: SheetFilter;
  setFilter: (f: SheetFilter) => void;
  /** The saved days in the period. */
  days: { id: string; date: string }[];
  /** How many days are saved. */
  all: number;
  openDay: (id: string) => void;
}

/** Each row's key and the figures to add up over the days of the period, by row key. */
export function periodSums<S extends { date: string; lines: L[] }, L>(sheets: S[], f: SheetFilter, key: (l: L) => string, figures: (l: L) => number[]) {
  const out = new Map<string, number[]>();
  if (!isRanged(f)) return out;
  const inPeriod = inPeriodOf(f);
  for (const s of sheets) {
    if (!s.date || !inPeriod(s.date)) continue;
    for (const l of s.lines) {
      const k = key(l);
      if (!k) continue;
      const add = figures(l);
      const had = out.get(k) ?? add.map(() => 0);
      out.set(k, had.map((v, i) => v + (add[i] ?? 0)));
    }
  }
  return out;
}

/** Focuses the first box of a row picked from the search list. */
export const focusRow = (wrap: HTMLElement | null, id: string) => {
  const el = wrap?.querySelector<HTMLElement>(`tr[data-row="${id}"] td[data-col="1"] :is(input, button)`);
  el?.scrollIntoView({ block: "nearest" });
  el?.focus({ preventScroll: true });
};
