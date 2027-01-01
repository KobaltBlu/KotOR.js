/**
 * Where creatures look and are looked at, poses that carry on from the last
 * one, and flourishes that wait their turn.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Node } from '@gpu';
import { Vector3 } from '@math';
import { CutsceneMode } from '@core/enums/dialog/CutsceneMode';
import { AuroraAnimationFlag } from '@core/enums/animation/AuroraAnimationFlag';
import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { CreatureAnimationService } from '@engine/module/creature/CreatureAnimationService';
import { CreatureCombatService } from '@engine/module/creature/CreatureCombatService';
import { CreatureStatsService } from '@engine/module/creature/CreatureStatsService';
import { resolveDialogModelVisibility } from '@engine/module/game-object/dialogModelVisibility';
import { GameObjectPresentationService } from '@engine/module/game-object/GameObjectPresentationService';
import { GpuOdysseyModel } from '@engine/render/gpu/GpuOdysseyModel';
import { GameState } from '@engine/runtime/GameState';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));

const kept = { Mode: GameState.Mode, PartyManager: GameState.PartyManager };
afterEach(() => { Object.assign(GameState as any, kept); });

describe('looking around', () => {
  it('stops for a fight', () => {
    const at = { position: new Vector3(1, 0, 0) } as any;
    const host: any = { position: new Vector3(), combatData: { combatState: false } };
    const service = new CreatureAnimationService(host);
    service.lookAt(at);
    expect(host.lookAtObject).toBe(at);
    host.combatData.combatState = true;
    service.lookAt(at);
    expect(host.lookAtObject).toBeUndefined();
  });
});

describe('how high up a creature is looked at', () => {
  const height = (host: object) => new CreatureStatsService({
    position: new Vector3(0, 0, 10), creatureAppearance: { height: 2.2 }, getFaceNodeByName: (): undefined => undefined, ...host,
  } as any).getCameraHeight();
  const headAt = (z: number) => () => ({ getWorldPosition: (out: Vector3) => out.set(0, 0, z) });

  it('is its camera hook, else its head, else the height of its appearance', () => {
    expect(height({ model: { camerahook: { position: { z: 1.7 } } }, getFaceNodeByName: headAt(13) })).toBe(1.7);
    expect(height({ model: {}, getFaceNodeByName: headAt(13) })).toBe(3);
    expect(height({ model: {}, getFaceNodeByName: headAt(9) })).toBe(2.2);
    expect(height({ model: {} })).toBe(2.2);
  });
});

describe('the target marker on a thing', () => {
  it('sits at its lookathook, and else in the middle of it', () => {
    const lookathook = new Node();
    const model: any = Object.assign(new Node(), { talkdummy: new Node(), camerahook: new Node(), lookathook });
    const service = new GameObjectPresentationService({ model } as any);
    expect(service.getReticleNode()).toBe(lookathook);
    model.lookathook = undefined;
    expect([model.talkdummy, model.camerahook]).not.toContain(service.getReticleNode());
  });
});

describe('actors in a conversation', () => {
  it('always draw while a clip places them in the world', () => {
    const input = {
      mode: EngineMode.DIALOG, cutsceneMode: CutsceneMode.DIALOG, isPartyMember: false,
      objectCutsceneMode: true, hasRoom: true, roomModelVisible: false,
    };
    expect(resolveDialogModelVisibility(input)).toBe(false);
    expect(resolveDialogModelVisibility({ ...input, posedInWorld: true })).toBe(true);
  });
});

describe('an injured leader', () => {
  it('stands up straight in free look', () => {
    const host: any = {
      combatData: {}, isInjured: () => true, setAnimationState: jest.fn(),
      animationState: { index: ModuleCreatureAnimState.PAUSE, animation: { name: 'pause1', pause: '1' } },
    };
    (GameState as any).PartyManager = { party: [host] };
    const service = new CreatureAnimationService(host);
    (GameState as any).Mode = EngineMode.FREELOOK;
    service.promoteIdleCombatAnimation();
    expect(host.setAnimationState).not.toHaveBeenCalled();
    (GameState as any).Mode = EngineMode.INGAME;
    service.promoteIdleCombatAnimation();
    expect(host.setAnimationState).toHaveBeenCalledWith(ModuleCreatureAnimState.PAUSE_INJ);
  });
});

describe('the hurt way of standing', () => {
  const stand = ({ injured = false, inParty = true, combatState = false, mode = EngineMode.INGAME }) => {
    const host: any = {
      combatData: { combatState }, isInjured: () => injured, setAnimationState: jest.fn(),
      animationState: { index: ModuleCreatureAnimState.PAUSE_INJ, animation: { name: 'pauseinj', pause: '1' } },
    };
    (GameState as any).PartyManager = { party: inParty ? [host] : [] };
    (GameState as any).Mode = mode;
    new CreatureAnimationService(host).promoteIdleCombatAnimation();
    return host.setAnimationState.mock.calls.flat();
  };

  it('ends for a party member who is no longer hurt', () => {
    expect(stand({})).toEqual([ModuleCreatureAnimState.PAUSE]);
  });

  it('ends for a hurt leader in free look', () => {
    expect(stand({ injured: true, mode: EngineMode.FREELOOK })).toEqual([ModuleCreatureAnimState.PAUSE]);
  });

  it('goes on while they are hurt', () => {
    expect(stand({ injured: true })).toEqual([]);
  });

  it('gives way to the ready stance in a fight', () => {
    expect(stand({ combatState: true })).toEqual([ModuleCreatureAnimState.READY]);
  });

  it('is left alone on anyone outside the party', () => {
    expect(stand({ inParty: false })).toEqual([]);
  });
});

describe('a pose that follows another', () => {
  const progress = (run: object) => (new CreatureAnimationService({
    model: { animationManager: { getActiveBaseRun: () => run } },
  } as any) as any).getPoseProgress();

  it('picks up as far through as a looping one was, and starts afresh after a one-shot', () => {
    const run = { animation: { length: 2 }, state: { elapsed: 0.5 }, flags: AuroraAnimationFlag.LOOPING };
    expect(progress(run)).toBe(0.25);
    expect(progress({ ...run, flags: AuroraAnimationFlag.FIRE_FORGET })).toBe(0);
  });

  it('skips the events before that point', () => {
    const model = GpuOdysseyModel.empty();
    const clip: any = { type: 'OdysseyModelAnimation', name: 'walk', length: 4, transition: 0, nodes: [], events: [{ length: 1, name: 'a' }, { length: 2, name: 'b' }, { length: 3, name: 'c' }] };
    (model as any).resolveAnimation = () => clip;
    model.playAnimation('walk', true, 1, 0.5);
    const { state } = model.animationManager.getActiveBaseRun()!;
    expect([state.elapsed, state.lastEvent]).toEqual([2, 1]);
  });
});

describe('a flourish asked for during a swing', () => {
  it('waits for the swing to end', () => {
    const swing = { name: 'c2a1', fireforget: '1' };
    const flourish = { name: 'g2w1', fireforget: '1' };
    const host: any = {
      setCombatState: jest.fn(), isSimpleCreature: () => false, getCombatAnimationWeaponType: () => 2, weaponPowered: jest.fn(),
      isFlourishMoving: () => false, animationConstantToAnimation: () => flourish, isDebilitated: () => false,
      setAnimationState: jest.fn(), model: { animationManager: { isLeadingBaseNamed: (name: string) => name === 'c2a1' } },
      animationState: { index: ModuleCreatureAnimState.PAUSE, animation: swing, started: true, speed: 1 },
    };
    const service = new CreatureCombatService(host);
    service.flourish();
    expect(host.setAnimationState).not.toHaveBeenCalled();
    expect(host.animationState.next).toEqual([flourish]);
    expect(host.gestureState).toMatchObject({ animation: flourish, remaining: 1.5, active: true });

    host.model.animationManager.isLeadingBaseNamed = () => false;
    service.flourish();
    expect(host.setAnimationState).toHaveBeenCalledWith(ModuleCreatureAnimState.MELEE_COMBAT_WIELD);
  });
});
