import { ModuleItemProperty } from "@core/enums/module/ModuleItemProperty";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";

type WeaponLike = { properties?: { propertyName?: number }[] } | undefined | null;

/** True when the weapon carries the DoorCutting item property (TSL plasma torch). */
export function isDoorCuttingWeapon(weapon: WeaponLike): boolean {
  return !!weapon?.properties?.some(p => p?.propertyName === ModuleItemProperty.DoorCutting);
}

/**
 * Damage a door cutting weapon deals to a door or placeable: the target's
 * whole current hit points, whatever its damage resistance (TSL 101PER medbay
 * door has resistance 100 to every damage type). Undefined when the rule does
 * not apply, so normal mitigated damage stands.
 */
export function getDoorCuttingDamage(weapon: WeaponLike, target: GameObject | undefined): number | undefined {
  if(!target || !isDoorCuttingWeapon(weapon)) return undefined;
  if(!isDoor(target) && !isPlaceable(target)) return undefined;
  return Math.max(0, target.currentHP | 0);
}
