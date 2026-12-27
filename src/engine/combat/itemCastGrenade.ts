import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import type { Creature } from "@engine/module/creature/Creature";

/**
 * grenade throw helpers — item-cast action
 * case 6 (baseitems ItemType 6).
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file itemCastGrenade.ts
 */

/** baseitems.2da ItemType for grenades. */
export const GRENADE_ITEM_TYPE = 6;

/** Under-handed throw when the target is within 10m. */
export const GRENADE_CLOSE_RANGE = 10;

/** pause timer 0x5DC for every grenade throw. */
export const GRENADE_PAUSE_MS = 1500;

/** conjure gate 0x320 (high throw) / 0x2BC (close, low throw). */
export const GRENADE_THROW_HIGH_GATE_MS = 800;
export const GRENADE_THROW_LOW_GATE_MS = 700;

export function isGrenadeItemType(itemType: number | undefined): boolean {
  return (itemType | 0) === GRENADE_ITEM_TYPE;
}

/** baseitems.2da ItemType of the TSL wrist launcher and its rockets. */
export const WRIST_LAUNCHER_ITEM_TYPE = 48;
export const ROCKET_ITEM_TYPE = 49;

/** conjure gate for anything fired from a wrist launcher. */
export const WRIST_LAUNCH_GATE_MS = 950;

/** Grenades and TSL rockets: used on an enemy, thrown or fired from the wrist. */
export function isThrownOrLaunchedItemType(itemType: number | undefined): boolean {
  return isGrenadeItemType(itemType) || (itemType | 0) === ROCKET_ITEM_TYPE;
}

/** A wrist launcher worn on either forearm. */
export function hasWristLauncher(creature: Creature | undefined): boolean {
  const equipment = creature?.equipment;
  return [equipment?.RIGHTARMBAND, equipment?.LEFTARMBAND].some(
    (item) => item?.baseItem?.itemType === WRIST_LAUNCHER_ITEM_TYPE
  );
}

/** Launched versions of the grenade powers, which fly straight at the target. */
const LAUNCHED_GRENADE_SPELLS: Record<number, number> = {
  87: 246, 88: 247, 89: 248, 90: 249, 91: 250, 92: 251, 93: 252, 94: 253, 95: 254,
  186: 255, 187: 256,
};
const FIRST_LAUNCHED_GRENADE_SPELL = 246;

export function convertGrenadeSpellId(creature: Creature | undefined, spellId: number): number {
  const launched = LAUNCHED_GRENADE_SPELLS[spellId];
  return launched !== undefined && hasWristLauncher(creature) ? launched : spellId;
}

/** A hand-thrown grenade goes to a spot; a launched one or a rocket to its target. */
export function isThrownAtSpot(itemType: number | undefined, spellId: number): boolean {
  return isGrenadeItemType(itemType) && spellId < FIRST_LAUNCHED_GRENADE_SPELL;
}

/**
 * appearance MODELTYPE check — only B (body) and F (full) rigs carry the
 * grenade throw animations. Everything else snaps to READY.
 */
export function canPlayGrenadeThrowAnim(modeltype: string | undefined): boolean {
  const c = String(modeltype ?? '').charAt(0).toUpperCase();
  return c === 'B' || c === 'F';
}

/**
 * case 6 animation pick. Distance is compared squared against
 * GRENADE_CLOSE_RANGE to match the engine.
 */
export function resolveGrenadeThrowAnim(
  modeltype: string | undefined,
  distanceSq: number,
  wristLauncher: boolean = false
): ModuleCreatureAnimState {
  if(!canPlayGrenadeThrowAnim(modeltype)){
    return ModuleCreatureAnimState.READY;
  }
  if(wristLauncher) return ModuleCreatureAnimState.WRIST_LAUNCH;
  return distanceSq < (GRENADE_CLOSE_RANGE * GRENADE_CLOSE_RANGE)
    ? ModuleCreatureAnimState.THROW_LOW
    : ModuleCreatureAnimState.THROW_HIGH;
}

/**
 * conjure gate before SpellCastAndImpact fires. The low (close) throw
 * releases slightly earlier than the high lob.
 */
export function resolveGrenadeGateMs(anim: ModuleCreatureAnimState): number {
  if(anim === ModuleCreatureAnimState.WRIST_LAUNCH) return WRIST_LAUNCH_GATE_MS;
  return anim === ModuleCreatureAnimState.THROW_LOW
    ? GRENADE_THROW_LOW_GATE_MS
    : GRENADE_THROW_HIGH_GATE_MS;
}
