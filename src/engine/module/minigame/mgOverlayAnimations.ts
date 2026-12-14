/**
 * Overlay animations started by SWMG_PlayAnimation on a minigame object.
 *
 * A minigame object owns several models (a swoop player has the bike, the
 * HUD camera and the distortion effect), and the scripts play one name on
 * all of them: the race's gear shift plays gearN / gearNl on the bike and
 * on the HUD camera, where they slide the gear chevrons into view. Each model
 * keeps its own overlay, so replaying a name only replaces that model's
 * copy. Names match without regard to case (the race heartbeat plays
 * "MinOne0" against the model's "minone0").
 *
 * @file mgOverlayAnimations.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export interface MGOverlayManager {
  model?: unknown;
  currentAnimation?: { name?: string } | null;
}

function sameName(a: string | undefined, b: string): boolean {
  return (a ?? '').toLowerCase().trim() === b;
}

/** Drop this model's overlay of `name`, if it has one. */
export function removeModelOverlay<T extends MGOverlayManager>(managers: T[], model: unknown, name: string): void {
  const key = name.toLowerCase().trim();
  const index = managers.findIndex((am) => am?.model === model && sameName(am?.currentAnimation?.name, key));
  if(index >= 0){
    managers.splice(index, 1);
  }
}

/** Drop every model's overlay of `name`. */
export function removeOverlays<T extends MGOverlayManager>(managers: T[], name: string): void {
  const key = name.toLowerCase().trim();
  for(let i = managers.length - 1; i >= 0; i--){
    if(sameName(managers[i]?.currentAnimation?.name, key)){
      managers.splice(i, 1);
    }
  }
}
