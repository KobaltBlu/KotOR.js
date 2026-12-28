import type { DLGGraphLayout } from "@apps/forge/settings/forgeEditorsSettings";

/**
 * Where the graph's cards go, and what part of them is in view. The middle
 * of the selected line's card is the origin.
 *
 * @file dlgGraphLayout.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export const CARD = { width: 250, height: 104 };
export const CENTER_CARD = { width: 300, height: 150 };
const GAP = 14;
/** Between the selected line and the cards beside it, for the links to be seen. */
const REACH = 56;
const LABEL = 22;
const ADD_HEIGHT = 32;

export const MIN_SCALE = 0.3;
export const MAX_SCALE = 2;
/** The view that fits itself never makes the cards smaller than can be read. */
const MIN_FIT_SCALE = 0.65;
const MARGIN = 24;

export interface Point { x: number; y: number }
export interface Size { width: number; height: number }
export interface Bounds { left: number; top: number; right: number; bottom: number }

export interface GraphPlaces {
  /** Top left corners of the cards. */
  inbound: Point[];
  outbound: Point[];
  add: Point;
  inLabel: Point;
  outLabel: Point;
  bounds: Bounds;
}

/** Cards in lines of at most `perLine`, each line in the middle; from 0 outward along the second axis. */
function lines(count: number, perLine: number, size: number, depth: number): { along: number; out: number }[] {
  return Array.from({ length: count }, (_, i) => {
    const line = Math.floor(i / perLine);
    const inLine = Math.min(perLine, count - line * perLine);
    return {
      along: (i % perLine) * (size + GAP) - (inLine * (size + GAP) - GAP) / 2,
      out: line * (depth + GAP),
    };
  });
}

/** `view` is how much is on screen: cards that don't fit beside each other go on another line. */
export function placeGraph(layout: DLGGraphLayout, inboundCount: number, outboundCount: number, view: Size): GraphPlaces {
  const { width: w, height: h } = CARD;
  const { width: cw, height: ch } = CENTER_CARD;
  let places: Omit<GraphPlaces, "bounds">;
  if (layout === "vertical") {
    const perLine = Math.max(2, Math.floor((view.width - 2 * MARGIN + GAP) / (w + GAP)));
    const inTop = -ch / 2 - REACH - h;
    const add = { x: -cw / 2, y: ch / 2 + GAP };
    const outTop = add.y + ADD_HEIGHT + REACH;
    const inbound = lines(inboundCount, perLine, w, h).map(({ along, out }) => ({ x: along, y: inTop - out }));
    const outbound = lines(outboundCount, perLine, w, h).map(({ along, out }) => ({ x: along, y: outTop + out }));
    places = {
      inbound,
      outbound,
      add,
      inLabel: { x: inbound[0]?.x ?? 0, y: Math.min(...inbound.map(({ y }) => y), 0) - LABEL },
      outLabel: { x: outbound[0]?.x ?? 0, y: outTop - LABEL },
    };
  } else {
    const perLine = Math.max(3, Math.floor((view.height - 2 * MARGIN - LABEL + GAP) / (h + GAP)));
    const inLeft = -cw / 2 - REACH - w;
    const outLeft = cw / 2 + REACH;
    const inbound = lines(inboundCount, perLine, h, w).map(({ along, out }) => ({ x: inLeft - out, y: along }));
    const outbound = lines(outboundCount, perLine, h, w).map(({ along, out }) => ({ x: outLeft + out, y: along }));
    places = {
      inbound,
      outbound,
      add: { x: -cw / 2, y: ch / 2 + GAP },
      inLabel: { x: inbound[0]?.x ?? 0, y: (inbound[0]?.y ?? 0) - LABEL },
      outLabel: { x: outLeft, y: (outbound[0]?.y ?? 0) - LABEL },
    };
  }
  const cards = places.inbound.concat(places.outbound);
  return {
    ...places,
    bounds: {
      left: Math.min(-cw / 2, ...cards.map(({ x }) => x)),
      right: Math.max(cw / 2, ...cards.map(({ x }) => x + w)),
      top: Math.min(-ch / 2, ...cards.map(({ y }) => y - LABEL)),
      bottom: Math.max(places.add.y + ADD_HEIGHT, ...cards.map(({ y }) => y + h)),
    },
  };
}

/** The scale at which all of it is in view, as far as it can still be read. */
export function fitScale(bounds: Bounds, view: Size): number {
  const scale = Math.min(
    (view.width - 2 * MARGIN) / (bounds.right - bounds.left),
    (view.height - 2 * MARGIN) / (bounds.bottom - bounds.top),
  );
  return Math.max(MIN_FIT_SCALE, Math.min(1, scale));
}

/** Where the origin goes, from the middle of the view: all of it in the middle, but never the selected line out of view. */
export function fitPan(bounds: Bounds, view: Size, scale: number): Point {
  const axis = (from: number, to: number, size: number, card: number) => {
    const most = Math.max(0, size / 2 - (card / 2) * scale - MARGIN);
    return Math.max(-most, Math.min(most, (-(from + to) / 2) * scale));
  };
  return {
    x: axis(bounds.left, bounds.right, view.width, CENTER_CARD.width),
    y: axis(bounds.top, bounds.bottom, view.height, CENTER_CARD.height),
  };
}

/** Zoom with what is at `at` (from the middle of the view) staying where it is. */
export function zoomAt(pan: Point, scale: number, factor: number, at: Point): { pan: Point; scale: number } {
  const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale * factor));
  const by = next / scale;
  return { scale: next, pan: { x: at.x - (at.x - pan.x) * by, y: at.y - (at.y - pan.y) * by } };
}
