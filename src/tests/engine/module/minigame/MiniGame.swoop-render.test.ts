/**
 * @jest-environment node
 *
 * Swoop obstacle / enemy scene attach — single SetPosition, track bind, no orphans.
 * Run: npx jest --config jest.audio-priority.config.js src/module/MiniGame.swoop-render.test.ts --coverage=false
 */
import { describe, expect, it, jest, beforeEach } from '@jest/globals';
import { Group, Node, Scene } from '@gpu';
import { Vector3 } from "@math";

const creaturesGroup = new Group();
const scene = new Scene();

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    scene,
    group: { creatures: creaturesGroup },
    Module: { Area: { MiniGamePlayer: class {} } },
  },
}));

jest.mock('@engine/module/game-object/GameObject', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Gpu = require('@gpu');
  return {
    GameObject: class {
      container = new Gpu.Group();
      position = this.container.position;
      context = {};
      scripts: Record<string, unknown> = {};
      objectType = 0;
      model: unknown;
      initialized = false;
      scriptResRefs: Record<string, string> = {};
      hydrateScriptResRefsFromStruct(node: any, keys: string[]){
        for(const key of keys){
          if(node?.hasField?.(key)){ this.scriptResRefs[key] = node.getFieldByLabel(key).getValue(); }
        }
      }
    },
  };
});

jest.mock('@engine/loaders', () => ({
  MDLLoader: {
    loader: {
      load: jest.fn(async () => ({})),
    },
  },
}));

jest.mock('@engine/render/gpu/GpuOdysseyModel', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Gpu = require('@gpu');
  class FakeModel extends Gpu.Node {
    odysseyAnimationMap = new Map();
    playAnimation = jest.fn();
    addEventListener = jest.fn();
    removeEventListener = jest.fn();
    dispose = jest.fn();
  }
  return { GpuOdysseyModel: FakeModel };
});
jest.mock('@engine/render/gpu/GameModels', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { GpuOdysseyModel } = require('@engine/render/gpu/GpuOdysseyModel');
  return { GameModels: { create: jest.fn(async () => new GpuOdysseyModel()), empty: jest.fn(() => new GpuOdysseyModel()) } };
});
jest.mock('@engine/render/odyssey', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Gpu = require('@gpu');
  return { OdysseyObject3D: class extends Gpu.Node {} };
});

jest.mock('@engine/odyssey', () => ({
  OdysseyModel: class {},
  OdysseyModelAnimationManager: class {},
}));

jest.mock('@engine/module/minigame/MiniGameObjectArray', () => ({
  MiniGameObjectArray: {
    register: jest.fn(),
    unregister: jest.fn(),
    clear: jest.fn(),
  },
}));

jest.mock('@engine/audio/AudioEngine', () => ({
  AudioEngine: { GetAudioEngine: () => ({}) },
}));
jest.mock('@engine/audio/AudioLoader', () => ({
  AudioLoader: { LoadMusic: async () => ({ buffer: new ArrayBuffer(0) }) },
}));
jest.mock('@engine/audio/AmbientAudioEmitter', () => ({
  AmbientAudioEmitter: class {},
}));
jest.mock('@core/resource/GFFObject', () => ({ GFFObject: class {} }));
jest.mock('@core/resource/GFFStruct', () => ({ GFFStruct: class {} }));

import { GameState } from '@engine/runtime/GameState';
import { MiniGameObstacle } from '@engine/module/minigame/MiniGameObstacle';
import { MiniGame } from '@engine/module/minigame/MiniGame';
import { MiniGameTrack } from '@engine/module/minigame/MiniGameTrack';
import { MDLLoader } from '@engine/loaders';

describe('swoop obstacle / enemy rendering attach', () => {
  beforeEach(() => {
    while(creaturesGroup.children.length){
      creaturesGroup.remove(creaturesGroup.children[0]);
    }
    while(scene.children.length){
      scene.remove(scene.children[0]);
    }
  });

  it('obstacle loadModel sets container to LYT pos once (model local origin)', async () => {
    const layoutPos = new Vector3(40, 80, 5);
    const obstacle = new MiniGameObstacle(undefined as any, {
      name: 'mg_testpad',
      position: layoutPos.clone(),
    });

    await obstacle.loadModel();

    expect(obstacle.models.length).toBe(1);
    const model = obstacle.models[0];
    expect(model.position.x).toBe(0);
    expect(model.position.y).toBe(0);
    expect(model.position.z).toBe(0);
    expect(obstacle.position.x).toBe(40);
    expect(obstacle.position.y).toBe(80);
    expect(obstacle.position.z).toBe(5);
    // World = container only (not 2×).
    obstacle.container.updateMatrixWorld(true);
    const world = new Vector3();
    model.getWorldPosition(world);
    expect(world.x).toBeCloseTo(40);
    expect(world.y).toBeCloseTo(80);
    expect(world.z).toBeCloseTo(5);
    expect(obstacle.container.parent).toBe(GameState.group.creatures);

    // Lit path matches placeables / MG player & enemies.
    const { GameModels } = await import('@engine/render/gpu/GameModels');
    expect(GameModels.create).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ castShadow: true, receiveShadow: true })
    );
  });

  it('obstacle constructor assigns template like player/enemy', () => {
    const template = { RootNode: { hasField: () => false } } as any;
    const obstacle = new MiniGameObstacle(template, {
      name: 'm03mg_mgo01',
      position: new Vector3(1, 2, 3),
    });
    expect(obstacle.template).toBe(template);
  });

  it('obstacle reads its ARE Scripts struct (OnHitFollower trigger boxes)', () => {
    const fields = (values: Record<string, string>) => ({
      hasField: (k: string) => k in values,
      getFieldByLabel: (k: string) => ({ getValue: () => values[k] }),
    });
    const scripts = fields({
      OnAnimEvent: '', OnCreate: '', OnHeartbeat: '', OnHitFollower: 'spec_obst_hit', OnHitBullet: '',
    });
    const template = {
      RootNode: { hasField: (k: string) => k === 'Name' || k === 'Scripts', getFieldByLabel: (k: string) => ({ getValue: () => k === 'Name' ? '371NAR_MGE01' : undefined }) },
      getFieldByLabel: (k: string) => (k === 'Scripts' ? { getFieldStruct: () => scripts } : undefined),
    } as any;
    const obstacle = new MiniGameObstacle(template, { name: '371nar_mge01', position: new Vector3() });
    expect(obstacle.scriptResRefs.OnHitFollower).toBe('spec_obst_hit');
  });

  it('bindFollowerTrack puts a track the layout does not list at the origin', async () => {
    const mg = Object.create(MiniGame.prototype) as MiniGame;
    mg.tracks = [];
    const follower = { trackName: 'Unlisted_Track', setTrack: jest.fn() };
    expect(await mg.bindFollowerTrack(follower, 0)).toBe(true);
    expect(follower.setTrack).toHaveBeenCalledWith(creaturesGroup.children[0], true, 0);
    expect(creaturesGroup.children[0].position.toArray()).toEqual([0, 0, 0]);
  });

  it('bindFollowerTrack returns false and leaves creatures empty when the track model is missing', async () => {
    (MDLLoader.loader.load as any).mockRejectedValueOnce(new Error('no such model'));
    const mg = Object.create(MiniGame.prototype) as MiniGame;
    mg.tracks = [];

    const follower = {
      trackName: 'missing_track',
      setTrack: jest.fn(),
    };

    const ok = await mg.bindFollowerTrack(follower, 0);
    expect(ok).toBe(false);
    expect(follower.setTrack).not.toHaveBeenCalled();
    expect(creaturesGroup.children.length).toBe(0);
  });

  it('bindFollowerTrack parents track under group.creatures and calls setTrack', async () => {
    const mg = Object.create(MiniGame.prototype) as MiniGame;
    const proto = {
      track: 'race_track_a',
      createFollowerModel: jest.fn(async () => {
        const track = new Node();
        track.name = 'race_track_a';
        const hook = new Node();
        hook.name = 'modelhook';
        track.add(hook);
        return track as any;
      }),
    };
    mg.tracks = [proto as any];

    const follower = {
      trackName: 'Race_Track_A',
      setTrack: jest.fn(),
    };

    const ok = await mg.bindFollowerTrack(follower, 0);
    expect(ok).toBe(true);
    expect(proto.createFollowerModel).toHaveBeenCalled();
    expect(creaturesGroup.children.length).toBe(1);
    expect(follower.setTrack).toHaveBeenCalledWith(
      creaturesGroup.children[0],
      true,
      0
    );
  });

  it('loadMGEnemies keeps an enemy whose track is missing and drops one with no track name or models', async () => {
    (MDLLoader.loader.load as any).mockRejectedValueOnce(new Error('no such model'));
    const mg = Object.create(MiniGame.prototype) as MiniGame;
    mg.tracks = [
      {
        track: 'good_track',
        createFollowerModel: jest.fn(async () => {
          const track = new Node();
          const hook = new Node();
          hook.name = 'modelhook';
          track.add(hook);
          return track as any;
        }),
      } as any,
    ];

    const disposed: string[] = [];
    const unnamed = {
      trackName: '', modelProps: [{}],
      load: jest.fn(async () => {}),
      disposeFollower: () => { disposed.push('unnamed'); },
    };
    const empty = {
      trackName: 'good_track', modelProps: [] as any[],
      load: jest.fn(async () => {}),
      disposeFollower: () => { disposed.push('empty'); },
    };
    const lost = {
      trackName: 'no_such_track', modelProps: [{}],
      load: jest.fn(async () => {}),
      loadModel: jest.fn(async () => {}),
      loadGunBanks: jest.fn(async () => {}),
      disposeFollower: () => { disposed.push('lost'); },
      computeBoundingBox: jest.fn(),
      getCurrentRoom: jest.fn(),
      setTrack: jest.fn(),
    };
    // Track is on the ARE template — empty until load/initProperties.
    const good = {
      trackName: '', modelProps: [{}],
      load: jest.fn(async function (this: { trackName: string }) {
        this.trackName = 'GOOD_TRACK';
      }),
      loadModel: jest.fn(async () => {}),
      loadGunBanks: jest.fn(async () => {}),
      disposeFollower: () => { disposed.push('good'); },
      computeBoundingBox: jest.fn(),
      getCurrentRoom: jest.fn(),
      setTrack: jest.fn(),
    };
    mg.enemies = [empty, lost, unnamed, good] as any;

    await mg.loadMGEnemies();

    expect(disposed).toEqual(['unnamed', 'empty']);
    expect(mg.enemies).toEqual([lost, good]);
    expect(lost.setTrack).not.toHaveBeenCalled();
    expect(good.load).toHaveBeenCalled();
    expect(MiniGameTrack.normalizeName(good.trackName)).toBe('good_track');
  });
});
