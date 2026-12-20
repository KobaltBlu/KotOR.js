/** The parts of a trap trigger that decide whether its mine model is drawn. */
export interface TrapModelSource {
  trapDetected?: boolean;
  trapCreator?: unknown;
  trapModel?: unknown;
}

/**
 * Both games show a mine's model only to a side that knows about it: once
 * the trap has been detected, or when the party set it themselves. A hidden
 * mine stays invisible until someone spots it.
 */
export function isTrapModelShown(trigger: TrapModelSource, party: readonly unknown[] = []): boolean {
  if(!trigger?.trapModel) return false;
  if(trigger.trapDetected) return true;
  return trigger.trapCreator != null && party.includes(trigger.trapCreator);
}
