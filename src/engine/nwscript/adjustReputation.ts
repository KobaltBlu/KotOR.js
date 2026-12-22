import type { GameObject } from "@engine/module/game-object/GameObject";
import { isCreature } from "@engine/module/guards/isCreature";

type ReputationAdjuster = {
  AdjustFactionReputation(oSource: GameObject, oTarget: GameObject, value: number): unknown;
};

/**
 * AdjustReputation(oTarget, oSourceFactionMember, nAdjustment): changes how
 * oSourceFactionMember's faction feels about oTarget.
 *
 * A plot creature never changes its faction's feelings, and only a creature
 * target has a reputation to adjust.
 */
export function adjustReputationForScript(
  factions: ReputationAdjuster,
  oTarget: GameObject | undefined,
  oSourceFactionMember: GameObject | undefined,
  nAdjustment: number,
): void {
  if(isCreature(oSourceFactionMember) && oSourceFactionMember.plot) return;
  if(!isCreature(oTarget) || !oSourceFactionMember) return;
  factions.AdjustFactionReputation(oSourceFactionMember, oTarget, nAdjustment);
}
