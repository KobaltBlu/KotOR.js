/**
 * The values the games accept for minigame objects. A value that fails its
 * check, from an area file or a script, leaves the old one in place.
 *
 * @file miniGameLimits.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
interface FollowerValues {
  hit_points: number;
  max_hps: any;
  sphere_radius: number;
  invince_period: number;
  num_loops: any;
}

interface BulletValues {
  speed: number;
  lifespan: any;
  target_type: any;
}

interface TargetingValues {
  horizSpread: number;
  vertSpread: number;
  sensingRadius: number;
  inaccuracy: number;
}

export function setFollowerValue(follower: FollowerValues, key: 'hit_points' | 'max_hps' | 'sphere_radius' | 'invince_period', value: number): void {
  const accepted = key === 'hit_points' || key === 'max_hps' ? value > 0 : value >= 0;
  if(accepted){ follower[key] = value; }
}

/** The player takes -1 (for ever) or any count above 0; an enemy only -1 or 1. */
export function setTrackLoops(follower: FollowerValues, loops: number, isPlayer: boolean): void {
  if(loops === -1 || loops === 1 || (isPlayer && loops > 0)){ follower.num_loops = loops; }
}

export function setBulletValue(bullet: BulletValues, key: 'speed' | 'lifespan', value: number): void {
  if(key === 'lifespan' ? value > 0 : value >= 0){ bullet[key] = value; }
}

export function setBulletTarget(bullet: BulletValues, targetType: number): void {
  if((targetType & 0x11111110) === 0){ bullet.target_type = targetType; }
}

/** The spreads may also be -1, a gun that never fires. */
export function setTargetingValue(bank: TargetingValues, key: keyof TargetingValues, value: number): void {
  const isSpread = key === 'horizSpread' || key === 'vertSpread';
  if(value >= 0 || (isSpread && value === -1)){ bank[key] = value; }
}
