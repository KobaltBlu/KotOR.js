import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ForgeButton } from "@apps/forge/components/ui";

/** How far it zooms in, and how much at a time. */
const MOST = 32;
const STEP = 1.5;

interface ZoomedTracks {
  /** The timeline as a whole, where the wheel is listened to. */
  root: React.RefObject<HTMLElement | null>;
  track: React.RefObject<HTMLElement | null>;
  /** How wide a track is. */
  width: number;
  /** Where the playhead is when nothing is zoomed, in pixels. */
  playhead: () => number;
  /** When the playhead was put somewhere, which then stays in sight. */
  held?: number;
}

interface Zoom {
  zoom: number;
  /** How far the tracks are scrolled, in pixels. */
  left: number;
  /** For what is in a track, which is wider than the track itself. */
  inner: React.CSSProperties;
  /** What zooms and scrolls, for below the tracks. */
  controls: React.ReactNode;
}

/** Zoom the tracks of a timeline with buttons or with Ctrl and the wheel, and scroll them along together. */
export function useTimelineZoom({ root, track, width, playhead, held }: ZoomedTracks): Zoom {
  const [zoom, setZoom] = useState(1);
  const [left, setLeft] = useState(0);
  const barRef = useRef<HTMLDivElement>(null);
  const within = (value: number, most: number): number => Math.max(0, Math.min(most, value));

  /** Around a place in sight, which stays where it is. Otherwise that is the playhead. */
  const by = (times: number, around = within(playhead() * zoom - left, width)): void => {
    const next = Math.max(1, Math.min(MOST, zoom * times));
    setZoom(next);
    setLeft(within((left + around) * (next / zoom) - around, width * (next - 1)));
  };
  const latest = useRef(by);
  latest.current = by;

  // React listens to the wheel in a way that can't keep the page from zooming.
  useEffect(() => {
    const element = root.current;
    if (!element) return undefined;
    const onWheel = (e: WheelEvent): void => {
      const place = track.current?.getBoundingClientRect();
      if (!place) return;
      if (e.ctrlKey) {
        e.preventDefault();
        latest.current(e.deltaY < 0 ? STEP : 1 / STEP, within(e.clientX - place.left, place.width));
      } else if (barRef.current && (e.shiftKey || e.deltaX)) {
        e.preventDefault();
        barRef.current.scrollLeft += e.deltaX || e.deltaY;
      }
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  });

  const wide = width * zoom;
  useLayoutEffect(() => {
    if (barRef.current) barRef.current.scrollLeft = left;
  }, [left, wide]);

  // Only when the playhead is put somewhere, and not when something else scrolls.
  useEffect(() => {
    const at = playhead() * zoom;
    if (held !== undefined && (at < left || at > left + width)) setLeft(within(at - width / 2, wide - width));
  }, [held]);

  const controls = (
    <div className="spell-timeline__lane spell-timeline__zoom">
      <span className="spell-timeline__name">
        Zoom
        <ForgeButton size="sm" aria-label="Zoom out" title="Zoom out. Ctrl and the wheel do too" disabled={zoom <= 1} onClick={() => by(1 / STEP)}>-</ForgeButton>
        <ForgeButton size="sm" aria-label="Zoom in" title="Zoom in. Ctrl and the wheel do too" disabled={zoom >= MOST} onClick={() => by(STEP)}>+</ForgeButton>
      </span>
      <div ref={barRef} className="spell-timeline__scroll" aria-hidden="true" onScroll={(e) => setLeft(e.currentTarget.scrollLeft)}><div style={{ width: wide }} /></div>
    </div>
  );
  return { zoom, left, inner: { width: wide, transform: left ? `translateX(${-left}px)` : undefined }, controls };
}
