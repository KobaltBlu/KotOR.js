import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';
import { GFFObject } from '@core/resource/GFFObject';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { FIRST_HERO_NUMBER } from '@engine/multiplayer/hero/storyParty';
import { setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';
import { emptyObjectState, MinePose, ReplicaFlag, ReplicaKind } from '@engine/multiplayer/world/ObjectState';
import type { ObjectState } from '@engine/multiplayer/world/ObjectState';
import { WorldApplier } from '@engine/multiplayer/world/WorldApplier';
import { WorldView } from '@engine/multiplayer/world/WorldView';
import { OdysseyModelAnimation } from '@engine/odyssey/OdysseyModelAnimation';
import { GameState } from '@engine/runtime/GameState';

const PLAYER = 1;
const HERO = 2;

/** Vitality and Force are kept as what is missing from the maximum, as in the game. */
class FakeCreature {
  position = { x: 0, y: 0, z: 0, set(x: number, y: number, z: number){ Object.assign(this, { x, y, z }); }, clone: () => ({ distanceToSquared: () => 0, copy: () => {} }) };
  rotation = { z: 0 };
  combatData: { lastAttackTarget?: unknown; lastAttemptedAttackTarget?: unknown } = {};
  animationState: { animation?: unknown; speed?: number } = {};
  animSpeed: number | undefined;
  syncAnimationFlagSideEffects(){}
  equipment: { RIGHTHAND?: { poweredDesired: boolean; hasModel: boolean } } = {};
  maxHp = 12;
  min1HP = false;
  heldByHost = false;
  playerControl = { axisForward: 1 };
  maxFp = 0;
  #hurt = 0;
  #spent = 0;
  constructor(public id: number, public npcId: number){}
  getHP(){ return this.maxHp - this.#hurt; }
  setHP(hp: number){ this.#hurt = this.maxHp - hp; }
  getFP(){ return this.maxFp - this.#spent; }
  setFP(fp: number){ this.#spent = this.maxFp - fp; }
  setFacing(){}
  setStealthMode(){}
  weaponPowered(isOn: boolean){
    if(this.equipment.RIGHTHAND?.hasModel) this.equipment.RIGHTHAND.poweredDesired = isOn;
  }
  getCurrentRoom(){}
  updateModelVisibility(){}
}

let player: FakeCreature;
let hero: FakeCreature;
let host: WorldView;
let guest: WorldApplier;
let now: number;

const tell = (states: Record<number, Partial<ObjectState>>) => {
  const all = new Map(Object.entries(states).map(([id, state]) => [Number(id), { ...emptyObjectState(ReplicaKind.Creature), ...state }]));
  for(const batch of host.update({ states: all, template: () => new Uint8Array() }, now, { x: 0, y: 0 })) guest.receive(now, batch);
};

afterEach(() => setMultiplayerRole('single'));

beforeEach(() => {
  now = 100;
  setMultiplayerRole('guest');
  jest.spyOn(OdysseyModelAnimation, 'GetAnimation2DA').mockReturnValue(undefined);
  player = new FakeCreature(PLAYER, -1);
  hero = new FakeCreature(HERO, FIRST_HERO_NUMBER);
  const objects = new Map([[PLAYER, player], [HERO, hero]]);
  const state = GameState as any;
  state.PartyManager = { Player: player, party: [hero, player] };
  state.GameObjectManager = { GetClientObjectById: (id: number) => objects.get(id) };
  state.Mode = EngineMode.INGAME;
  state.CutsceneManager = {};
  host = new WorldView([[PLAYER, ReplicaKind.Creature], [HERO, ReplicaKind.Creature]]);
  guest = new WorldApplier(() => now);
  guest.ownCreatureId = HERO;
});

describe('WorldApplier', () => {
  it('keeps vitality and Force right when the new level arrives after them', () => {
    tell({ [PLAYER]: {}, [HERO]: { hp: 20, fp: 50 } });
    Object.assign(hero, { maxHp: 20, maxFp: 50 });
    expect(hero.getFP()).toBe(100);
    guest.drive(hero as any, 0);
    expect([hero.getHP(), hero.getFP()]).toEqual([20, 50]);
  });

  it('lets nobody die whom the host still protects, and lets them once the host does', () => {
    player.min1HP = true;
    tell({ [PLAYER]: { hp: 1, flags: ReplicaFlag.Protected }, [HERO]: {} });
    guest.drive(player as any, 0);
    expect(player.min1HP).toBe(true);
    tell({ [PLAYER]: { hp: -11, flags: ReplicaFlag.Dead }, [HERO]: {} });
    guest.drive(player as any, 0);
    expect([player.min1HP, player.getHP()]).toEqual([false, -11]);
  });

  it('stops the hero while the host has them held, and lets them go after', () => {
    tell({ [PLAYER]: {}, [HERO]: { flags: ReplicaFlag.Helpless } });
    expect([hero.heldByHost, hero.playerControl.axisForward]).toEqual([true, 0]);
    now += 1;
    tell({ [PLAYER]: {}, [HERO]: { flags: 0 } });
    expect(hero.heldByHost).toBe(false);
  });

  it('knows whom the hero is fighting, between rounds too, until the fight is over', () => {
    tell({ [PLAYER]: {}, [HERO]: { flags: ReplicaFlag.Combat, target: PLAYER } });
    expect([hero.combatData.lastAttackTarget, hero.combatData.lastAttemptedAttackTarget]).toEqual([player, player]);
    now += 1;
    tell({ [PLAYER]: {}, [HERO]: { flags: ReplicaFlag.Combat, target: 0 } });
    expect(hero.combatData.lastAttackTarget).toBe(player);
    now += 1;
    tell({ [PLAYER]: {}, [HERO]: { flags: 0, target: 0 } });
    expect([hero.combatData.lastAttackTarget, hero.combatData.lastAttemptedAttackTarget]).toEqual([undefined, undefined]);
  });

  it('switches a lightsaber on and off with the host, even when its model loads late', () => {
    const saber = { poweredDesired: false, hasModel: false };
    player.equipment.RIGHTHAND = saber;
    tell({ [PLAYER]: { flags: ReplicaFlag.Powered }, [HERO]: {} });
    guest.drive(player as any, 0);
    expect(saber.poweredDesired).toBe(false);
    saber.hasModel = true;
    guest.drive(player as any, 0);
    expect(saber.poweredDesired).toBe(true);
    now += 1;
    tell({ [PLAYER]: { flags: 0 }, [HERO]: {} });
    guest.drive(player as any, 0);
    expect(saber.poweredDesired).toBe(false);
  });

  it('plays steps at the pace the host sees, and other clips at their own speed', () => {
    jest.spyOn(OdysseyModelAnimation, 'GetAnimation2DA').mockReturnValue({ name: 'run' } as any);
    const run = ModuleCreatureAnimState.RUNNING;
    now += 1;
    tell({ [PLAYER]: { pose: run, clip: 'run', clipSpeed: 0.8 }, [HERO]: {} });
    guest.drive(player as any, 0.02);
    expect([player.animSpeed, player.animationState.speed]).toEqual([expect.closeTo(0.8), 1]);
    now += 1;
    tell({ [PLAYER]: { pose: run, clip: 'run', clipSpeed: 1.1 }, [HERO]: {} });
    guest.drive(player as any, 0.02);
    expect(player.animSpeed).toBeCloseTo(1.1);
    now += 1;
    tell({ [PLAYER]: { pose: ModuleCreatureAnimState.PAUSE, clip: 'pause1', clipSpeed: 1.5 }, [HERO]: {} });
    guest.drive(player as any, 0.02);
    expect([player.animSpeed, player.animationState.speed]).toEqual([1, 1.5]);
  });

  it('leaves the hero where they are in a private conversation', () => {
    (GameState as any).CutsceneManager = { privateOwner: hero };
    tell({ [PLAYER]: { x: 5, y: 5 }, [HERO]: { x: 8, y: 9 } });
    now += 1;
    GameState.Mode = EngineMode.DIALOG;
    guest.drive(hero as any, 0);
    expect(hero.position).toMatchObject({ x: 8, y: 9 });
  });

  it('takes the hero out of the scene when it ends, though the game is paused', () => {
    tell({ [PLAYER]: { x: 5, y: 5 }, [HERO]: { x: 8, y: 9 } });
    now += 1;
    GameState.Mode = EngineMode.DIALOG;
    guest.drive(hero as any, 0);
    guest.leaveScene();
    expect(hero.position).toMatchObject({ x: 5, y: 5 });
    GameState.Mode = EngineMode.GUI;
    guest.leaveScene();
    expect(hero.position).toMatchObject({ x: 8, y: 9 });
  });

  it('turns a new placeable the way the host has it', () => {
    const CHEST = 3;
    const made: any[] = [];
    class FakePlaceable {
      rotation = { z: 0, set(_x: number, _y: number, z: number){ this.z = z; } };
      load(){}
      getBearing(){ return 2; }
      loadModel(){ return new Promise(() => {}); }
    }
    const state = GameState as any;
    state.Module = { Area: { Placeable: FakePlaceable } };
    state.module = { area: { attachObject: (object: any) => made.push(object) } };
    state.group = {};
    const all = new Map([
      [PLAYER, emptyObjectState(ReplicaKind.Creature)], [HERO, emptyObjectState(ReplicaKind.Creature)], [CHEST, emptyObjectState(ReplicaKind.Placeable)],
    ]);
    const template = new GFFObject().getExportBuffer();
    for(const batch of host.update({ states: all, template: () => template }, now, { x: 0, y: 0 })) guest.receive(now, batch);
    state.module = undefined;
    expect(made.map((object) => object.rotation.z)).toEqual([2]);
  });

  it('gives a creature the most vitality a script set on the host, but leaves the party its own', () => {
    const rakghoul: any = Object.assign(new FakeCreature(9, -1), { hitPoints: 12, getMaxHP: () => rakghoul.hitPoints });
    Object.defineProperty(rakghoul, 'maxHp', { get: () => rakghoul.hitPoints });
    Object.assign(player, { hitPoints: 12 });
    (GameState as any).GameObjectManager = { GetClientObjectById: (id: number) => id === 9 ? rakghoul : player };
    tell({ [PLAYER]: { hp: 5, maxHp: 90 }, [HERO]: {}, 9: { hp: 60, maxHp: 80 } });
    expect([rakghoul.getMaxHP(), rakghoul.getHP()]).toEqual([80, 60]);
    expect((player as any).hitPoints).toBe(12);
  });

  describe('things in the area', () => {
    const show = (id: number, kind: ReplicaKind, state: Partial<ObjectState>) => {
      now += 1;
      const states = new Map([[id, { ...emptyObjectState(kind), ...state }]]);
      for(const batch of host.update({ states, template: () => new Uint8Array() }, now, { x: 0, y: 0 })) guest.receive(now, batch);
    };

    it('keeps a placeable where the host has it, and as usable', () => {
      const crate = {
        position: { x: 1, y: 1, z: 0 }, rotation: { z: Math.PI }, useable: true, plot: true, animStateInfo: { currentAnimState: 0 },
        setPosition: jest.fn(), setFacing: jest.fn(), setHP: jest.fn(), setLocked: jest.fn(),
      };
      (GameState as any).GameObjectManager = { GetClientObjectById: () => crate };
      host = new WorldView([[5, ReplicaKind.Placeable]]);
      // The same way round, a whole turn further.
      show(5, ReplicaKind.Placeable, { x: 1, y: 1, facing: -Math.PI, hp: 3 });
      expect(crate.setPosition).not.toHaveBeenCalled();
      expect(crate.setFacing).not.toHaveBeenCalled();
      expect(crate).toMatchObject({ useable: false, plot: false });
      show(5, ReplicaKind.Placeable, { x: 4, y: 1, facing: 1, hp: 3, flags: ReplicaFlag.Useable });
      expect(crate.setPosition).toHaveBeenCalledWith(4, 1, 0);
      expect(crate.setFacing).toHaveBeenCalledWith(1, true);
      expect(crate.useable).toBe(true);
    });

    it('lights a mine up once it is spotted, and ends it the way it ended on the host', () => {
      const mine = { trapDetected: false, detonate: jest.fn(), shutDown: jest.fn() };
      (GameState as any).GameObjectManager = { GetClientObjectById: () => mine };
      host = new WorldView([[6, ReplicaKind.Mine]]);
      show(6, ReplicaKind.Mine, { x: 1 });
      expect(mine.trapDetected).toBe(false);
      show(6, ReplicaKind.Mine, { x: 1, flags: ReplicaFlag.TrapKnown });
      expect(mine.trapDetected).toBe(true);
      expect(mine.detonate).not.toHaveBeenCalled();
      show(6, ReplicaKind.Mine, { x: 1, flags: ReplicaFlag.TrapKnown, pose: MinePose.Blown });
      expect([mine.detonate.mock.calls.length, mine.shutDown.mock.calls.length]).toEqual([1, 0]);
    });
  });
});
