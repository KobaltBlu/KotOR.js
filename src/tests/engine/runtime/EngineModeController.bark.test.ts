/**
 * A menu holds a bark back; a conversation ends it.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/audio', () => ({ AudioEngine: {} }));
jest.mock('@engine/render/FollowerCamera', () => ({ FollowerCamera: {} }));
jest.mock('@engine/render/MotionBlurController', () => ({ MotionBlurController: {} }));

import { EngineMode } from '@engine/enums/engine/EngineMode';
import { EngineModeController } from '@engine/runtime/EngineModeController';
import { GameState } from '@engine/runtime/GameState';

describe('a bark across engine modes', () => {
  const calls: string[] = [];
  beforeEach(() => {
    calls.length = 0;
    const InGameBark = { pause: () => calls.push('pause'), resume: () => calls.push('resume'), close: () => calls.push('close') };
    Object.assign(GameState as any, { MenuManager: { InGameBark }, Mode: EngineMode.INGAME });
  });

  it.each([
    [EngineMode.GUI, 'pause'],
    [EngineMode.DIALOG, 'close'],
    [EngineMode.MOVIE, 'close'],
  ])('mode %s: %s', (mode, call) => {
    try { EngineModeController.SetEngineMode(mode); } catch { /* the rest of the engine is not here */ }
    expect(calls).toEqual([call]);
  });
});
