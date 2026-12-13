/**
 * @jest-environment node
 *
 * The minigame mouse axes come from the MiniGame struct's Mouse struct.
 * Reading them from Player left both axes 0, so the mouse never moved the
 * turret guns.
 */
import { describe, expect, it, jest } from '@jest/globals';
import { MiniGameType } from '@engine/enums/engine/MiniGameType';

const setGlobalBoolean = jest.fn();

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    GameKey: 'KOTOR',
    GlobalVariableManager: { SetGlobalBoolean: (...a: any[]) => setGlobalBoolean(...a) },
  },
}));
jest.mock('@engine/audio/AudioEngine', () => ({ AudioEngine: { GetAudioEngine: () => ({}) } }));
jest.mock('@engine/audio/AudioLoader', () => ({ AudioLoader: {} }));
jest.mock('@engine/audio/AmbientAudioEmitter', () => ({ AmbientAudioEmitter: class {} }));
jest.mock('@engine/module/minigame/MiniGameEnemy', () => ({ MiniGameEnemy: class {} }));
jest.mock('@engine/module/minigame/MiniGameTrack', () => ({ MiniGameTrack: class {} }));
jest.mock('@engine/module/minigame/MiniGameObjectArray', () => ({ MiniGameObjectArray: class {} }));
jest.mock('@core/resource/GFFObject', () => ({ GFFObject: { FromStruct: () => ({}) } }));
jest.mock('@core/resource/GFFStruct', () => ({ GFFStruct: class {} }));
jest.mock('@engine/render/MotionBlurController', () => ({ MotionBlurController: class {} }));
jest.mock('@engine/runtime/context', () => ({
  getDefaultRuntimeContext: (): any => ({ createMiniGamePlayer: (): any => undefined, getModule: (): any => undefined }),
}));

import { MiniGame } from '@engine/module/minigame/MiniGame';

/** A GFF struct stand-in; nested structs are returned by getFieldStruct. */
function struct(fields: Record<string, any>): any {
  return {
    hasField: (k: string) => k in fields,
    getFieldByLabel: (k: string) => ({
      getValue: () => fields[k],
      getFieldStruct: () => fields[k],
      getChildStructs: () => [fields[k]],
    }),
  };
}

function mouseOf(minigame: Record<string, any>){
  const mg = Object.create(MiniGame.prototype) as MiniGame;
  mg.axisX = 0;
  mg.axisY = 0;
  mg.parseMouse(struct(minigame));
  return [mg.axisX, mg.axisY];
}

describe('minigame mouse axes', () => {
  it('reads Mouse from the MiniGame struct (turret m12ab: AxisX 3, AxisY 1)', () => {
    expect(mouseOf({
      Type: MiniGameType.TURRET,
      Player: struct({ Track: 'm12ab_trk' }),
      Mouse: struct({ AxisX: 3, AxisY: 1, FlipAxisX: 0, FlipAxisY: 0 }),
    })).toEqual([3, 1]);
  });

  it('a Mouse struct inside Player is not used', () => {
    expect(mouseOf({
      Player: struct({ Mouse: struct({ AxisX: 3, AxisY: 1 }) }),
    })).toEqual([0, 0]);
  });

  it('flips negate the axis', () => {
    expect(mouseOf({
      Mouse: struct({ AxisX: 2, AxisY: 1, FlipAxisX: 1, FlipAxisY: 1 }),
    })).toEqual([-2, -1]);
  });

  it('an axis outside 0..3 is ignored', () => {
    expect(mouseOf({
      Mouse: struct({ AxisX: 4, AxisY: 7 }),
    })).toEqual([0, 0]);
  });
});
