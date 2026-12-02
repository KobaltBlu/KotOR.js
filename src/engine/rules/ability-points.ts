/**
 * Point-buy cost of raising an ability by one: 1 below 14, 2 at 14-15, 3 from 16.
 */
export function costToIncreaseAbility(currentScore: number): number {
  const score = currentScore | 0;
  if(score < 14) return 1;
  if(score < 16) return 2;
  return 3;
}

/** Positive refund amount when decreasing from currentScore. */
export function costToDecreaseAbility(currentScore: number): number {
  const score = currentScore | 0;
  if(score <= 8) return 0;
  if(score <= 14) return 1;
  if(score <= 16) return 2;
  return 3;
}

/** A modifier as the ability screen shows it: "-1", "-" for none, "+2". */
export function formatAbilityModifier(mod: number): string {
  if(mod < 0) return String(mod);
  if(mod === 0) return '-';
  return `+${mod}`;
}
