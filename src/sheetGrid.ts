import type { KeyboardEvent as ReactKeyboardEvent } from "react";

// Spreadsheet-like keys for the editable sheets (Inventory, Construction Activities): rows are tr[data-row], cells td[data-col].

/** Enter / arrows up and down move to the same column in the next row; left and right move between cells. */
export function gridKeys(e: ReactKeyboardEvent<HTMLTableSectionElement>) {
  const el = e.target;
  if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement)) return;
  const td = el.closest<HTMLElement>("td[data-col]");
  const tr = td?.closest<HTMLElement>("tr[data-row]");
  if (!td || !tr || e.altKey || e.ctrlKey || e.metaKey) return;
  const focus = (t: HTMLElement | null | undefined) => {
    if (!t) return false;
    e.preventDefault();
    t.focus();
    if (t instanceof HTMLInputElement) t.select();
    return true;
  };
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    if (el instanceof HTMLSelectElement || e.shiftKey) return;
    const fwd = e.key === "ArrowRight";
    if (el.type !== "number") {
      const s = el.selectionStart ?? 0;
      const f = el.selectionEnd ?? 0;
      const len = el.value.length;
      if (!(s === 0 && f === len) && (fwd ? f < len : s > 0)) return;
    }
    const cells = [...tr.querySelectorAll<HTMLElement>("td[data-col]")];
    const step = fwd ? 1 : -1;
    for (let j = cells.indexOf(td) + step; j >= 0 && j < cells.length; j += step) {
      if (focus(cells[j]!.querySelector<HTMLElement>("input, select"))) return;
    }
    return;
  }
  let dir = 0;
  if (e.key === "Enter") dir = e.shiftKey ? -1 : 1;
  else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !(el instanceof HTMLSelectElement)) dir = e.key === "ArrowDown" ? 1 : -1;
  if (!dir) return;
  e.preventDefault();
  const sib = (r: Element | null) => (dir > 0 ? r?.nextElementSibling : r?.previousElementSibling) ?? null;
  for (let next = sib(tr); next; next = sib(next)) {
    if (focus(next.querySelector<HTMLElement>(`td[data-col="${td.dataset.col}"] :is(input, select)`))) return;
  }
}
