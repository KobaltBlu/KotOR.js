import type { GameObject } from "@engine/module/game-object/GameObject";

/** The parts of a trap trigger that decide whether its mine model is drawn. */
export interface TrapModelSource {
  trapDetected?: boolean;
  trapCreator?: unknown;
  trapModel?: unknown;
  trapFlagged?: boolean;
  factionId?: number;
  getReputation?(target: GameObject): number;
}

const FRIENDLY_REPUTATION = 90;

/**
 * Both games show a mine's model only to a side that knows about it: once
 * the trap has been detected or flagged, when the party set it themselves, or
 * when it belongs to the leader's side or a friendly one. Any other mine stays
 * invisible until someone spots it.
 */
export function isTrapModelShown(trigger: TrapModelSource, party: readonly GameObject[] = []): boolean {
  if(!trigger?.trapModel) return false;
  if(trigger.trapDetected || trigger.trapFlagged) return true;
  if(trigger.trapCreator != null && party.includes(trigger.trapCreator as GameObject)) return true;
  const leader = party[0];
  if(!leader) return false;
  return (trigger.factionId !== undefined && trigger.factionId === leader.factionId) ||
    (trigger.getReputation?.(leader) ?? 0) >= FRIENDLY_REPUTATION;
}
