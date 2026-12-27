/**
 * Rolling droids, talking to someone in a fight, where the target marker sits,
 * and which clips weapons and unarmed training pick.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';
import { resolveCreatureAnimation } from '@engine/module/animation/resolveCreatureAnimation';
import { Creature } from '@engine/module/creature/Creature';
import { updateRollingSound } from '@engine/module/creature/rollingSound';
import { SWFootStep } from '@engine/rules/SWFootStep';
import { GameState } from '@engine/runtime/GameState';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));

const kept = { SWRuleSet: GameState.SWRuleSet, PartyManager: GameState.PartyManager };
afterEach(() => { Object.assign(GameState as any, kept); });

describe('the sound of a rolling droid', () => {
  const wheels = SWFootStep.From2DA({ __index: 8, label: 'Rolling_Droid', rolling: 'fs_wheel_drdslow', pitchoffset: '0.3' } as any);
  const steps = SWFootStep.From2DA({ __index: 0, label: 'Soft', rolling: '****', pitchoffset: '0.0' } as any);

  function droid(footsteptype = 1) {
    const emitter: any = {
      currentSound: undefined, fixedVariance: 0, isLooping: false,
      setPosition: jest.fn(), setPriorityGroupId: jest.fn(), isWithinListenerRange: jest.fn(() => true),
      getPlaybackRate() { return this.fixedVariance; },
      playSound: jest.fn(async function(this: any) { this.currentSound = { playbackRate: { value: this.fixedVariance } }; }),
      stop: jest.fn(function(this: any) { this.currentSound = undefined; }),
    };
    return {
      footstepEmitter: emitter, creatureAppearance: { footsteptype }, position: { x: 1, y: 2, z: 3 },
      animationState: { index: ModuleCreatureAnimState.WALKING }, getFootstepPriorityGroup: () => 20,
    } as any;
  }
  beforeEach(() => { (GameState as any).SWRuleSet = { footSteps: [steps, wheels] }; });

  it('loops while it moves, rises in pitch when it runs and stops with it', async () => {
    const unit = droid();
    updateRollingSound(unit);
    updateRollingSound(unit);
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(unit.footstepEmitter.playSound.mock.calls).toEqual([['fs_wheel_drdslow']]);
    expect(unit.footstepEmitter.isLooping).toBe(true);
    expect(unit.footstepEmitter.setPosition).toHaveBeenLastCalledWith(1, 2, 4.5);
    expect(unit.footstepEmitter.currentSound.playbackRate.value).toBe(1);

    unit.animationState.index = ModuleCreatureAnimState.RUNNING;
    updateRollingSound(unit);
    expect(unit.footstepEmitter.currentSound.playbackRate.value).toBeCloseTo(1.3);
    expect(unit.footstepEmitter.playSound).toHaveBeenCalledTimes(1);

    unit.animationState.index = ModuleCreatureAnimState.PAUSE;
    updateRollingSound(unit);
    expect(unit.footstepEmitter.currentSound).toBeUndefined();
  });

  it('stays quiet when the droid stopped while the sound was loading', async () => {
    const unit = droid();
    updateRollingSound(unit);
    unit.animationState.index = ModuleCreatureAnimState.PAUSE;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(unit.footstepEmitter.currentSound).toBeUndefined();
  });

  it('is not asked for out of earshot, and starts on coming near', () => {
    const unit = droid();
    unit.footstepEmitter.isWithinListenerRange.mockReturnValue(false);
    updateRollingSound(unit);
    expect(unit.footstepEmitter.playSound).not.toHaveBeenCalled();
    unit.footstepEmitter.isWithinListenerRange.mockReturnValue(true);
    updateRollingSound(unit);
    expect(unit.footstepEmitter.playSound).toHaveBeenCalledTimes(1);
  });

  it('leaves walkers to their footsteps', () => {
    const unit = droid(0);
    updateRollingSound(unit);
    expect(unit.footstepEmitter.playSound).not.toHaveBeenCalled();
  });
});

describe('clicking someone to talk', () => {
  function click(combatState: boolean) {
    const actionDialogObject = jest.fn();
    (GameState as any).PartyManager = { Player: {}, getCurrentPlayer: () => ({ actionDialogObject }) };
    const target: any = Object.create(Creature.prototype);
    Object.assign(target, {
      combatData: { combatState }, isHostile: () => false, isDead: () => false,
      clearAllActions: jest.fn(), getConversation: () => ({ resref: 'talk' }),
    });
    target.onClick({});
    return actionDialogObject.mock.calls.length;
  }

  it('does nothing while they are fighting', () => {
    expect(click(false)).toBe(1);
    expect(click(true)).toBe(0);
  });
});

describe('the target marker on a creature', () => {
  it('sits on the head mesh, then on the root of the body', () => {
    const creature: any = Object.create(Creature.prototype);
    const nodes: Record<string, any> = { head_g: { name: 'head_g' } };
    creature.model = { headhook: { name: 'headhook' }, rootdummy: { name: 'rootdummy' } };
    creature.getModelNodeByName = (name: string) => nodes[name];
    expect(creature.getReticleNode().name).toBe('head_g');
    delete nodes.head_g;
    expect(creature.getReticleNode().name).toBe('rootdummy');
  });
});

describe('clips picked by what is in hand', () => {
  const rows = Array.from({ length: 600 }, (_, id) => ({ id })) as any;
  const row = (state: ModuleCreatureAnimState, context: object, gameKey = GameEngineType.TSL) => (resolveCreatureAnimation(state, {
    simple: false, injured: false, poisoned: false, diseased: false, weaponType: 0, gameKey, ...context,
  }, rows) as any)?.id;
  const S = ModuleCreatureAnimState;

  it('walks and runs as if unarmed while a lightsaber is off', () => {
    for(const game of [GameEngineType.KOTOR, GameEngineType.TSL]){
      expect([2, 3, 4].map((weaponType) => row(S.WALKING, { weaponType, weaponLit: false }, game))).toEqual([0, 0, 0]);
      expect([2, 3, 4].map((weaponType) => row(S.WALKING, { weaponType, weaponLit: true }, game))).toEqual([338, 341, 339]);
      expect([2, 3, 4].map((weaponType) => row(S.RUNNING, { weaponType, weaponLit: false }, game))).toEqual([2, 2, 2]);
      expect(row(S.RUNNING, { weaponType: 7, weaponLit: false }, game)).toBe(342);
    }
  });

  it('gives trained unarmed fighters their own poses', () => {
    const states = [S.READY, S.FLOURISH, S.DAMAGED, S.BLASTER_DEFLECTION_1H, S.BLASTER_DEFLECTION_2H];
    expect(states.map((state) => row(state, { weaponType: 8, trainedUnarmed: true }))).toEqual([535, 534, 526, 492, 493]);
    expect(states.map((state) => row(state, { weaponType: 8 }))).toEqual([249, 373, 280, 455, 455]);
  });

  it('blocks blaster fire with the saber clips only when every weapon is a lightsaber', () => {
    expect([2, 3, 4].map((weaponType) => row(S.BLASTER_DEFLECTION_1H, { weaponType, onlyLightsabers: true }))).toEqual([109, 150, 191]);
    expect([2, 3, 4].map((weaponType) => row(S.BLASTER_DEFLECTION_2H, { weaponType, onlyLightsabers: true }))).toEqual([110, 151, 192]);
    expect(row(S.BLASTER_DEFLECTION_1H, { weaponType: 4 })).toBe(455);
  });

  it('only flourishes blasters in TSL', () => {
    const digits = [2, 3, 4, 5, 6, 7, 9];
    expect(digits.map((weaponType) => row(S.MELEE_WIELD, { weaponType }))).toEqual([377, 378, 376, 473, 474, 475, 476]);
    expect(digits.map((weaponType) => row(S.MELEE_COMBAT_WIELD, { weaponType }))).toEqual([132, 173, 214, 222, 236, 244, 244]);
    expect(digits.map((weaponType) => row(S.MELEE_WIELD, { weaponType }, GameEngineType.KOTOR)))
      .toEqual([377, 378, 376, undefined, undefined, undefined, undefined]);
    expect(row(S.MELEE_COMBAT_WIELD, { weaponType: 7 }, GameEngineType.KOTOR)).toBeUndefined();
  });
});
