import { PerceptionMask } from "@engine/enums/engine/PerceptionMask";
import type { Creature } from "@engine/module/creature/Creature";

export const SANCTUARY_BITS = PerceptionMask.SANCTUARY_HIDDEN | PerceptionMask.SANCTUARY_NOTICED;

/** Whether the viewer has saved against the target's Sanctuary, and how that went. */
export function getSanctuaryState(viewer: Creature, target: Creature): 'hidden' | 'noticed' | undefined {
  const data = viewer.perceptionList?.find((entry) => entry.object === target)?.data ?? 0;
  if(data & PerceptionMask.SANCTUARY_HIDDEN) return 'hidden';
  return data & PerceptionMask.SANCTUARY_NOTICED ? 'noticed' : undefined;
}

/**
 * The viewer's Will save against the target's Sanctuary. A viewer that fails
 * loses sight of the target and stops fighting it. Returns whether it sees it.
 */
export function rollSanctuarySave(viewer: Creature, target: Creature, willDC: number): boolean {
  const noticed = !!viewer.willSave(willDC, 0, target);
  const state = noticed ? PerceptionMask.SANCTUARY_NOTICED : PerceptionMask.SANCTUARY_HIDDEN;
  const entry = viewer.perceptionList?.find((o) => o.object === target);
  if(entry){
    entry.data = (entry.data & ~SANCTUARY_BITS) | state;
  }else{
    viewer.perceptionList?.push({ object: target, objectId: target.id, data: state });
  }
  if(!noticed) target.pacifyCreature(viewer);
  return noticed;
}
