/**
 * A disguise changes how fast a creature moves and where it fits.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockSafe = jest.fn<(...args: any[]) => boolean>();
const mockMove = jest.fn();
jest.mock('@engine/pathfinding/safeWalkPoint', () => ({ isSafeWalkPoint: (...args: any[]) => mockSafe(...args) }));
jest.mock('@engine/pathfinding/safeStanding', () => ({ moveToSafeSpotNear: (...args: any[]) => mockMove(...args) }));
jest.mock('@engine/managers/AppearanceManager', () => ({ AppearanceManager: { GetCreatureAppearanceById: (id: number) => ({ id }) } }));

import '@engine/module';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { EffectDisguise } from '@engine/effects/EffectDisguise';

const disguise = (over: any = {}) => {
  const creature: any = {
    objectType: GameObjectType.GameObject | GameObjectType.Creature, appearance: 1, walkRate: 0, area: {}, position: {},
    setAppearance(id: number){ this.appearance = id; }, loadModel: () => Promise.resolve(), ...over,
  };
  const effect = new EffectDisguise();
  effect.setInt(0, 42);
  effect.object = creature;
  return { creature, effect };
};

describe('a disguise', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    mockSafe.mockReset().mockReturnValue(false);
    mockMove.mockReset();
  });

  it('takes the pace of the new body, and finds room for it, on and off', () => {
    const { creature, effect } = disguise();
    effect.onApply();
    expect([creature.appearance, creature.walkRate]).toEqual([42, 7]);
    expect(mockMove).toHaveBeenLastCalledWith(creature, creature.position, 20);
    creature.walkRate = 0;
    effect.onRemove();
    expect([creature.appearance, creature.walkRate]).toEqual([1, 7]);
    expect(mockMove).toHaveBeenCalledTimes(2);
  });

  it('moves no one who fits, and leaves a loaded disguise as it was', () => {
    mockSafe.mockReturnValue(true);
    disguise().effect.onApply();
    mockSafe.mockReturnValue(false);
    const { creature, effect } = disguise({ pm_IsDisguised: true });
    effect.onApply();
    expect(creature.walkRate).toBe(0);
    expect(mockMove).not.toHaveBeenCalled();
  });
});
