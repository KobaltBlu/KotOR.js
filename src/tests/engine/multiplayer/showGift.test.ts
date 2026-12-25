import { beforeEach, expect, it, jest } from '@jest/globals';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { showGift } from '@engine/multiplayer/multiplayerRole';
import { GameState } from '@engine/runtime/GameState';

const barkFromString = jest.fn();
const EnableUINotificationIconType = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  (GameState as any).MenuManager = { InGameBark: { barkFromString } };
  (GameState as any).UINotificationManager = { EnableUINotificationIconType };
});

it('says during play who gave the player something', () => {
  (GameState as any).Mode = EngineMode.INGAME;
  showGift('Anna', 'Medpac');
  expect(barkFromString).toHaveBeenCalledWith('Anna gave you: Medpac');
  expect(EnableUINotificationIconType).toHaveBeenCalledTimes(1);
});

it('puts nothing behind an open menu, where it would take the clicks', () => {
  (GameState as any).Mode = EngineMode.GUI;
  showGift('Anna', 'Medpac');
  expect(barkFromString).not.toHaveBeenCalled();
  expect(EnableUINotificationIconType).toHaveBeenCalledTimes(1);
});
