/**
 * In-app confirmation box, used in place of the browser's window.confirm().
 *
 *   if (!(await askConfirm({ title: "Delete bill?", message: "This cannot be undone.", danger: true }))) return;
 *
 * <ConfirmDialog /> (mounted once in App) shows whatever is asked here and resolves the promise
 * with true (confirm) or false (cancel, Escape, or a click outside the box).
 */

export interface ConfirmOptions {
  title: string;
  message?: string;
  /** Text of the confirm button. Default "Confirm", or "Delete" when danger is set. */
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red button and warning icon, for deleting or losing data. */
  danger?: boolean;
}

export interface ConfirmRequest extends ConfirmOptions {
  id: number;
  resolve: (ok: boolean) => void;
}

let queue: ConfirmRequest[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function askConfirm(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    queue = [...queue, { ...options, id: nextId++, resolve }];
    emit();
  });
}

/** Answer the box on screen (the oldest open request). */
export function answerConfirm(ok: boolean) {
  const [first, ...rest] = queue;
  if (!first) return;
  queue = rest;
  emit();
  first.resolve(ok);
}

export const subscribeConfirm = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const currentConfirm = () => queue[0] ?? null;

/** "Delete <what>? This cannot be undone." with a red Delete button. */
export const confirmDelete = (what: string, message = "This cannot be undone.") =>
  askConfirm({ title: `Delete ${what}?`, message, confirmLabel: "Delete", danger: true });
