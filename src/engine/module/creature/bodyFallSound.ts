import { GameState } from "@engine/runtime/GameState";

type FallColumn = 'falldirt' | 'fallhard' | 'fallmetal' | 'fallwater';

/** surfacemat.2da rows a falling body makes a sound on; the others are silent. */
const FALL_COLUMNS: Readonly<Record<number, FallColumn>> = {
  1: 'falldirt', 3: 'falldirt', 14: 'falldirt',
  4: 'fallhard', 5: 'fallhard', 9: 'fallhard', 15: 'fallhard',
  6: 'fallwater', 11: 'fallwater', 12: 'fallwater', 13: 'fallwater',
  10: 'fallmetal',
};

/** How far a falling body is heard: at full volume within the first, not at all past the second. */
export const BODY_FALL_MIN_DISTANCE = 10;
export const BODY_FALL_MAX_DISTANCE = 20;

/**
 * The sound of a body hitting the ground.
 * @param soundAppType the appearance's soundapptype, an appearancesndset.2da row
 * @param surfaceId the surface underfoot
 */
export function bodyFallSound(soundAppType: number, surfaceId: number): string {
  const column = FALL_COLUMNS[surfaceId];
  if(!column) return '';
  const resRef = GameState.TwoDAManager.datatables.get('appearancesndset')?.rows?.[soundAppType]?.[column];
  return resRef && resRef !== '****' ? String(resRef).toLowerCase() : '';
}
