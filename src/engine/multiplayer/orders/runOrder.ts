import { OrderRefused } from "@engine/multiplayer/orders/OrderRefused";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import type { Action } from "@engine/actions/Action";
import { clearAllCombatActions } from "@engine/combat/combatOrders";
import type { CombatRoundAction } from "@engine/combat/CombatRoundAction";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { isCreature } from "@engine/module/guards/isCreature";
import { isDoor } from "@engine/module/guards/isDoor";
import { isItem } from "@engine/module/guards/isItem";
import type { Item } from "@engine/module/Item";
import { OrderKind } from "@engine/multiplayer/orders/Order";
import type { Order } from "@engine/multiplayer/orders/Order";
import { GameState } from "@engine/runtime/GameState";
import { TalentFeat, TalentSpell } from "@engine/talents";

/** Slots a player can fill; creature claws and hides are not theirs to change. */
const PLAYER_SLOTS = new Set<number>([
  ModuleCreatureArmorSlot.HEAD, ModuleCreatureArmorSlot.ARMOR, ModuleCreatureArmorSlot.ARMS,
  ModuleCreatureArmorSlot.RIGHTHAND, ModuleCreatureArmorSlot.LEFTHAND, ModuleCreatureArmorSlot.LEFTARMBAND,
  ModuleCreatureArmorSlot.RIGHTARMBAND, ModuleCreatureArmorSlot.IMPLANT, ModuleCreatureArmorSlot.BELT,
  ModuleCreatureArmorSlot.RIGHTHAND2, ModuleCreatureArmorSlot.LEFTHAND2,
]);

function refuse(why: string): never {
  throw new OrderRefused(why);
}

/** The host's own equipment screen refuses this too, as in an enviro-suit. */
function refuseInRestrictedArea(creature: Creature): void {
  if((creature.area ?? GameState.module?.area)?.restrictMode) refuse('You can\'t change equipment here');
}

function targetOf(order: Order, creature: Creature): GameObject {
  const target = order.target ? GameState.GameObjectManager.GetClientObjectById(order.target) : undefined;
  if(!target || target.destroyed || (target.area && creature.area && target.area !== creature.area)) refuse('That is no longer here');
  return target;
}

/** The item, if this player carries it or their character wears it. */
function itemOf(order: Order, creature: Creature): Item {
  const { inventory } = GameState.InventoryManager;
  const tag = new TextDecoder().decode(order.data).toLowerCase();
  const item = inventory.find((i) => i?.id === order.item)
    ?? Object.values(creature.equipment ?? {}).find((i) => (i as Item | undefined)?.id === order.item)
    // It joined a stack or left one just now, and has another number since.
    ?? (tag ? inventory.find((i) => i?.getTag().toLowerCase() === tag) : undefined);
  if(!isItem(item)) refuse('You no longer have that item');
  return item as Item;
}

function queue(creature: Creature, action: Action, target: GameObject | undefined, item?: Item): void {
  if(target) action.setParameter(0, ActionParameterType.DWORD, target.id);
  if(item) action.setParameter(1, ActionParameterType.DWORD, item.id);
  creature.actionQueue.addFront(action);
}

/** A new errand replaces the last one, but doesn't pull anyone out of a fight. */
function startErrand(creature: Creature): void {
  if(!creature.combatData?.combatState) creature.clearAllActions(true);
}

/**
 * On the host: checks a guest's order against the real game, then gives it the
 * way the host's own menus do. Throws `OrderRefused` when it isn't allowed.
 */
export function runOrder(creature: Creature, order: Order, queued: (serial: number) => CombatRoundAction | undefined): void {
  if(creature.isDead()) refuse('Your character is down');
  const { ActionFactory, InventoryManager } = GameState;
  switch(order.kind){
    case OrderKind.Attack: {
      const target = targetOf(order, creature);
      if(target === creature || GameState.PartyManager.party.includes(target as Creature)) refuse('You can\'t attack the party');
      if(isCreature(target) && !target.isHostile(creature)) refuse('They aren\'t hostile');
      if(order.value > 0 && !creature.getHasFeat(order.value)) refuse('Your character doesn\'t have that feat');
      startErrand(creature);
      creature.playerAttackCreature(target, order.value > 0 ? new TalentFeat(order.value) : undefined);
      return;
    }
    case OrderKind.CastPower: {
      if(!creature.getHasSpell(order.value)) refuse('Your character doesn\'t have that power');
      const target = targetOf(order, creature);
      startErrand(creature);
      new TalentSpell(order.value).useTalentOnObject(target, creature, { isUserAction: true });
      return;
    }
    case OrderKind.CastFromItem: {
      const item = itemOf(order, creature);
      const property = item.properties[order.extra];
      if(!property?.isUseable() || property.subType !== order.value) refuse('That item can\'t do that');
      const target = targetOf(order, creature);
      startErrand(creature);
      item.scheduleItemCastSpell(creature, target, order.value, { isUserAction: true, activePropertyIndex: order.extra });
      return;
    }
    case OrderKind.UseItemNow:
      itemOf(order, creature).instantUseItem(creature);
      return;
    case OrderKind.Equip: {
      refuseInRestrictedArea(creature);
      const item = itemOf(order, creature);
      if(!PLAYER_SLOTS.has(order.value) || !InventoryManager.isItemUsableInSlot(item, order.value)
        || !InventoryManager.isItemUsableBy(item, creature)) refuse('Your character can\'t wear that');
      if(!InventoryManager.inventory.includes(item)) refuse('That is already worn');
      void creature.equipItem(order.value, item);
      return;
    }
    case OrderKind.Unequip:
      refuseInRestrictedArea(creature);
      if(!PLAYER_SLOTS.has(order.value)) refuse('That can\'t be taken off');
      creature.unequipSlot(order.value);
      return;
    case OrderKind.SwitchWeapons:
      ActionFactory.AddSwitchWeaponsAction(creature);
      return;
    case OrderKind.OpenDoor:
    case OrderKind.CloseDoor: {
      const door = targetOf(order, creature);
      if(!isDoor(door)) refuse('That isn\'t a door');
      startErrand(creature);
      if(order.kind === OrderKind.OpenDoor) creature.actionOpenDoor(door);
      else creature.actionCloseDoor(door);
      return;
    }
    case OrderKind.UseObject: {
      const target = targetOf(order, creature);
      if(!target.isUseable()) refuse('That can\'t be used');
      startErrand(creature);
      creature.actionUseObject(target);
      return;
    }
    case OrderKind.Talk: {
      const target = targetOf(order, creature);
      const resref = target.getConversation()?.resref;
      if(!resref || target.isDead()) refuse('They have nothing to say');
      startErrand(creature);
      target.clearAllActions();
      creature.actionDialogObject(target, resref, false, undefined, undefined, true);
      return;
    }
    case OrderKind.Unlock: {
      const target = targetOf(order, creature);
      const item = order.item ? itemOf(order, creature) : undefined;
      startErrand(creature);
      queue(creature, new ActionFactory.ActionUnlockObject(), target, item);
      return;
    }
    case OrderKind.Heal: {
      const target = targetOf(order, creature);
      const item = itemOf(order, creature);
      startErrand(creature);
      queue(creature, new ActionFactory.ActionHeal(), target, item);
      return;
    }
    case OrderKind.SetMine: {
      const item = itemOf(order, creature);
      const target = targetOf(order, creature);
      const action = new ActionFactory.ActionSetMine();
      action.setParameter(0, ActionParameterType.DWORD, item.id);
      action.setParameter(1, ActionParameterType.DWORD, target.id);
      action.setParameter(2, ActionParameterType.FLOAT, target.position.x);
      action.setParameter(3, ActionParameterType.FLOAT, target.position.y);
      action.setParameter(4, ActionParameterType.FLOAT, target.position.z);
      startErrand(creature);
      queue(creature, action, undefined);
      return;
    }
    case OrderKind.Lock:
    case OrderKind.DisarmMine:
    case OrderKind.RecoverMine:
    case OrderKind.FlagMine:
    case OrderKind.ExamineMine:
    case OrderKind.CutDoor: {
      const target = targetOf(order, creature);
      const Kind = {
        [OrderKind.Lock]: ActionFactory.ActionLockObject,
        [OrderKind.DisarmMine]: ActionFactory.ActionDisarmMine,
        [OrderKind.RecoverMine]: ActionFactory.ActionRecoverMine,
        [OrderKind.FlagMine]: ActionFactory.ActionFlagMine,
        [OrderKind.ExamineMine]: ActionFactory.ActionExamineMine,
        [OrderKind.CutDoor]: ActionFactory.ActionDoorSaber,
      }[order.kind];
      startErrand(creature);
      queue(creature, new Kind(), target);
      return;
    }
    case OrderKind.CounterPower: {
      const target = targetOf(order, creature);
      if(!isCreature(target)) refuse('That can\'t be countered');
      ActionFactory.AddCounterSpellActions(creature as any, target as any, { clear: true });
      return;
    }
    case OrderKind.Stealth:
      if(!!order.value === !!creature.stealthMode) return;
      if(!creature.isStealthCapable()) refuse('Your character can\'t hide');
      creature.toggleStealthMode();
      return;
    case OrderKind.Form:
      if(order.value !== 0 && !creature.getHasSpell(order.value)) refuse('Your character doesn\'t know that form');
      creature.setCurrentForm(order.value);
      return;
    case OrderKind.Cancel: {
      const action = queued(order.value);
      if(action) creature.combatRound?.clearAction(action);
      return;
    }
    case OrderKind.Disengage:
      clearAllCombatActions(creature);
      return;
    default:
      refuse('That can\'t be done now');
  }
}
