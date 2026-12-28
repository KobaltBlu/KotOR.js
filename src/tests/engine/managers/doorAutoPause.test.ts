/**
 * After the player opens a door, picks its lock or bashes it, the next
 * auto-pause waits a second.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

let mockCombat = false;
jest.mock('@engine/audio/AudioEngine', () => ({ AudioEngine: { SetSoundMode: jest.fn(), GetSoundMode: () => 0 } }));
jest.mock('@engine/combat/combatEngagement', () => ({ getClientCombatMode: () => mockCombat }));
jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { AutoPauseState } from '@engine/enums/engine/AutoPauseState';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { EngineState } from '@engine/enums/engine/EngineState';
import { AutoPauseManager as APM } from '@engine/managers/AutoPauseManager';
import { GameState } from '@engine/runtime/GameState';

const G = GameState as any;
const paused = () => G.State === EngineState.PAUSED;

beforeEach(() => {
  mockCombat = false;
  Object.assign(G, { State: EngineState.RUNNING, Mode: EngineMode.INGAME, GameKey: GameEngineType.KOTOR });
  APM.AutoPauseEnabled.EnemySighted = APM.AutoPauseEnabled.MineSighted = true;
  APM.enemySightedLatchUntil = 0;
  APM.AutoPaused = false;
  APM.ClearPendingPause();
});

describe('auto-pause after a door', () => {
  it.each([
    [GameEngineType.KOTOR, AutoPauseState.MineSighted],
    [GameEngineType.TSL, AutoPauseState.EnemySighted],
  ])('waits a second, then pauses (%s)', (game, reason) => {
    G.GameKey = game;
    APM.NoteDoorUsed();
    APM.UpdatePendingPause(4);
    APM.SignalAutoPauseEvent(AutoPauseState.MineSighted);
    expect([paused(), APM.isPausePending()]).toEqual([false, true]);
    APM.UpdatePendingPause(0.9);
    expect(paused()).toBe(false);
    APM.UpdatePendingPause(0.2);
    expect([paused(), APM.CurrentReason, APM.isPausePending()]).toEqual([true, reason, false]);
  });

  it('pauses at once when the door was more than five seconds ago', () => {
    APM.NoteDoorUsed();
    APM.UpdatePendingPause(5);
    APM.SignalAutoPauseEvent(AutoPauseState.EnemySighted);
    expect(paused()).toBe(true);
  });

  it('does not pause when a fight has begun meanwhile', () => {
    APM.NoteDoorUsed();
    APM.SignalAutoPauseEvent(AutoPauseState.EnemySighted);
    mockCombat = true;
    APM.UpdatePendingPause(1.1);
    expect([paused(), APM.isPausePending()]).toEqual([false, false]);
  });
});
