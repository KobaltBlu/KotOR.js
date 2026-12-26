import { expect, it } from '@jest/globals';
import { isStandInLeading } from '@engine/multiplayer/hero/standIn';
import { GameState } from '@engine/runtime/GameState';

it('a companion leads in the player\'s place only after a script made them the player', () => {
  (GameState as any).PartyManager = { SwitchedPlayerNPC: -1 };
  expect(isStandInLeading()).toBe(false);
  GameState.PartyManager.SwitchedPlayerNPC = 0;
  expect(isStandInLeading()).toBe(true);
});
