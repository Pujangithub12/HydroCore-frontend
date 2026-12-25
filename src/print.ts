// Printing one part of a page (an invoice, a BOQ, an inventory sheet ...) on A4, portrait unless asked otherwise.

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Set by the HydroCore desktop app (Electron); absent in the browser. */
type HydroDesktop = { printHtml: (html: string, title: string, mode: "print" | "pdf") => Promise<boolean> };

/**
 * Print one element on its own, with the app's styles, through a hidden frame.
 * In the desktop app, "print" opens the printer dialog and "pdf" saves a PDF file.
 */
export function printDoc(el: HTMLElement, title: string, mode: "print" | "pdf" = "print", orientation: "portrait" | "landscape" = "portrait") {
  const styles = [...document.querySelectorAll('style, link[rel="stylesheet"]')].map((n) => n.outerHTML).join("");
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>${styles}<style>@page{size:A4 ${orientation};margin:0}.rb-pdf-page{break-after:page}.rb-pdf-page:last-child{break-after:auto}:root,html,body{background:#fff;margin:0}body{padding:12mm;box-decoration-break:clone;-webkit-box-decoration-break:clone}.rb-doc{border:0;padding:0;margin:0}</style></head><body>${el.outerHTML}</body></html>`;
  const desktop = (window as Window & { hydroDesktop?: HydroDesktop }).hydroDesktop;
  if (desktop) {
    void desktop.printHtml(html, title, mode);
    return;
  }
  document.querySelectorAll("iframe[data-rb-print]").forEach((f) => f.remove()); // left over from an earlier print
  const frame = document.createElement("iframe");
  frame.dataset.rbPrint = "";
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  frame.srcdoc = html;
  frame.onload = () => {
    const w = frame.contentWindow;
    if (!w) return frame.remove();
    w.addEventListener("afterprint", () => frame.remove());
    w.focus();
    w.print();
  };
  document.body.appendChild(frame);
}
