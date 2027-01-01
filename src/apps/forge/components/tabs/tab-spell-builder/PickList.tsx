import React, { useCallback, useEffect, useId, useLayoutEffect, useState } from "react";

const ROW_HEIGHT = 40;
/** Rows drawn above and below what is in view. */
const SPARE = 6;

export interface PickListProps<T> {
  label: string;
  items: readonly T[];
  keyOf: (item: T) => string;
  picked?: string;
  onPick: (item: T) => void;
  /** Enter on what is picked, or a double click. */
  onAdd: (item: T) => void;
  listRef: React.RefObject<HTMLDivElement | null>;
  /** One is being dragged out of the list, or no longer. */
  onDrag?: (item: T | undefined) => void;
  /** Several beside one another: how wide each is at least, and how much room there is under its picture. */
  tiles?: { least: number; under: number };
  children: (item: T) => React.ReactNode;
}

/** From what was typed in a search to the list of what was found: with the down arrow or Enter. */
export function onFindKey(e: React.KeyboardEvent, list: HTMLElement | null, pickFirst?: () => void): void {
  if ((e.key !== "ArrowDown" && e.key !== "Enter") || !list) return;
  e.preventDefault();
  list.focus();
  pickFirst?.();
}

/** A long list to choose one of, by click or with the arrow keys. Only the rows in view are on the page. */
export function PickList<T>({ label, items, keyOf, picked, onPick, onAdd, listRef: ref, onDrag, tiles, children }: PickListProps<T>) {
  const id = useId();
  const [view, setView] = useState({ top: 0, height: 0, width: 0 });
  const at = picked === undefined ? -1 : items.findIndex((item) => keyOf(item) === picked);

  const columns = tiles ? Math.max(1, Math.floor(view.width / tiles.least)) : 1;
  const rowHeight = tiles ? Math.floor(view.width / columns) + tiles.under : ROW_HEIGHT;

  const measure = useCallback(() => {
    const el = ref.current;
    if (el) setView({ top: el.scrollTop, height: el.clientHeight, width: el.clientWidth });
  }, [ref]);

  useLayoutEffect(() => {
    measure();
    if (!ref.current || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [measure, ref]);

  // Another search begins at the top, where what fits best is.
  const shown = `${items.length} ${items.length ? keyOf(items[0]) : ""}`;
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = 0;
  }, [shown, ref]);

  // What is picked stays in view, when it is picked and when the list gets shorter.
  useEffect(() => {
    const el = ref.current;
    if (!el || at < 0) return;
    const top = Math.floor(at / columns) * rowHeight;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + rowHeight > el.scrollTop + el.clientHeight) el.scrollTop = top + rowHeight - el.clientHeight;
  }, [at, items, ref, columns, rowHeight]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !items.length) return;
    if (e.key === "Enter") {
      e.preventDefault();
      if (at >= 0 && !e.repeat) onAdd(items[at]);
      return;
    }
    const page = Math.max(1, Math.floor(view.height / rowHeight) - 1) * columns;
    const steps: Record<string, number> = {
      ArrowDown: at < 0 ? 0 : at + columns, ArrowUp: at < 0 ? 0 : at - columns, ...(tiles && { ArrowRight: at + 1, ArrowLeft: at - 1 }), PageDown: at + page, PageUp: at - page, Home: 0, End: items.length - 1,
    };
    if (!(e.key in steps)) return;
    e.preventDefault();
    const to = steps[e.key];
    // Up from the first row and down from the last stay where they are.
    if (columns > 1 && /^Arrow(Up|Down)$/.test(e.key) && (to < 0 || (to >= items.length && Math.floor(at / columns) === Math.floor((items.length - 1) / columns)))) return;
    const next = Math.min(items.length - 1, Math.max(0, to));
    if (next !== at) onPick(items[next]);
  };

  const spare = tiles ? 1 : SPARE;
  const first = Math.max(0, Math.min(items.length, Math.floor(view.top / rowHeight) * columns) - spare * columns);
  const last = Math.min(items.length, (Math.ceil((view.top + view.height) / rowHeight) + spare) * columns);
  const rows = items.slice(first, last).map((item, i) => ({ item, index: first + i }));

  return (
    <div
      ref={ref}
      className="spell-pick-list"
      role="listbox"
      aria-label={label}
      aria-activedescendant={at >= first && at < last ? `${id}-${at}` : undefined}
      tabIndex={0}
      onScroll={measure}
      onKeyDown={onKeyDown}
    >
      <div className="spell-pick-list__all" role="presentation" style={{ height: Math.ceil(items.length / columns) * rowHeight }}>
        {rows.map(({ item, index }) => (
          <div
            key={keyOf(item)}
            id={`${id}-${index}`}
            className={`spell-pick-list__row${tiles ? " is-tile" : ""}${index === at ? " is-picked" : ""}`}
            role="option"
            aria-selected={index === at}
            aria-posinset={index + 1}
            aria-setsize={items.length}
            style={{ top: Math.floor(index / columns) * rowHeight, height: rowHeight, ...(tiles && { left: `${((index % columns) * 100) / columns}%`, width: `${100 / columns}%` }) }}
            draggable={!!onDrag}
            onDragStart={(e) => {
              e.dataTransfer.setData("text/plain", keyOf(item));
              e.dataTransfer.effectAllowed = "copy";
              onDrag?.(item);
            }}
            onDragEnd={() => onDrag?.(undefined)}
            onClick={() => onPick(item)}
            onDoubleClick={() => onAdd(item)}
          >
            {children(item)}
          </div>
        ))}
      </div>
    </div>
  );
}
