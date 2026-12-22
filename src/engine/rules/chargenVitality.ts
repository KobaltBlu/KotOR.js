/**
 * Vitality shown on the character generation main panel: the creature's
 * base hit points, its first class's hit die and its Constitution modifier.
 * It tracks Constitution as the player changes attributes.
 */
export function chargenVitality(baseHitPoints: number, hitDie: number, constitution: number): number {
  return (baseHitPoints | 0) + (hitDie | 0) + Math.floor(((constitution | 0) - 10) / 2);
}
