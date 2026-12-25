import type { CombatRoundAction } from "@engine/combat/CombatRoundAction";

/** The order numbers of queued actions, kept for as long as each action lives. */
export class QueueSerials {
  #serials = new WeakMap<CombatRoundAction, number>();
  #next = 1;

  of(action: CombatRoundAction): number {
    let serial = this.#serials.get(action);
    if(!serial) this.#serials.set(action, serial = this.#next++);
    return serial;
  }
}
