import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Plus, Search, X } from "lucide-react";

import { materialKey } from "../inventoryCalc";

/** `removable`: in the project's list and not used on any saved sheet, so it can be taken out again. */
export type MaterialOption = {
  name: string;
  unit?: string;
  removable?: boolean;
};

type Item =
  | { kind: "pick"; option: MaterialOption; taken: boolean }
  | { kind: "create"; name: string };

/**
 * A searchable dropdown of the project's materials, for a table cell.
 * Type to search; Enter picks the highlighted one. A name that is not in the list can be created.
 * Materials already on the sheet are shown but cannot be picked twice.
 * While the list is closed, Enter and the arrow keys are left to the table (moving between cells).
 */
export default function MaterialPicker({
  value,
  options,
  taken,
  onPick,
  onCreate,
  onRemove,
  autoOpen,
}: {
  value: string;
  options: MaterialOption[];
  /** Keys (materialKey) of the materials already used on other rows. */
  taken: Set<string>;
  onPick: (m: MaterialOption) => void;
  onCreate: (name: string) => Promise<MaterialOption>;
  /** Takes a removable material out of the project's list. */
  onRemove?: (name: string) => void;
  /** Open the list straight away (a row just added). */
  autoOpen?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [pos, setPos] = useState<{
    left: number;
    top: number;
    width: number;
    up: boolean;
  } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const q = materialKey(query);
  const matches = options
    .filter((o) => !q || materialKey(o.name).includes(q))
    .sort((a, b) => {
      if (!q) return a.name.localeCompare(b.name);
      const sa = materialKey(a.name).startsWith(q) ? 0 : 1;
      const sb = materialKey(b.name).startsWith(q) ? 0 : 1;
      return sa - sb || a.name.localeCompare(b.name);
    });
  const exact = options.some((o) => materialKey(o.name) === q);
  const items: Item[] = [
    ...matches.map((o) => ({
      kind: "pick" as const,
      option: o,
      taken:
        taken.has(materialKey(o.name)) &&
        materialKey(o.name) !== materialKey(value),
    })),
    ...(q && !exact
      ? [{ kind: "create" as const, name: query.trim().replace(/\s+/g, " ") }]
      : []),
  ];
  // Highlight the first material you can pick. "Create" is highlighted only when nothing in the list
  // matches, so Enter never makes a new material out of part of a name that is already there.
  const firstFree = items.findIndex((i) =>
    i.kind === "pick" ? !i.taken : !matches.length,
  );

  const place = () => {
    const r =
      inputRef.current?.closest("td")?.getBoundingClientRect() ??
      inputRef.current?.getBoundingClientRect();
    if (!r) return;
    const up = window.innerHeight - r.bottom < 280 && r.top > 280;
    setPos({
      left: r.left,
      top: up ? r.top : r.bottom,
      width: Math.max(r.width, 300),
      up,
    });
  };
  const show = (text: string) => {
    setQuery(text);
    setActive(-1); // worked out from the list below
    place();
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    setQuery("");
  };

  useEffect(() => {
    if (!autoOpen) return;
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus();
      show("");
    });
    return () => cancelAnimationFrame(raf);
    // only when the cell first appears
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the list under the cell while the page or the table scrolls.
  useEffect(() => {
    if (!open) return;
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open]);

  const current = active < 0 || active >= items.length ? firstFree : active;
  useLayoutEffect(() => {
    if (open)
      listRef.current
        ?.querySelector(`[data-i="${current}"]`)
        ?.scrollIntoView({ block: "nearest" });
  }, [open, current]);

  const choose = async (item: Item | undefined) => {
    if (!item || busy) return;
    if (item.kind === "pick") {
      if (item.taken) return;
      onPick(item.option);
      close();
      return;
    }
    setBusy(true);
    try {
      onPick(await onCreate(item.name));
      close();
    } finally {
      setBusy(false);
    }
  };

  const move = (step: number) => {
    if (!items.length) return;
    let i = current;
    for (let n = 0; n < items.length; n++) {
      i = (i + step + items.length) % items.length;
      const it = items[i]!;
      if (it.kind === "create" || !it.taken) break;
    }
    setActive(i);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!open) {
      if ((e.key === "ArrowDown" && e.altKey) || e.key === "F4") {
        e.preventDefault();
        e.stopPropagation();
        show("");
      }
      return; // the table moves between cells
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp")
      move(e.key === "ArrowDown" ? 1 : -1);
    else if (e.key === "Enter") void choose(items[current]);
    else if (e.key === "Escape") close();
    else if (e.key === "Tab") return close();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className={`mp ${open ? "mp-open" : ""}`}>
      <input
        ref={inputRef}
        className="rb-in mp-input"
        role="combobox"
        aria-label="Material description"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={
          open && items[current] ? `${listId}-${current}` : undefined
        }
        placeholder={
          open
            ? value
              ? `Search… (now: ${value})`
              : "Search materials…"
            : "Choose a material…"
        }
        value={open ? query : value}
        onChange={(e) => show(e.target.value)}
        onMouseDown={() => (open ? close() : show(""))}
        onKeyDown={onKeyDown}
        onBlur={close}
      />
      <span className="mp-icon" aria-hidden>
        {open ? <Search size={13} /> : <ChevronDown size={14} />}
      </span>
      {open &&
        pos &&
        createPortal(
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            className={`mp-list ${pos.up ? "mp-up" : ""}`}
            style={{ left: pos.left, top: pos.top, width: pos.width }}
            onMouseDown={
              (e) => e.preventDefault() /* keep the focus in the input */
            }
          >
            {items.map((it, i) =>
              it.kind === "pick" ? (
                <li
                  key={it.option.name}
                  id={`${listId}-${i}`}
                  data-i={i}
                  role="option"
                  aria-selected={i === current}
                  aria-disabled={it.taken}
                  className={`mp-item ${i === current ? "on" : ""} ${it.taken ? "taken" : ""} ${materialKey(it.option.name) === materialKey(value) ? "current" : ""}`}
                  onMouseEnter={() => !it.taken && setActive(i)}
                  onClick={() => void choose(it)}
                >
                  <span>{it.option.name}</span>
                  <small>
                    {it.taken ? "already on this sheet" : it.option.unit}
                  </small>
                  {it.option.removable &&
                    onRemove &&
                    materialKey(it.option.name) !== materialKey(value) &&
                    !it.taken && (
                      <button
                        type="button"
                        className="mp-remove"
                        tabIndex={-1}
                        aria-label={`Remove ${it.option.name} from the list`}
                        title="Remove from the list (not used on any saved sheet)"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemove(it.option.name);
                      setActive(-1);
                        }}
                      >
                        <X size={12} />
                      </button>
                    )}
                </li>
              ) : (
                <li
                  key="__create"
                  id={`${listId}-${i}`}
                  data-i={i}
                  role="option"
                  aria-selected={i === current}
                  className={`mp-item mp-create ${i === current ? "on" : ""}`}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => void choose(it)}
                >
                  <Plus size={14} aria-hidden />
                  <span>{busy ? "Creating…" : <>Create “{it.name}”</>}</span>
                </li>
              ),
            )}
            {!items.length && (
              <li className="mp-empty">
                No materials yet. Type a name to create one.
              </li>
            )}
          </ul>,
          document.body,
        )}
    </div>
  );
}
