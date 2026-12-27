/**
 * What the TSL swoop race script calls do to the minigame.
 *
 * @file swoopScriptPhysics.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
import { Vector3 } from "@math";

interface SwoopPhysics {
  setJumpSpeed(speed: number): void;
  lateralAccel?: number;
  player?: { accel_lateral_secs: number };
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
 * obstacle it scraped along the side. The sideways value also becomes the
 * lateral acceleration, so the swoop steers differently (not at all after a
 * purely vertical push) until a script sets the acceleration again.
 */
export function applySwoopPlayerForce(miniGame: SwoopPhysics, force: Vector3){
  miniGame.setJumpSpeed(force.z);
  miniGame.lateralAccel = force.x;
  if(miniGame.player){ miniGame.player.accel_lateral_secs = force.x; }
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

/**
 * The name scripts get for a minigame object: the one its model file gives
 * itself, letter case included ("211TEL_MGM01").
 */
export function scriptModelName(model: { sourceModel?: { geometryHeader?: { modelName?: string } } } | undefined): string {
  return String(model?.sourceModel?.geometryHeader?.modelName ?? '').replace(/\0[\s\S]*$/g, '').trim();
}

interface DexterityHolder {
  getDEX(): number;
  isDebilitated?(): boolean;
}

/**
 * The player's Dexterity modifier as the swoop steering reads it: a
 * debilitated player keeps a penalty but loses any bonus.
 */
export function swoopDexterityModifier(player: DexterityHolder | undefined | null): number {
  if(!player) return 0;
  const mod = Math.floor((player.getDEX() - 10) / 2);
  return player.isDebilitated?.() ? Math.min(mod, 0) : mod;
}

/**
 * SWMG_SetLateralAccelerationPerSecond (TSL): the value is scaled by the
 * player's Dexterity, so an agile racer steers harder and stops sliding
 * sooner. K1 stores the value as given.
 */
export function swoopLateralAccel(value: number, dexterityModifier: number): number {
  return dexterityModifier * value * 0.3 + value;
}
