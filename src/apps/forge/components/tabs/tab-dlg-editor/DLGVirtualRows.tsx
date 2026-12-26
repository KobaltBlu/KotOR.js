import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * Windowed row list (same pattern as TabTLKEditor).
 *
 * @file DLGVirtualRows.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

const OVERSCAN = 4;

export interface DLGVirtualRowsProps<T> {
  items: T[];
  rowHeight?: number;
  className?: string;
  /** Kept in view: the list scrolls to this row whenever it becomes another one. */
  showIndex?: number;
  renderRow: (item: T, index: number) => React.ReactNode;
}

export function DLGVirtualRows<T>(props: DLGVirtualRowsProps<T>) {
  const rowHeight = props.rowHeight ?? 36;
  const items = props.items;
  const listRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 0 });

  const measure = useCallback(() => {
    const el = listRef.current;
    if (el) setView((v) => (v.top === el.scrollTop && v.height === el.clientHeight ? v : { top: el.scrollTop, height: el.clientHeight }));
  }, []);

  useLayoutEffect(() => {
    measure();
    if (!listRef.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(listRef.current);
    return () => observer.disconnect();
  }, [measure]);

  const showIndex = props.showIndex ?? -1;
  useEffect(() => {
    const el = listRef.current;
    if (!el || showIndex < 0) return;
    const top = showIndex * rowHeight;
    if (top < el.scrollTop || top + rowHeight > el.scrollTop + el.clientHeight) {
      el.scrollTop = top - (el.clientHeight - rowHeight) / 2;
      measure();
    }
  }, [showIndex, rowHeight, measure]);

  const first = Math.max(0, Math.min(items.length - 1, Math.floor(view.top / rowHeight) - OVERSCAN));
  const last = Math.min(items.length - 1, Math.ceil((view.top + view.height) / rowHeight) + OVERSCAN);
  const rows: React.ReactNode[] = [];
  for (let i = first; i <= last; i++) {
    rows.push(
      <div
        key={i}
        className="dlg-virtual-rows__row"
        style={{ top: i * rowHeight, height: rowHeight }}
      >
        {props.renderRow(items[i], i)}
      </div>,
    );
  }

  return (
    <div ref={listRef} className={`dlg-virtual-rows ${props.className || ""}`.trim()} onScroll={measure}>
      <div className="dlg-virtual-rows__spacer" style={{ height: items.length * rowHeight }}>
        {rows}
      </div>
    </div>
  );
}
