/**
 * The criteria of GetNearestCreature: up to three, judged in order.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockReputation = { value: 50 };
jest.mock('@engine/runtime/GameState', () => ({ GameState: { SWRuleSet: { racialTypeCount: 7 } } }));
jest.mock('@engine/managers/FactionManager', () => ({
  FactionManager: { GetReputation: () => mockReputation.value },
}));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: (o: any) => !!o?.creature }));

import { CreatureType } from '@core/enums/nwscript/CreatureType';
import { ReputationType } from '@core/enums/nwscript/ReputationType';
import { matchesNearestCriteria, type NearestCriterion } from '@engine/managers/nearestCreature';

const droid: any = {
  creature: true, isPC: 0, classes: [{ id: 0 }, { id: 4 }],
  effects: [{ getSpellId: () => 20 }],
  getRace: () => 5, isDead: () => false,
};
let source: any;
const matches = (...criteria: NearestCriterion[]) => matchesNearestCriteria(droid, source, criteria);

beforeEach(() => {
  source = { creature: true, perceptionList: [] };
  mockReputation.value = 50;
});

describe('matchesNearestCriteria', () => {
  it('knows race, player, class and spell effects', () => {
    expect(matches([CreatureType.RACIAL_TYPE, 5])).toBe(true);
    expect(matches([CreatureType.RACIAL_TYPE, 6])).toBe(false);
    expect(matches([CreatureType.PLAYER_CHAR, 0])).toBe(true);
    expect(matches([CreatureType.PLAYER_CHAR, 1])).toBe(false);
    expect(matches([CreatureType.CLASS, 4])).toBe(true);
    expect(matches([CreatureType.CLASS, 1])).toBe(false);
    expect(matches([CreatureType.HAS_SPELL_EFFECT, 20])).toBe(true);
    expect(matches([CreatureType.DOES_NOT_HAVE_SPELL_EFFECT, 20])).toBe(false);
  });

  it('any race and no race only count as the first criterion', () => {
    expect(matches([CreatureType.RACIAL_TYPE, 7])).toBe(true);
    expect(matches([CreatureType.RACIAL_TYPE, 8])).toBe(false);
    expect(matches([CreatureType.PLAYER_CHAR, 0], [CreatureType.RACIAL_TYPE, 7])).toBe(false);
  });

  it('reputation needs no line of sight', () => {
    expect(matches([CreatureType.REPUTATION, ReputationType.NEUTRAL])).toBe(true);
    mockReputation.value = 10;
    expect(matches([CreatureType.REPUTATION, ReputationType.ENEMY])).toBe(true);
    mockReputation.value = 90;
    expect(matches([CreatureType.REPUTATION, ReputationType.FRIEND])).toBe(true);
    expect(matches([CreatureType.REPUTATION, ReputationType.NEUTRAL])).toBe(false);
  });

  it('a creature never noticed is neither seen nor heard', () => {
    expect(matches([CreatureType.PERCEPTION, 1])).toBe(true);
    expect(matches([CreatureType.PERCEPTION, 6])).toBe(true);
    expect(matches([CreatureType.PERCEPTION, 7])).toBe(false);
    source.perceptionList = [{ object: droid, data: 1 }];
    expect(matches([CreatureType.PERCEPTION, 7])).toBe(true);
    expect(matches([CreatureType.PERCEPTION, 3])).toBe(true);
    expect(matches([CreatureType.PERCEPTION, 0])).toBe(false);
  });

  it('"is alive" keeps an earlier match and finds nobody on its own', () => {
    expect(matches([CreatureType.IS_ALIVE, 1])).toBe(false);
    expect(matches([CreatureType.RACIAL_TYPE, 5], [CreatureType.IS_ALIVE, 1])).toBe(true);
  });

  it('all criteria must hold, unused ones are skipped, none finds nobody', () => {
    expect(matches([CreatureType.RACIAL_TYPE, 5], [CreatureType.CLASS, 0], [CreatureType.PLAYER_CHAR, 1])).toBe(false);
    expect(matches([-1, -1], [CreatureType.RACIAL_TYPE, 5])).toBe(true);
    expect(matches([CreatureType.RACIAL_TYPE, 5], [0xffffffff, 0xffffffff])).toBe(true);
    expect(matches([-1, -1], [-1, -1], [-1, -1])).toBe(false);
  });

  it('the dead never match', () => {
    expect(matchesNearestCriteria({ ...droid, isDead: () => true }, source, [[CreatureType.RACIAL_TYPE, 5]])).toBe(false);
  });
});
