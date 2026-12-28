import { encodeShared, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedBody } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedTopic } from "@engine/multiplayer/shared/SharedView";
import { clipText } from "@engine/multiplayer/wire/messages";
import { GameState } from "@engine/runtime/GameState";

/** On the host: the words scripts have set. */
export function tokensTopic(): SharedTopic[] {
  const { module } = GameState;
  if(!module?.customTokens) return [];
  const tokens = [...module.customTokens].map(([id, words]) => ({ id: id | 0, words: clipText(String(words ?? ''), 4096) }));
  return [{
    key: 'tokens',
    kind: SharedEvent.Tokens,
    mark: JSON.stringify(tokens.map(({ id, words }) => [id, words])),
    encode: () => encodeShared(SharedEvent.Tokens, { tokens }),
  }];
}

export function showTokens({ tokens }: SharedBody<SharedEvent.Tokens>): void {
  for(const { id, words } of tokens) GameState.module?.setCustomToken(id, words);
}

/** On the host: whether the party's gear stays as it is, as in an enviro-suit. */
export function restrictedTopic(): SharedTopic[] {
  const { area } = GameState.module ?? {};
  if(!area) return [];
  const isOn = !!area.restrictMode;
  return [{ key: 'restricted', kind: SharedEvent.Restricted, mark: String(isOn), encode: () => encodeShared(SharedEvent.Restricted, { isOn }) }];
}

export function showRestricted({ isOn }: SharedBody<SharedEvent.Restricted>): void {
  GameState.module?.area?.setRestrictMode(isOn ? 1 : 0);
}
