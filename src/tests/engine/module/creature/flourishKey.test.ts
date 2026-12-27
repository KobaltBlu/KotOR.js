/**
 * Which weapons the flourish key works with, and when TSL refuses it.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { CreatureCombatService } from '@engine/module/creature/CreatureCombatService';
import { GameState } from '@engine/runtime/GameState';

let weaponClass: number;
let area: any;
let service: any;

beforeEach(() => {
  area = { restrictMode: 0 };
  service = new CreatureCombatService({
    getCombatAnimationWeaponType: () => weaponClass, get area(){ return area; },
  } as any);
  service.flourish = jest.fn();
});

/** The weapon classes, 0 to 9, the key works with. */
const answering = () => Array.from({ length: 10 }, (_, i) => i).filter((i) => {
  weaponClass = i;
  service.flourishDelay = 0;
  service.flourish.mockClear();
  service.flourishForPlayer();
  return service.flourish.mock.calls.length > 0;
});

describe('the flourish key', () => {
  it('works with melee weapons only in the first game', () => {
    (GameState as any).GameKey = GameEngineType.KOTOR;
    expect(answering()).toEqual([2, 3, 4]);
  });

  it('works with most in the second, where weapons are allowed, once a second', () => {
    (GameState as any).GameKey = GameEngineType.TSL;
    expect(answering()).toEqual([0, 2, 3, 4, 5, 6, 7, 9]);

    weaponClass = 2;
    service.flourishDelay = 0;
    service.flourish.mockClear();
    service.flourishForPlayer();
    service.flourishForPlayer();
    expect(service.flourish).toHaveBeenCalledTimes(1);

    area.restrictMode = 1;
    expect(answering()).toEqual([]);
  });
});
