import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { GameState } from "@engine/runtime/GameState";
import { ItemTypeCategory } from "@engine/menu/actionMenuItemRules";
import { EventUserDefined } from "@engine/nwscript/events/EventUserDefined";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";

/**
 * battleCircle.ts
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * The rules of TSL's duels (the Mandalorian battle circle, the handmaidens'
 * training). A script lists what the party may not do, and the first breach
 * is recorded and announced to the area, whose script ends the fight.
 *
 * @file battleCircle.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const ForfeitCondition = {
  NO_FORCE_POWERS: 0x01,
  NO_ITEMS: 0x02,
  NO_WEAPONS: 0x04,
  /** Only the vibrosword handed out for the duel (tag pl_sword). */
  DUEL_SWORD_ONLY: 0x08,
  NO_ARMOR: 0x10,
  NO_RANGED: 0x20,
  NO_LIGHTSABERS: 0x40,
  /** Items are out, energy shields worn on the forearm excepted. */
  NO_ITEMS_BUT_SHIELDS: 0x80,
} as const;

const DUEL_SWORD_TAG = 'pl_sword';
/** User-defined event the area gets when a rule is broken. */
const EVENT_FORFEIT = 4001;

function isForbidden(condition: number): boolean {
  return (GameState.PartyManager.ForfeitConditions & condition) !== 0;
}

function forfeit(condition: number): void {
  GameState.PartyManager.LastForfeitViolation = condition;
  const module = GameState.module;
  if(!module?.area) return;
  const event = new GameState.GameEventFactory.EventSignalEvent();
  event.setCaller(module.area as any);
  event.setObject(module.area as any);
  const userDefined = new EventUserDefined();
  userDefined.setInt(0, EVENT_FORFEIT);
  event.setEvent(userDefined);
  event.setDay(module.timeManager?.pauseDay ?? 0);
  event.setTime(module.timeManager?.pauseTime ?? 0);
  module.addEvent(event);
}

/** The player ordered a creature to use a Force power. */
export function checkForfeitOnForcePower(creature: Creature): void {
  if(!GameState.PartyManager?.ForfeitConditions || !creature.isPartyMember()) return;
  if(isForbidden(ForfeitCondition.NO_FORCE_POWERS)) forfeit(ForfeitCondition.NO_FORCE_POWERS);
}

/**
 * A creature used an item. `instant` is an item used from the inventory
 * screen, which only the plain "no items" rule covers.
 */
export function checkForfeitOnItemUse(creature: Creature, item: Item, instant: boolean): void {
  if(!GameState.PartyManager?.ForfeitConditions || !creature.isPartyMember()) return;
  if(isForbidden(ForfeitCondition.NO_ITEMS)){
    forfeit(ForfeitCondition.NO_ITEMS);
  }else if(
    !instant && isForbidden(ForfeitCondition.NO_ITEMS_BUT_SHIELDS) &&
    item.baseItem?.itemType !== ItemTypeCategory.FOREARM_BANDS
  ){
    forfeit(ForfeitCondition.NO_ITEMS_BUT_SHIELDS);
  }
}

/** A creature put a weapon in its hands or armour on. */
export function checkForfeitOnEquip(creature: Creature, slot: number, item: Item): void {
  if(!GameState.PartyManager?.ForfeitConditions || !creature.isPartyMember()) return;
  if(slot === ModuleCreatureArmorSlot.ARMOR){
    if(isForbidden(ForfeitCondition.NO_ARMOR)) forfeit(ForfeitCondition.NO_ARMOR);
    return;
  }
  if(slot !== ModuleCreatureArmorSlot.RIGHTHAND && slot !== ModuleCreatureArmorSlot.LEFTHAND) return;
  if(isForbidden(ForfeitCondition.NO_WEAPONS)){
    forfeit(ForfeitCondition.NO_WEAPONS);
  }else if(
    isForbidden(ForfeitCondition.DUEL_SWORD_ONLY) &&
    (item.getTag() || '').toLowerCase() !== DUEL_SWORD_TAG
  ){
    forfeit(ForfeitCondition.DUEL_SWORD_ONLY);
  }else if(isForbidden(ForfeitCondition.NO_RANGED) && item.isRangedWeapon()){
    forfeit(ForfeitCondition.NO_RANGED);
  }else if(isForbidden(ForfeitCondition.NO_LIGHTSABERS) && item.isLightsaber()){
    forfeit(ForfeitCondition.NO_LIGHTSABERS);
  }
}
