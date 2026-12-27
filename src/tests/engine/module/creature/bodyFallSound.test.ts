/**
 * The sound of a body hitting the ground, by body and surface.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { Creature } from '@engine/module/creature/Creature';
import { bodyFallSound } from '@engine/module/creature/bodyFallSound';

const rows = {
  0: { label: 'Humanoid_Normal', falldirt: 'bf_normal_dirt', fallhard: 'bf_normal_hard', fallmetal: 'bf_normal_metal', fallwater: 'bf_normal_water' },
  5: { label: 'Droid_Small', falldirt: 'bf_small_droid', fallhard: 'bf_small_droid', fallmetal: 'bf_small_droid', fallwater: '****' },
};

describe('body fall sounds', () => {
  const kept = { TwoDAManager: GameState.TwoDAManager, SWRuleSet: GameState.SWRuleSet };
  beforeEach(() => {
    (GameState as any).TwoDAManager = { datatables: new Map([['appearancesndset', { rows }]]) };
    (GameState as any).SWRuleSet = { footSteps: [] };
  });
  afterEach(() => { Object.assign(GameState as any, kept); });

  it.each([
    ['bf_normal_dirt', [1, 3, 14]],
    ['bf_normal_hard', [4, 5, 9, 15]],
    ['bf_normal_water', [6, 11, 12, 13]],
    ['bf_normal_metal', [10]],
    ['', [-1, 0, 2, 7, 8, 16, 17]],
  ])('%s on surfaces %j', (sound, surfaces) => {
    for(const surface of surfaces as number[]) expect(bodyFallSound(0, surface)).toBe(sound);
  });

  it('is silent for a blank cell or an unknown row', () => {
    expect(bodyFallSound(5, 6)).toBe('');
    expect(bodyFallSound(99, 4)).toBe('');
  });

  it("plays where the body falls when the death animation says so", () => {
    const emitter = () => ({
      setPosition: jest.fn(), setPriorityGroupId: jest.fn(), setMinDistance: jest.fn(), setMaxDistance: jest.fn(),
      playSoundFireAndForget: jest.fn(),
    });
    const creature: any = Object.create(Creature.prototype);
    Object.defineProperty(creature, 'position', { value: { x: 1, y: 2, z: 3 } });
    creature.audioEmitter = emitter();
    creature.footstepEmitter = emitter();
    creature.getFootstepPriorityGroup = () => 20;
    creature.creatureAppearance = { soundapptype: 0, footsteptype: 0 };
    creature.equipment = {};
    Object.defineProperty(creature, 'collisionManager', { value: { surfaceId: 4 } });
    creature.playEvent({ type: 'playEvent', event: 'snd_hitground' });
    expect(creature.audioEmitter.setPosition).toHaveBeenCalledWith(1, 2, 3);
    expect(creature.audioEmitter.playSoundFireAndForget.mock.calls).toEqual([['bf_normal_hard']]);
  });
});
