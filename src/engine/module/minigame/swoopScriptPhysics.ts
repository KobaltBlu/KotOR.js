/**
 * What the TSL swoop race script calls do to the minigame.
 *
 * @file swoopScriptPhysics.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
import { Vector3 } from "@math";

interface SwoopPhysics {
  setJumpSpeed(speed: number): void;
  physicsPrev?: { acceleration: Vector3 };
  physicsNext?: { acceleration: Vector3 };
}

interface WorldPositioned {
  updateWorldMatrix(parents: boolean, children: boolean): void;
  getWorldPosition(target: Vector3): unknown;
}

/**
 * SWMG_PlayerApplyForce: the force replaces the swoop's sideways speed (x)
 * and its jump speed (z). The race scripts use it to knock the swoop off an
 * obstacle it scraped along the side.
 */
export function applySwoopPlayerForce(miniGame: SwoopPhysics, force: Vector3){
  miniGame.setJumpSpeed(force.z);
  if(miniGame.physicsPrev){ miniGame.physicsPrev.acceleration.x = force.x; }
  if(miniGame.physicsNext){ miniGame.physicsNext.acceleration.x = force.x; }
}

/**
 * SWMG_GetPosition for an obstacle (TSL): where its model sits in the world.
 * The race crash scripts compare it with the swoop's position to tell a
 * head-on crash from a scrape along the side. 0,0,0 when it has no model.
 */
export function swoopObstaclePosition(obstacle: { models?: WorldPositioned[] }, out = new Vector3()): Vector3 {
  out.set(0, 0, 0);
  const model = obstacle.models?.[0];
  if(model){
    model.updateWorldMatrix(true, false);
    model.getWorldPosition(out);
  }
  return out;
}
