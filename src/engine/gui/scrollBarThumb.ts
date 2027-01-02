import { asExtentInt, truncDiv } from "@engine/gui/GUICoord";
import { borderInnerExtent } from "@engine/gui/borderInnerExtent";

/**
 * SetExtent — thumb size inside border
 * GetInnerExtent. Height floors at 4 when maxValue > 1.
 */
export function scrollBarThumbSize(params: {
  trackWidth: number;
  trackHeight: number;
  borderDimension: number;
  innerOffset?: number;
  innerOffsetY?: number;
  maxValue: number;
  visibleItemCount: number;
}): { width: number; height: number; travel: number } {
  const inner = borderInnerExtent({
    width: asExtentInt(params.trackWidth),
    height: asExtentInt(params.trackHeight),
    dimension: asExtentInt(params.borderDimension),
    innerOffset: asExtentInt(params.innerOffset || 0),
    innerOffsetY: asExtentInt(params.innerOffsetY ?? params.innerOffset ?? 0),
  });
  // No least width: the credits' bar has none, and shows no thumb.
  const innerW = Math.max(0, asExtentInt(inner.width));
  const innerH = Math.max(1, asExtentInt(inner.height));
  const maxValue = params.maxValue | 0;
  const visible = params.visibleItemCount | 0;

  let thumbH: number;
  if (maxValue > 1) {
    thumbH = asExtentInt((visible / (visible + maxValue)) * innerH);
    if (thumbH < 4) thumbH = 4;
    if (thumbH > innerH) thumbH = innerH;
  } else {
    thumbH = innerH;
  }

  return {
    width: innerW,
    height: Math.max(1, thumbH),
    travel: Math.max(0, innerH - thumbH),
  };
}

/**
 * HandleMouseCapturedMovement thumb drag.
 * `startValue` is the 1-based scroll_position when shouldScroll, else cur.
 * Returns the same units as startValue (1-based or 0-based accordingly).
 */
export function scrollBarDragValue(params: {
  deltaY: number;
  travel: number;
  startValue: number;
  maxIndex: number;
  /** When true, clamp result to [1, maxIndex+1] (pages); else [0, maxIndex]. */
  oneBased: boolean;
}): number {
  const travel = Math.max(1, params.travel | 0);
  const maxIdx = Math.max(0, params.maxIndex | 0);
  let next = Math.trunc((params.deltaY / travel) * maxIdx + params.startValue + 0.5);
  if (params.oneBased) {
    const pages = maxIdx + 1;
    if (next < 1) next = 1;
    if (next > pages) next = pages;
  } else {
    if (next < 0) next = 0;
    if (next > maxIdx) next = maxIdx;
  }
  return next;
}

/**
 * Where the thumb stands for one item taller than its list, in pixels from the
 * top: `position` counts from 1 to `pages`, `hidden` is what does not fit.
 */
export function oversizedScrollValue(position: number, pages: number, hidden: number): number {
  if (position <= 1 || pages <= 1) return 0;
  if (position >= pages) return hidden;
  return Math.trunc(((position - 1) / (pages - 1)) * hidden);
}

/** Y-up thumb center from 0..1 scroll fraction along travel. */
export function scrollBarThumbCenterY(travel: number, t: number): number {
  const tr = Math.max(0, asExtentInt(travel));
  return asExtentInt(truncDiv(tr, 2) - t * tr);
}

/** Which part of a scrollbar a bar-local point falls on. */
export type ScrollBarRegion = 'miss' | 'up' | 'down' | 'thumb' | 'before' | 'after';

/**
 * Bar-local (Y-down, origin at the bar's top-left) hit region of a
 * scrollbar drawn as it is laid out: the track (`trackHeight`) centred in
 * the bar (`barHeight`, the list's full height), the arrows filling the
 * space above and below it, and the thumb centred on the track at
 * `thumbCenterY` (Y-up, from the track's centre).
 */
export function scrollBarRegion(params: {
  barWidth: number;
  barHeight: number;
  trackHeight: number;
  thumbWidth: number;
  thumbHeight: number;
  thumbCenterY: number;
  hasThumb: boolean;
}, x: number, y: number): ScrollBarRegion {
  const barW = asExtentInt(params.barWidth);
  const barH = asExtentInt(params.barHeight);
  if (x < 0 || y < 0 || x > barW || y > barH) return 'miss';
  const trackH = Math.min(barH, asExtentInt(params.trackHeight));
  const trackTop = truncDiv(barH - trackH, 2);
  const trackBottom = trackTop + trackH;
  if (y < trackTop) return 'up';
  if (y >= trackBottom) return 'down';
  if (!params.hasThumb) return 'miss';
  const thumbH = Math.max(1, asExtentInt(params.thumbHeight));
  const thumbW = Math.max(1, asExtentInt(params.thumbWidth));
  const thumbTop = trackTop + truncDiv(trackH, 2) - asExtentInt(params.thumbCenterY) - truncDiv(thumbH, 2);
  const thumbLeft = truncDiv(barW - thumbW, 2);
  if (y >= thumbTop && y <= thumbTop + thumbH && x >= thumbLeft && x <= thumbLeft + thumbW) return 'thumb';
  return y < thumbTop ? 'before' : 'after';
}
