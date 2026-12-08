/**
 * Where a playable preview starts the player (Play From Here).
 *
 * @file previewSpawn.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { Vector3, type Quaternion } from "@math";

/** Where a playable preview starts the player: a point and a facing on the floor plane. */
export interface PreviewSpawnPoint {
  x: number;
  y: number;
  z: number;
  facingX: number;
  facingY: number;
}

/** The way `camera` looks, flattened onto the floor plane (unit length; +Y when looking straight down). */
export function cameraFacing(camera: { quaternion: Quaternion } | undefined | null): { facingX: number; facingY: number } {
  if(!camera){
    return { facingX: 0, facingY: 1 };
  }
  const forward = new Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  const length = Math.hypot(forward.x, forward.y);
  if(length < 1e-6){
    return { facingX: 0, facingY: 1 };
  }
  return { facingX: forward.x / length, facingY: forward.y / length };
}
