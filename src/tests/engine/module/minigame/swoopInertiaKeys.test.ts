/**
 * @jest-environment node
 *
 * Swoop inertia keys. The race track's hook position keys are offsets from
 * the hook's rest position, as the animation player applies them. The
 * inertia step compares each key with the live hook, so a key that left out
 * the rest position landed tens of units away, and crossing it flung the
 * swoop sideways across the track.
 */
import { describe, expect, it, jest } from '@jest/globals';
import { Matrix4, Quaternion, Vector3 } from "@math";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";

const mockMiniGame: any = { type: 1, bumpPlaneNormal: undefined, lastFollowerHit: undefined };

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { GameKey: 'KOTOR', module: { area: { miniGame: null as any } } },
}));
jest.mock('@engine/runtime/context', () => ({
  getDefaultRuntimeContext: () => ({ getModule: () => ({ area: { miniGame: mockMiniGame } }) }),
}));
jest.mock('@engine/module/game-object/GameObject', () => ({
  GameObject: class {
    scripts: Record<string, any> = {};
    container: any;
    sphere: any;
    constructor(){}
  },
}));
jest.mock('@core/resource/GFFObject', () => ({ GFFObject: class {} }));
jest.mock('@engine/render/odyssey', () => ({
  OdysseyObject3D: class {},
}));
jest.mock('@engine/render/gpu/GpuOdysseyModel', () => ({ GpuOdysseyModel: class {} }));
jest.mock('@engine/render/gpu/GameModels', () => ({ GameModels: { create: jest.fn(), empty: jest.fn() } }));
jest.mock('@core/utility/Utility', () => ({ Utility: {} }));
jest.mock('@engine/odyssey', () => ({
  OdysseyModel: class {},
  OdysseyModelAnimationManager: class {},
}));
jest.mock('@engine/loaders', () => ({ MDLLoader: {} }));
jest.mock('@engine/module/minigame/MiniGameGunBank', () => ({ MiniGameGunBank: class {} }));
jest.mock('@engine/module/minigame/MiniGameTrack', () => ({ MiniGameTrack: class { static normalizeName(n: any){ return n; } } }));
jest.mock('@engine/module/minigame/MiniGameObjectArray', () => ({
  MiniGameObjectArray: { register: jest.fn(), unregister: jest.fn() },
}));
jest.mock('@engine/module/minigame/MGTrackFollowerSounds', () => ({ MGTrackFollowerSounds: class {} }));
jest.mock('@engine/module/minigame/MGTrackFollowerAudio', () => ({ MGTrackFollowerAudio: class {} }));
jest.mock('@engine/module/minigame/MGHitCheck', () => ({ hitCheckPart: jest.fn(() => true) }));
jest.mock('@engine/render/FollowerCamera', () => ({ FollowerCamera: {} }));
jest.mock('@engine/nwscript/NWScriptInstance', () => ({ NWScriptInstance: class {} }));
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
jest.mock('@engine/module/minigame/MiniGame', () => ({ MiniGame: {} }));
jest.mock('@engine/audio/AudioEngine', () => ({ AudioEngine: { GetAudioEngine: (): any => null } }));
jest.mock('@engine/audio/AudioEmitter', () => ({ AudioEmitter: class {} }));
jest.mock('@engine/module/serialization/MiniGameEnemySerializer', () => ({ miniGameEnemySerializer: {} }));

import { MiniGamePlayer } from '@engine/module/minigame/MiniGamePlayer';

const REST = { x: 40.167, y: 19.24, z: 72.185 };

function makePlayer(): MiniGamePlayer {
  const p = Object.create(MiniGamePlayer.prototype) as MiniGamePlayer;
  Object.assign(p as any, {
    inertiaKeysTrigger: [],
    inertiaKeysReport: [],
    inertiaHookQuat: new Quaternion(),
    inertiaSegQuat: new Quaternion(),
    inertiaScratch: new Vector3(),
    inertiaInverse: new Quaternion(),
    inertiaPlane: new Vector3(),
    inertiaVelocity: new Vector3(),
    inertiaLocalMat: new Matrix4(),
    inertiaWorldMat: new Matrix4(),
  });
  return p;
}

/** A track whose hook rests at REST and whose animation moves it 200 forward by t = 4. */
function attachTrack(p: MiniGamePlayer, elapsed: number){
  const posKeys = [
    { time: 0, x: 0, y: 0, z: 0 },
    { time: 4, x: 0, y: 200, z: 0 },
  ];
  const parent = { matrixWorld: new Matrix4().makeTranslation(0, 0, 100), updateWorldMatrix(){} };
  const hook = {
    parent,
    odysseyModelNode: { controllers: new Map([[OdysseyModelControllerType.Position, { data: [{ time: 0, ...REST }] }]]) },
  };
  (p as any).track = {
    matrixWorld: new Matrix4(),
    getObjectByName: (name: string) => name === 'modelhook' ? hook : undefined,
    animationManager: {
      currentAnimation: { nodes: [{ name: 'modelhook', controllers: new Map([[OdysseyModelControllerType.Position, { data: posKeys }]]) }] },
      currentAnimationState: { elapsed },
    },
  };
}

describe('swoop inertia step', () => {
  it('leaves the orientation it is given alone, also when that is the live hook', () => {
    const p = makePlayer();
    mockMiniGame.bumpPlaneNormal = (_q: Quaternion, out: Vector3) => out.set(0, 0, 1);
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    (p as any).inertiaHookQuat.copy(turn);
    const from = new Vector3();
    // A first segment turned by some other key must not disturb the live hook.
    p.doInertia(from, new Vector3(0, 1, 0), new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 1), 1);
    expect((p as any).inertiaHookQuat.toArray()).toEqual(turn.toArray());
    // Slowing from 1 to 0 along world y is a push along x for a hook turned 90 degrees.
    const out = p.doInertia(from, from, (p as any).inertiaHookQuat, 1);
    expect(out.x).toBeCloseTo(1, 5);
    expect(out.y).toBeCloseTo(0, 5);
  });
});

describe('swoop inertia keys', () => {
  it('places a crossed hook key at its rest position plus the key, as the hook is drawn', () => {
    const p = makePlayer();
    attachTrack(p, 4.1);
    (p as any).inertiaAnimT0 = 3.9;
    p.emitInertiaKeysFromTrackAnim();
    expect(p.inertiaKeysTrigger).toHaveLength(1);
    const key = p.inertiaKeysTrigger[0];
    expect(key.time).toBe(4);
    expect(key.position.x).toBeCloseTo(REST.x, 4);
    expect(key.position.y).toBeCloseTo(REST.y + 200, 4);
    expect(key.position.z).toBeCloseTo(REST.z + 100, 4);
  });

  it('keeps a key without a rest position as given', () => {
    const p = makePlayer();
    const out = new Vector3();
    p.sampleHookWorldAt([{ time: 0, x: 1, y: 2, z: 3 } as any], undefined, 0, new Matrix4(), out, new Quaternion());
    expect(out.toArray()).toEqual([1, 2, 3]);
  });
});
