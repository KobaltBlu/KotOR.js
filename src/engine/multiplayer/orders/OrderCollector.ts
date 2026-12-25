import { ActionType } from "@core/enums/actions/ActionType";
import { CombatActionType } from "@core/enums/combat/CombatActionType";
import type { Action } from "@engine/actions/Action";
import type { CombatRoundAction } from "@engine/combat/CombatRoundAction";
import type { Creature } from "@engine/module/creature/Creature";
import { makeOrder, OrderKind } from "@engine/multiplayer/orders/Order";
import type { Order } from "@engine/multiplayer/orders/Order";

/** Actions whose first parameter is what they act on. */
const TARGET_ACTIONS = new Map<ActionType, OrderKind>([
  [ActionType.ActionOpenDoor, OrderKind.OpenDoor],
  [ActionType.ActionCloseDoor, OrderKind.CloseDoor],
  [ActionType.ActionUseObject, OrderKind.UseObject],
  [ActionType.ActionDialogObject, OrderKind.Talk],
  [ActionType.ActionLockObject, OrderKind.Lock],
  [ActionType.ActionDisarmMine, OrderKind.DisarmMine],
  [ActionType.ActionRecoverMine, OrderKind.RecoverMine],
  [ActionType.ActionFlagMine, OrderKind.FlagMine],
  [ActionType.ActionExamineMine, OrderKind.ExamineMine],
  [ActionType.ActionDoorSaber, OrderKind.CutDoor],
  [ActionType.ActionCounterSpell, OrderKind.CounterPower],
]);

const INVALID_OBJECT = 0x7f000000;

function objectId(action: Action, index: number): number {
  const value = Number(action.parameters[index]?.value ?? 0);
  return value > 0 && value !== INVALID_OBJECT ? value : 0;
}

function fromAction(action: Action): Order | undefined {
  const target = objectId(action, 0);
  const kind = TARGET_ACTIONS.get(action.type);
  if(kind !== undefined) return target ? makeOrder(kind, { target }) : undefined;
  switch(action.type){
    case ActionType.ActionUnlockObject: return makeOrder(OrderKind.Unlock, { target, item: objectId(action, 1) });
    case ActionType.ActionHeal: return makeOrder(OrderKind.Heal, { target, item: objectId(action, 1) });
    case ActionType.ActionSetMine: return makeOrder(OrderKind.SetMine, { item: target, target: objectId(action, 1) });
    case ActionType.ActionSwitchWeapons: return makeOrder(OrderKind.SwitchWeapons);
    default: return undefined;
  }
}

function fromCombatAction(action: CombatRoundAction): Order | undefined {
  const target = action.target?.id ?? 0;
  switch(action.actionType){
    case CombatActionType.ATTACK: return makeOrder(OrderKind.Attack, { target });
    case CombatActionType.ATTACK_USE_FEAT: return makeOrder(OrderKind.Attack, { target, value: action.featId });
    case CombatActionType.CAST_SPELL: return makeOrder(OrderKind.CastPower, { target, value: action.spellId });
    case CombatActionType.ITEM_CAST_SPELL:
      return makeOrder(OrderKind.CastFromItem, {
        target, item: action.item?.id ?? 0, value: action.spellId, extra: action.activePropertyIndex,
      });
    default: return undefined;
  }
}

/**
 * On a guest: the menus and the mouse queue actions on the guest's own
 * character as they always do. This takes them out again as orders for the host.
 */
export class OrderCollector {
  /** Queue entries the host told us about, with its number for each. */
  #shown = new Map<CombatRoundAction, number>();

  /** Shows the host's queue in place of ours. */
  show(creature: Creature, entries: readonly { serial: number; action: CombatRoundAction }[]): void {
    const round = creature.combatRound;
    if(!round) return;
    const fresh = round.scheduledActionList.filter((a) => !this.#shown.has(a));
    this.#shown = new Map(entries.map(({ serial, action }) => [action, serial]));
    round.scheduledActionList = [...this.#shown.keys(), ...fresh];
  }

  collect(creature: Creature): Order[] {
    const orders: Order[] = [];
    const round = creature.combatRound;
    if(round?.disengaged){
      round.disengaged = false;
      this.#shown.clear();
      orders.push(makeOrder(OrderKind.Disengage));
    }
    if(round){
      const queued = new Set(round.scheduledActionList);
      for(const [action, serial] of this.#shown){
        if(queued.has(action)) continue;
        this.#shown.delete(action);
        orders.push(makeOrder(OrderKind.Cancel, { value: serial }));
      }
      for(const action of queued){
        if(this.#shown.has(action)) continue;
        const order = fromCombatAction(action);
        if(order) orders.push(order);
      }
      round.scheduledActionList = round.scheduledActionList.filter((a) => this.#shown.has(a));
    }
    // Menu actions are put at the front one by one, so the queue is already in order.
    for(const action of creature.actionQueue){
      const order = fromAction(action);
      if(order) orders.push(order);
    }
    if(creature.actionQueue.length) creature.actionQueue.clear();
    return orders;
  }
}
