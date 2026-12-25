import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { Search } from "lucide-react";
import "../sheetFilter.css";
import { fmtDate } from "../utils";
import { inPeriodOf, isRanged, matchesWords, periodOf, wordsOf, type DailyPeriod, type SheetFilter } from "../sheetFilter";

/** A row the search can find: its text, and what the list shows beside it. */
export interface FilterItem {
  id: string;
  text: string;
  /** Shown before the text, e.g. the item no. */
  no?: string;
  /** Shown after the text, e.g. the unit. */
  unit?: string;
}

/** The text with the words typed marked. */
export function Marked({ text, q }: { text: string; q: string }) {
  const words = wordsOf(q).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(${words.join("|")})`, "gi"));
  return <>{parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))}</>;
}

/** Above a table: the From / To dates and a search, with the matching rows in a list as you type. */
export default function SheetFilterBar({
  filter,
  setFilter,
  items,
  onPick,
  found,
  what,
  noun,
  summary,
}: {
  filter: SheetFilter;
  setFilter: (f: SheetFilter) => void;
  items: FilterItem[];
  /** A row picked from the list: the table shows it, then this focuses it. */
  onPick: (id: string) => void;
  /** How many rows the table shows. */
  found: number;
  /** What is searched, e.g. "description of work". */
  what: string;
  /** One row, and many: e.g. ["item", "items"]. */
  noun: [string, string];
  summary?: ReactNode;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [hiIdx, setHiIdx] = useState(0);
  const matches = filter.q.trim() ? items.filter((it) => it.text.trim() && matchesWords(`${it.no ?? ""} ${it.text}`, filter.q)).slice(0, 10) : [];
  const active = Math.min(hiIdx, Math.max(0, matches.length - 1));
  const pick = (it: FilterItem) => {
    setFilter({ ...filter, q: it.text });
    setOpen(false);
    // after the table shows only the rows found
    requestAnimationFrame(() => onPick(it.id));
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      if (matches.length) setHiIdx((active + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
    } else if (e.key === "Enter" && open && matches[active]) {
      e.preventDefault();
      pick(matches[active]);
    } else if (e.key === "Escape") {
      if (open) setOpen(false);
      else setFilter({ ...filter, q: "" });
    }
  };
  const dateError = filter.from && filter.to && filter.from > filter.to;
  return (
    <div className="hw-filter">
      <div className="hw-filter-row">
        <label className="hw-filter-date">
          From
          <input type="date" value={filter.from} max={filter.to || undefined} onChange={(e) => setFilter({ ...filter, from: e.target.value })} />
        </label>
        <label className="hw-filter-date">
          To
          <input type="date" value={filter.to} min={filter.from || undefined} onChange={(e) => setFilter({ ...filter, to: e.target.value })} />
        </label>
        {(filter.from || filter.to) && (
          <button className="btn small ghost" onClick={() => setFilter({ ...filter, from: "", to: "" })}>
            Clear dates
          </button>
        )}
        <div className="hw-search">
          <Search size={15} aria-hidden />
          <input
            type="search"
            role="combobox"
            aria-expanded={open && matches.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-label={`Search ${what}`}
            placeholder={`Search ${what}…`}
            value={filter.q}
            onChange={(e) => {
              setFilter({ ...filter, q: e.target.value });
              setOpen(true);
              setHiIdx(0);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={onKey}
          />
          {open && filter.q.trim() !== "" && (
            <ul className="hw-suggest" id={listId} role="listbox">
              {matches.map((it, k) => (
                <li
                  key={it.id}
                  role="option"
                  aria-selected={k === active}
                  className={k === active ? "on" : ""}
                  // keep the focus in the box, so the click lands
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setHiIdx(k)}
                  onClick={() => pick(it)}
                >
                  {it.no && <span className="hw-suggest-no">{it.no}</span>}
                  <span>
                    <Marked text={it.text} q={filter.q} />
                  </span>
                  {it.unit && <small>{it.unit}</small>}
                </li>
              ))}
              {!matches.length && <li className="hw-suggest-none">No {what} matches</li>}
            </ul>
          )}
        </div>
        {filter.q.trim() && (
          <span className="muted hw-found">
            {found} of {items.length} {items.length === 1 ? noun[0] : noun[1]}
          </span>
        )}
      </div>
      {dateError && <p className="muted hw-filter-note">From is after To: the period runs from {fmtDate(periodOf(filter)[0])} to {fmtDate(periodOf(filter)[1])}.</p>}
      {summary && <div className="hw-filter-sum">{summary}</div>}
    </div>
  );
}

/** Under the date filter: how many days are in the period, and a way back to them when the open day is not. */
export function DailyPeriodSummary({ period, date, children }: { period: DailyPeriod; date: string; children?: ReactNode }) {
  if (!isRanged(period.filter)) return null;
  const { days, all, openDay } = period;
  const outside = !date || !inPeriodOf(period.filter)(date);
  const ends = [...new Map([days[0], days[days.length - 1]].filter((x) => x != null).map((x) => [x.id, x])).values()];
  return (
    <>
      <span>
        {days.length ? `${days.length} of ${all} daily sheet${all === 1 ? "" : "s"} in this period` : "No daily sheet in this period"}
      </span>
      {outside && (
        <span className="hw-filter-months">
          {date ? `${fmtDate(date)} is not in the period.` : ""}
          {ends.length > 0 && " Open:"}
          {ends.map((x) => (
            <button key={x.id} className="btn small ghost" onClick={() => openDay(x.id)}>
              {fmtDate(x.date)}
            </button>
          ))}
        </span>
      )}
      {children}
    </>
  );
}
