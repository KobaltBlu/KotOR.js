/**
 * The game stands still while its window is not the active one.
 * @jest-environment node
 */
import { beforeEach, afterEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { AudioEngine } from '@engine/audio/AudioEngine';
import { EngineState } from '@engine/enums/engine/EngineState';
import { setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';
import { GameState } from '@engine/runtime/GameState';
import { focusPauseFromUrl, isHeldForFocus, onWindowFocusChange } from '@engine/runtime/focusPause';

let ini: Record<string, unknown>;
let sounds: jest.SpiedFunction<typeof AudioEngine.HoldAllSounds>;
const { module: loaded, iniConfig, VideoManager, State } = GameState as any;

beforeEach(() => {
  ini = {};
  sounds = jest.spyOn(AudioEngine, 'HoldAllSounds').mockImplementation(() => {});
  Object.assign(GameState as any, {
    module: {}, State: EngineState.RUNNING, VideoManager: { isMoviePlaying: () => false },
    iniConfig: { getProperty: (name: string) => ini[name] },
  });
});
afterEach(() => {
  onWindowFocusChange(true);
  jest.restoreAllMocks();
  Object.assign(GameState as any, { module: loaded, iniConfig, VideoManager, State });
});

describe('losing and regaining focus', () => {
  it('pauses play and its sounds, then carries on', () => {
    onWindowFocusChange(false);
    expect(GameState.State).toBe(EngineState.PAUSED);
    expect(isHeldForFocus()).toBe(true);
    onWindowFocusChange(true);
    expect(GameState.State).toBe(EngineState.RUNNING);
    expect(isHeldForFocus()).toBe(false);
    expect(sounds.mock.calls).toEqual([[true], [false]]);
  });

  it('leaves a game the player had paused paused', () => {
    GameState.State = EngineState.PAUSED;
    onWindowFocusChange(false);
    onWindowFocusChange(true);
    expect(GameState.State).toBe(EngineState.PAUSED);
  });

  it('does nothing in the main menu or during a movie', () => {
    (GameState as any).module = undefined;
    onWindowFocusChange(false);
    expect(GameState.State).toBe(EngineState.RUNNING);
    Object.assign(GameState as any, { module: {}, VideoManager: { isMoviePlaying: () => true } });
    onWindowFocusChange(false);
    expect(GameState.State).toBe(EngineState.RUNNING);
  });

  it.each(['host', 'guest'] as const)('keeps a shared game going for the others: %s', (role) => {
    setMultiplayerRole(role);
    onWindowFocusChange(false);
    setMultiplayerRole('single');
    expect(GameState.State).toBe(EngineState.RUNNING);
    expect(sounds).not.toHaveBeenCalled();
  });

  it('can be turned off in the ini', () => {
    ini['Game Options.Pause When Unfocused'] = 0;
    onWindowFocusChange(false);
    expect(GameState.State).toBe(EngineState.RUNNING);
    expect(sounds).not.toHaveBeenCalled();
  });
});

it('reads focus-pause from the page URL', () => {
  expect(focusPauseFromUrl('?key=kotor')).toBeUndefined();
  expect(focusPauseFromUrl('?key=kotor&focus-pause=0')).toBe(false);
  expect(focusPauseFromUrl('?focus-pause')).toBe(true);
});
