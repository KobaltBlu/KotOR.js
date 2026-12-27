import { GameEngineType } from "@core/enums/engine";
import { encodeShared, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedBody } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedTopic } from "@engine/multiplayer/shared/SharedView";
import { StatusUpdate } from "@engine/rules/StatusSummary";
import { GameState } from "@engine/runtime/GameState";

/** On the host: how much each companion is swayed, in TSL. */
export function influenceTopic(): SharedTopic[] {
  if(GameState.GameKey !== GameEngineType.TSL) return [];
  const values = [...GameState.PartyManager.InfluenceMap].map(([npcId, value]) => ({ npcId, value: value | 0 }));
  return [{
    key: 'influence',
    kind: SharedEvent.Influence,
    mark: values.map(({ npcId, value }) => `${npcId}=${value}`).join(),
    encode: () => encodeShared(SharedEvent.Influence, { values }),
  }];
}

/** On a guest. Says nothing: not every change is news, and what comes of one is the host's to work out. */
export function showInfluence({ values }: SharedBody<SharedEvent.Influence>): void {
  for(const { npcId, value } of values) GameState.PartyManager.InfluenceMap.set(npcId, value);
}

/** On a guest: a line in the summary that opens once play goes on. */
export function showInfluenceChange({ npcId, isGain }: SharedBody<SharedEvent.InfluenceChange>): void {
  GameState.StatusSummaryManager.UpdateStatus(isGain ? StatusUpdate.INFLUENCE_GAINED : StatusUpdate.INFLUENCE_LOST, npcId);
}
