import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

/**
 * The bar under a wide sheet, like the bottom of an Excel window: whatever is passed as children on the left
 * (e.g. jump buttons) and a half-width scrollbar on the right that moves the table sideways.
 * Give the table's scrolling box the class "rb-cert-wrap" so its own sideways scrollbar is hidden.
 */
export default function HalfScrollBar({ wrapRef, children }: { wrapRef: RefObject<HTMLDivElement | null>; children?: ReactNode }) {
  const barRef = useRef<HTMLDivElement>(null);
  const [innerWidth, setInnerWidth] = useState(0);

  // The thumb is as big, relative to the bar, as the visible part is relative to the whole table.
  useEffect(() => {
    const wrap = wrapRef.current;
    const bar = barRef.current;
    if (!wrap || !bar) return;
    const measure = () => setInnerWidth(wrap.clientWidth ? (bar.clientWidth * wrap.scrollWidth) / wrap.clientWidth : 0);
    const ro = new ResizeObserver(measure);
    ro.observe(wrap);
    ro.observe(bar);
    const table = wrap.querySelector("table");
    if (table) ro.observe(table);
    measure();
    return () => ro.disconnect();
  }, [wrapRef]);

  // Keep the table and the bar in step, whichever one is scrolled.
  useEffect(() => {
    const wrap = wrapRef.current;
    const bar = barRef.current;
    if (!wrap || !bar) return;
    const ratio = (from: HTMLElement) => {
      const max = from.scrollWidth - from.clientWidth;
      return max > 0 ? from.scrollLeft / max : 0;
    };
    // Only move the other one when it is really somewhere else, so the two do not keep nudging each other.
    const follow = (from: HTMLElement, to: HTMLElement) => () => {
      const target = ratio(from) * (to.scrollWidth - to.clientWidth);
      if (Math.abs(to.scrollLeft - target) > 1) to.scrollLeft = target;
    };
    const onWrap = follow(wrap, bar);
    const onBar = follow(bar, wrap);
    wrap.addEventListener("scroll", onWrap);
    bar.addEventListener("scroll", onBar);
    return () => {
      wrap.removeEventListener("scroll", onWrap);
      bar.removeEventListener("scroll", onBar);
    };
  }, [wrapRef]);

  return (
    <div className="rb-cert-bar">
      <div className="rb-cert-ipcs">{children}</div>
      <div className="rb-cert-scroll" ref={barRef} aria-label="Scroll the table sideways">
        <div style={{ width: innerWidth, height: 1 }} />
      </div>
    </div>
  );
}
