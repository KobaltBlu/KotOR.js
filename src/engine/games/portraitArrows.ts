/** The good and bad effect arrows a party portrait can show at once. */
const LEADER_MAX = 9;
const MEMBER_MAX = 5;

/** How far apart the leader's arrows sit once five or more share the portrait. */
const LEADER_CROWDED_STEP: Record<number, number> = { 5: 10, 6: 8, 7: 7, 8: 6, 9: 5 };

/** What a party member's portrait is marked with: the most serious one only. */
export type PortraitMark = 'down' | 'levelup' | 'debilitated' | 'none';

export type PortraitArrowOptions = {
  /** Good effects stack downwards, bad ones upwards. */
  good: boolean;
  /** The leader's larger portrait. */
  leader: boolean;
  portraitHeight: number;
  /** Where a single arrow sits, down from the portrait's top. */
  restTop: number;
};

/**
 * Where each effect arrow's top sits in a portrait, one arrow per effect.
 * Up to four spread out around the resting place; more fill the portrait from
 * its top (good) or bottom (bad).
 */
export function portraitArrowTops(count: number, options: PortraitArrowOptions): number[] {
  const { good, leader, portraitHeight, restTop } = options;
  const shown = Math.min(count, leader ? LEADER_MAX : MEMBER_MAX);
  const direction = good ? 1 : -1;
  const spread = leader ? 10 : 5;
  const crowded = shown > 4;
  const step = crowded && leader ? LEADER_CROWDED_STEP[shown] : spread;

  let top = restTop - direction * (shown - 1) * (spread >> 1);
  if(crowded) top = good ? 1 : portraitHeight - (leader ? 16 : 8) - 1;

  const tops: number[] = [];
  for(let i = 0; i < shown; i++){
    tops.push(top);
    top += direction * step;
    // The steps don't divide the portrait evenly: seven and eight close up twice.
    if((shown === 7 || shown === 8) && (i === 0 || i === 2)) top -= direction;
  }
  return tops;
}

/** The mark for a party member's portrait. Only one shows at a time. */
export function portraitMark(member: { isDead?(): boolean; canLevelUp?(): boolean; isDebilitated?(): boolean }, canLevel = true): PortraitMark {
  if(member.isDead?.()) return 'down';
  if(canLevel && member.canLevelUp?.()) return 'levelup';
  if(member.isDebilitated?.()) return 'debilitated';
  return 'none';
}
