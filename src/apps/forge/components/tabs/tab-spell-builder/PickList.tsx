import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

const ROW_HEIGHT = 40;
/** Rows drawn above and below what is in view. */
const SPARE = 6;

export interface PickListProps<T> {
  label: string;
  items: readonly T[];
  keyOf: (item: T) => string;
  picked?: string;
  onPick: (item: T) => void;
  /** Enter, on what is picked already. */
  onAgain: () => void;
  /** One is being dragged out of the list, or no longer. */
  onDrag?: (item: T | undefined) => void;
  children: (item: T) => React.ReactNode;
}

/** A long list to choose one of, by click or with the arrow keys. Only the rows in view are on the page. */
export function PickList<T>({ label, items, keyOf, picked, onPick, onAgain, onDrag, children }: PickListProps<T>) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 0 });
  const at = picked === undefined ? -1 : items.findIndex((item) => keyOf(item) === picked);

  const measure = useCallback(() => {
    const el = ref.current;
    if (el) setView({ top: el.scrollTop, height: el.clientHeight });
  }, []);

  useLayoutEffect(() => {
    measure();
    if (!ref.current || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [measure]);

  // What is picked stays in view, when it is picked and when the list gets shorter.
  useEffect(() => {
    const el = ref.current;
    if (!el || at < 0) return;
    const top = at * ROW_HEIGHT;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW_HEIGHT > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_HEIGHT - el.clientHeight;
  }, [at, items]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !items.length) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (at >= 0) onAgain();
      return;
    }
    const page = Math.max(1, Math.floor(view.height / ROW_HEIGHT) - 1);
    const steps: Record<string, number> = {
      ArrowDown: at + 1, ArrowUp: at < 0 ? 0 : at - 1, PageDown: at + page, PageUp: at - page, Home: 0, End: items.length - 1,
    };
    if (!(e.key in steps)) return;
    e.preventDefault();
    const next = Math.min(items.length - 1, Math.max(0, steps[e.key]));
    if (next !== at) onPick(items[next]);
  };

  const first = Math.max(0, Math.min(items.length, Math.floor(view.top / ROW_HEIGHT)) - SPARE);
  const last = Math.min(items.length, Math.ceil((view.top + view.height) / ROW_HEIGHT) + SPARE);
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
      <div className="spell-pick-list__all" role="presentation" style={{ height: items.length * ROW_HEIGHT }}>
        {rows.map(({ item, index }) => (
          <div
            key={keyOf(item)}
            id={`${id}-${index}`}
            className={`spell-pick-list__row${index === at ? " is-picked" : ""}`}
            role="option"
            aria-selected={index === at}
            aria-posinset={index + 1}
            aria-setsize={items.length}
            style={{ top: index * ROW_HEIGHT, height: ROW_HEIGHT }}
            draggable={!!onDrag}
            onDragStart={(e) => {
              e.dataTransfer.setData("text/plain", keyOf(item));
              e.dataTransfer.effectAllowed = "copy";
              onDrag?.(item);
            }}
            onDragEnd={() => onDrag?.(undefined)}
            onClick={() => (index === at ? onAgain() : onPick(item))}
          >
            {children(item)}
          </div>
        ))}
      </div>
    </div>
  );
}
