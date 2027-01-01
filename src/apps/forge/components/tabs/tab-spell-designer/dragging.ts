import type React from "react";
import { useEffect, useRef, useState } from "react";

/** Pixels the pointer has to go before a press is a drag. */
const SLACK = 3;

/** Times that are dragged keep to steps of this many seconds. */
export const SNAP = 0.05;
export const snap = (seconds: number): number => Number((Math.round(seconds / SNAP) * SNAP).toFixed(3));
export const clamp = (value: number, least: number, most: number): number => Math.max(least, Math.min(most, value));

/** What an arrow key does to a time: one step, or half a second with Shift. */
export function timeStep(e: React.KeyboardEvent): number | undefined {
  const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  return way && way * (e.shiftKey ? 0.5 : SNAP);
}

/**
 * Follow the pointer from a press until it is let go. `move` is told how far it is from where it was pressed.
 * `done` is told whether what was dragged stays: not when it was only a press, or was called off with Escape.
 */
export function follow(e: React.PointerEvent, move: (dx: number, dy: number, e: PointerEvent) => void, done: (stays: boolean) => void): void {
  if (e.button !== 0) return;
  const { clientX, clientY } = e;
  const over = new AbortController();
  let hasMoved = false;
  const end = (stays: boolean) => {
    over.abort();
    done(stays && hasMoved);
  };
  window.addEventListener("pointermove", (at) => {
    const [dx, dy] = [at.clientX - clientX, at.clientY - clientY];
    hasMoved ||= Math.hypot(dx, dy) >= SLACK;
    if (hasMoved) move(dx, dy, at);
  }, over);
  window.addEventListener("pointerup", () => end(true), over);
  window.addEventListener("pointercancel", () => end(false), over);
  window.addEventListener("keydown", (key) => {
    if (key.key !== "Escape") return;
    key.stopPropagation();
    end(false);
  }, { signal: over.signal, capture: true });
}

/** Where a row being dragged would go: before the row of this number, or after the last. */
export interface RowDrag { from: number; before: number }

/** Put the rows of a list in another order by dragging one. `put` is told which row it was and the one it goes before. */
export function useRowDrag(list: React.RefObject<HTMLElement | null>, selector: string, put: (from: number, before: number) => void): [RowDrag | undefined, (e: React.PointerEvent, from: number) => void] {
  const [drag, setDrag] = useState<RowDrag>();
  const press = (e: React.PointerEvent, from: number): void => {
    e.preventDefault();
    let before = from;
    follow(e, (_dx, _dy, at) => {
      const rows = [...list.current?.querySelectorAll(selector) ?? []].map((row) => row.getBoundingClientRect());
      const next = rows.findIndex(({ top, height }) => at.clientY < top + height / 2);
      before = next < 0 ? rows.length : next;
      setDrag({ from, before });
    }, (stays) => {
      setDrag(undefined);
      if (stays && before !== from && before !== from + 1) put(from, before);
    });
  };
  return [drag, press];
}

/** How wide an element is, as it changes. */
export function useWidth<T extends Element>(otherwise: number): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(otherwise);
  useEffect(() => {
    if (!ref.current) return undefined;
    const watch = new ResizeObserver(([entry]) => setWidth(Math.max(80, entry.contentRect.width)));
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, []);
  return [ref as React.RefObject<T>, width];
}
