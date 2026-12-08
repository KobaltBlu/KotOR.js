import { Vector3 } from "@math";

/**
 * Where a companion who just joined through the party selection screen
 * appears. Both games put them beside the leader rather than at the area's
 * entry point: on the leader's follow trail when there is one, otherwise in
 * formation around the leader, then moved onto open ground. If that spot has
 * no clear walk line back to the leader they appear next to the leader.
 *
 * @file party-join-placement.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export interface JoinPlacementDeps {
  /** Trail goal for party slot `index` (1 or 2); false while the trail is cold. */
  followGoal(index: number, out: Vector3): boolean;
  /** Nearest open, walkable spot around `center`; false when there is none. */
  findOpen(center: Vector3, out: Vector3): boolean;
  /** Whether a creature can walk straight from `from` to `to`. */
  lineClear(from: Vector3, to: Vector3): boolean;
}

const _open = new Vector3();

/**
 * @param leaderPosition - Party leader position
 * @param leaderFacing - Party leader facing (radians, same as rotation.z)
 * @param formationOffset - Local formation offset for this slot
 * @param index - Party slot of the joining member (1 or 2)
 * @param deps - Trail / walkmesh queries
 * @param out - Receives the position
 */
export function computeJoinPosition(
  leaderPosition: Vector3,
  leaderFacing: number,
  formationOffset: Readonly<{ x: number; y: number }>,
  index: number,
  deps: JoinPlacementDeps,
  out: Vector3
): Vector3 {
  if(!deps.followGoal(index, out)){
    const cos = Math.cos(leaderFacing);
    const sin = Math.sin(leaderFacing);
    out.set(
      leaderPosition.x + (formationOffset.x * cos - formationOffset.y * sin),
      leaderPosition.y + (formationOffset.x * sin + formationOffset.y * cos),
      leaderPosition.z
    );
  }

  if(deps.findOpen(out, _open)){
    out.copy(_open);
  }

  if(!deps.lineClear(out, leaderPosition)){
    out.copy(leaderPosition);
    if(deps.findOpen(out, _open)){
      out.copy(_open);
    }
  }

  return out;
}
