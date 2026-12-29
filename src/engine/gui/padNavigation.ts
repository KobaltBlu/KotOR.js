/**
 * Pad / keyboard focus helpers for menus.
 *
 * Pure geometry so it can be tested without a renderer. Rectangles are in the
 * GUI scene's space, where y grows upward.
 *
 * @file padNavigation.ts
 */

export type PadDirection = 'up' | 'down' | 'left' | 'right';

export interface PadRect {
  /** Centre x. */
  x: number;
  /** Centre y (y grows upward). */
  y: number;
  w: number;
  h: number;
}

/**
 * Index of the candidate that the focus should move to from `from` when
 * pressing `dir`, or -1 when nothing lies that way. Prefers candidates that
 * overlap `from` on the cross axis, then the nearest along the direction.
 */
export function pickSpatialNeighbor(from: PadRect, candidates: readonly PadRect[], dir: PadDirection): number {
  let best = -1;
  let bestScore = Infinity;
  const vertical = dir === 'up' || dir === 'down';
  for(let i = 0; i < candidates.length; i++){
    const c = candidates[i];
    if(c === from) continue;

    // Distance along the direction, edge to edge, must point the right way.
    let along: number;
    switch(dir){
      case 'up':    along = (c.y - c.h / 2) - (from.y + from.h / 2); break;
      case 'down':  along = (from.y - from.h / 2) - (c.y + c.h / 2); break;
      case 'left':  along = (from.x - from.w / 2) - (c.x + c.w / 2); break;
      case 'right': along = (c.x - c.w / 2) - (from.x + from.w / 2); break;
    }
    // Allow small overlaps (controls in a tight stack), but the centre must
    // still be on the correct side.
    const centreAlong = vertical
      ? (dir === 'up' ? c.y - from.y : from.y - c.y)
      : (dir === 'right' ? c.x - from.x : from.x - c.x);
    if(centreAlong <= 0.5) continue;
    along = Math.max(0, along);

    // Gap on the cross axis (0 when the two overlap).
    const cross = vertical
      ? Math.max(0, Math.abs(c.x - from.x) - (c.w + from.w) / 2)
      : Math.max(0, Math.abs(c.y - from.y) - (c.h + from.h) / 2);
    const centreCross = vertical ? Math.abs(c.x - from.x) : Math.abs(c.y - from.y);

    const score = along + cross * 4 + centreCross * 0.1;
    if(score < bestScore){
      bestScore = score;
      best = i;
    }
  }
  return best;
}

/** Index of the top-left-most rectangle (reading order), or -1 for an empty list. */
export function pickFirstInReadingOrder(rects: readonly PadRect[]): number {
  let best = -1;
  for(let i = 0; i < rects.length; i++){
    if(best < 0){ best = i; continue; }
    const a = rects[i];
    const b = rects[best];
    const aTop = a.y + a.h / 2;
    const bTop = b.y + b.h / 2;
    // Treat rows within a few pixels as the same line, then go left to right.
    if(Math.abs(aTop - bTop) <= 4){
      if(a.x - a.w / 2 < b.x - b.w / 2) best = i;
    }else if(aTop > bTop){
      best = i;
    }
  }
  return best;
}

/** Control names that mean "go back / close" when a menu has no explicit B button. */
export const PAD_BACK_BUTTON_NAMES = [
  'BTN_BACK', 'BTN_EXIT', 'BTN_CANCEL', 'BTN_CLOSE', 'BTN_RETURN',
  // Info boxes with a single OK close on B as well.
  'BTN_OK',
];

/** Index of the best back / cancel candidate in `names`, by priority, or -1. */
export function pickBackButtonName(names: readonly string[]): number {
  const upper = names.map((n) => String(n || '').toUpperCase());
  for(const wanted of PAD_BACK_BUTTON_NAMES){
    const idx = upper.indexOf(wanted);
    if(idx >= 0) return idx;
  }
  return -1;
}

/**
 * Where the highlight goes in an open drop-down list when the pad or arrow
 * keys press `dir`. Up and down move one row and stop at the ends; left and
 * right do nothing but are still used up, so focus cannot leave the open
 * list. A closed list uses nothing (`consumed` false).
 */
export function trapPadDirection(open: boolean, index: number, count: number, dir: PadDirection): { index: number; consumed: boolean } {
  if(!open) return { index, consumed: false };
  if(count <= 0) return { index: -1, consumed: true };
  if(index < 0 || index >= count){
    if(dir === 'up') return { index: count - 1, consumed: true };
    if(dir === 'down') return { index: 0, consumed: true };
    return { index, consumed: true };
  }
  switch(dir){
    case 'up': return { index: Math.max(0, index - 1), consumed: true };
    case 'down': return { index: Math.min(count - 1, index + 1), consumed: true };
    default: return { index, consumed: true };
  }
}

/** A spot in a feat or power chart: a row and the step along it. */
export interface ChartPlace {
  row: number;
  tier: number;
}

const CHART_TIERS = 3;

/**
 * The entry of a chart row that a click picks: the one under the pointer, or
 * the first when the click falls beside them. Entries past an empty step
 * can't be clicked in either game.
 */
export function pickChartEntry<T>(row: readonly (T | undefined | null)[], isOver: (tier: number) => boolean): T | undefined {
  for(let tier = 0; tier < CHART_TIERS && row[tier]; tier++){
    if(isOver(tier)) return row[tier]!;
  }
  return row[0] ?? undefined;
}

/**
 * Next spot in a chart of rows with up to three steps each. Left and right stay
 * on the row and only reach steps it has; up and down wrap round, and land on
 * the furthest step the new row has when it is shorter.
 */
export function stepChart(rows: readonly (readonly unknown[])[], at: ChartPlace, dir: PadDirection): ChartPlace {
  if(!rows.length) return at;
  if(dir === 'right'){
    const tier = at.tier + 1;
    return tier < CHART_TIERS && rows[at.row]?.[tier] ? { row: at.row, tier } : at;
  }
  let row = at.row;
  let tier = at.tier;
  if(dir === 'left') tier--;
  else row = (row + (dir === 'up' ? -1 : 1) + rows.length) % rows.length;
  while(tier >= 0 && !rows[row]?.[tier]) tier--;
  return tier >= 0 ? { row, tier } : at;
}
