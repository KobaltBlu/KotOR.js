/**
 * What a creature's steps sound like and kick up, and how loudly its size counts.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Vector3 } from '@math';
import { AudioPriorityGroup } from '@core/enums/audio/AudioPriorityGroup';
import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';
import * as impactVfx from '@engine/combat/rangedImpactVfx';
import { Creature } from '@engine/module/creature/Creature';
import { FootstepVisuals } from '@engine/module/creature/footstepVisuals';
import { SWFootStep } from '@engine/rules/SWFootStep';
import { GameState } from '@engine/runtime/GameState';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));

const row = (index: number, extra: object = {}) => SWFootStep.From2DA({
  __index: index, rolling: '****', dirt0: `d${index}_0`, dirt1: `d${index}_1`, dirt2: `d${index}_2`, wood0: '****', wood1: '****', wood2: '****', ...extra,
} as any);

const kept = { SWRuleSet: GameState.SWRuleSet, PartyManager: GameState.PartyManager };
let spawn: any;
beforeEach(() => {
  spawn = jest.spyOn(impactVfx, 'spawnImpactModel').mockImplementation(() => {});
  (GameState as any).SWRuleSet = { footSteps: [row(0), row(1, { pitchoffset: '0.4' }), row(2, { pitchoffset: '-0.3' })] };
  (GameState as any).PartyManager = { getCurrentPlayer: (): undefined => undefined };
});
afterEach(() => { jest.restoreAllMocks(); Object.assign(GameState as any, kept); });

function walker(surfaceId = 1, footsteptype = 1): any {
  const creature: any = Object.create(Creature.prototype);
  Object.defineProperty(creature, 'position', { value: new Vector3(1, 2, 3) });
  Object.defineProperty(creature, 'collisionManager', { value: { surfaceId } });
  const emitter = () => ({
    setPosition: jest.fn(), setPriorityGroupId: jest.fn(), playSoundFireAndForget: jest.fn(),
    playbackRateVariation: 0.1, maxDistance: 20, getListenerDistanceSq: () => 100,
  });
  return Object.assign(creature, {
    audioEmitter: emitter(), footstepEmitter: emitter(), equipment: {}, getFacing: () => 0,
    creatureAppearance: { footsteptype, sizecategory: 3 }, animationState: { index: ModuleCreatureAnimState.PAUSE },
  });
}
const step = (creature: any) => creature.playEvent({ type: 'playEvent', event: 'snd_footstep' });

describe('the sound of a step', () => {
  it('is one of three, each as likely', () => {
    const sounds = row(0);
    for(const [roll, sound] of [[0.1, 'd0_0'], [0.32, 'd0_0'], [0.34, 'd0_1'], [0.65, 'd0_1'], [0.67, 'd0_2'], [0.99, 'd0_2']] as const){
      jest.spyOn(Math, 'random').mockReturnValue(roll);
      expect(sounds.getSurfaceSoundResRef(1)).toBe(sound);
    }
  });

  it('is nothing on surfaces nobody should walk on, or without a sound for the surface', () => {
    const rolling = row(0, { rolling: 'wheels' });
    for(const surface of [2, 7, 8, 12, 15, 19, 30, -1]) expect(rolling.getSurfaceSoundResRef(surface)).toBe('');
    expect(rolling.getSurfaceSoundResRef(5)).toBe('');
  });

  it('varies in pitch by as much as the footwear says', () => {
    const boots = walker(1, 1);
    step(boots);
    expect(boots.footstepEmitter.playbackRateVariation).toBeCloseTo(0.4);
    const heavy = walker(1, 2);
    step(heavy);
    expect(heavy.footstepEmitter.playbackRateVariation).toBe(0);
    const soft = walker(1, 0);
    step(soft);
    expect(soft.footstepEmitter.playbackRateVariation).toBeCloseTo(0.1);
  });

  it('is the softest there is while sneaking', () => {
    const sneak = walker(1, 1);
    sneak.stealthMode = true;
    step(sneak);
    expect(sneak.footstepEmitter.playSoundFireAndForget.mock.calls[0][0]).toMatch(/^d0_/);
  });
});

describe('sounds by size', () => {
  it.each([
    [1, AudioPriorityGroup.MEDIUM_AND_SMALL_CREATURE_FOOTSTEPS, AudioPriorityGroup.MEDIUM_AND_SMALL_CREATURE_VOCALIZATIONS],
    [3, AudioPriorityGroup.MEDIUM_AND_SMALL_CREATURE_FOOTSTEPS, AudioPriorityGroup.MEDIUM_AND_SMALL_CREATURE_VOCALIZATIONS],
    [4, AudioPriorityGroup.LARGE_CREATURE_FOOTSTEPS, AudioPriorityGroup.LARGE_CREATURE_VOCALIZATIONS],
    [5, AudioPriorityGroup.LARGE_CREATURE_FOOTSTEPS, AudioPriorityGroup.LARGE_CREATURE_VOCALIZATIONS],
  ])('size %i', (size, steps, voice) => {
    const creature = walker();
    creature.creatureAppearance.sizecategory = size;
    expect(creature.getFootstepPriorityGroup()).toBe(steps);
    expect(creature.getSoundSetPriorityGroup()).toBe(voice);
  });

  it('the player has groups of their own', () => {
    const player = walker();
    (GameState as any).PartyManager = { getCurrentPlayer: () => player };
    expect(player.getFootstepPriorityGroup()).toBe(AudioPriorityGroup.PLAYER_FOOTSTEPS);
    expect(player.getSoundSetPriorityGroup()).toBe(AudioPriorityGroup.PLAYER_CHAT);
  });
});

describe('dust and splashes', () => {
  it('dust rises just ahead of someone walking on dirt, behind when backing up, and none on stone', () => {
    const creature = walker(1);
    creature.animationState.index = ModuleCreatureAnimState.WALKING;
    step(creature);
    creature.animationState.index = ModuleCreatureAnimState.WALKING_BACK;
    step(creature);
    expect(spawn.mock.calls.map((call: any) => [call[0], call[1].x, call[1].y, call[1].z])).toEqual([
      ['fx_step_dust', 1, 2.1, 3], ['fx_step_dust', 1, 1.9, 3],
    ]);
    step(walker(4));
    expect(spawn).toHaveBeenCalledTimes(2);
  });

  it('water splashes at its surface, half a metre ahead and a little to the side', () => {
    const creature = walker(6);
    creature.animationState.index = ModuleCreatureAnimState.RUNNING;
    step(creature);
    const [model, at] = spawn.mock.calls[0];
    expect(model).toBe('fx_step_splash');
    expect(at.y).toBeCloseTo(2.5);
    expect(Math.abs(at.x - 1)).toBeLessThan(0.2);
    expect(at.z).toBeCloseTo(3.35);
  });

  it('leaves no mark far from the listener or for things that float', () => {
    const far = walker(1);
    far.footstepEmitter.getListenerDistanceSq = () => 23 * 23;
    new FootstepVisuals(far).step(1);
    new FootstepVisuals(walker(1)).step(6);
    expect(spawn).not.toHaveBeenCalled();
    far.footstepEmitter.getListenerDistanceSq = () => 21 * 21;
    new FootstepVisuals(far).step(1);
    expect(spawn).toHaveBeenCalledTimes(1);
  });
});
