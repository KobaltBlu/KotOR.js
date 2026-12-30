import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { abilityPointsOf, becomeLike, planLevels, readyForLevel, respecObstacle, takeLevels } from '@engine/multiplayer/respec/startOver';
import { differsByLevelsOnly } from '@engine/multiplayer/respec/companionStart';
import { giftsOf } from '@engine/multiplayer/respec/storyGifts';
import { GameState } from '@engine/runtime/GameState';

const raised = jest.fn((creature: any, _choices: unknown) => { creature.classes[creature.classes.length - 1].level++; });
jest.mock('@engine/multiplayer/orders/raiseLevel', () => ({ raiseLevel: (creature: unknown, choices: unknown) => raised(creature, choices) }));
jest.mock('@engine/talents', () => ({ TalentFeat: class { constructor(public id: number){} }, TalentSpell: class { constructor(public id: number){} } }));
jest.mock('@engine/combat/CreatureClass', () => ({ CreatureClass: class { level = 0; spells: unknown[] = []; constructor(public id: number){} } }));

const GRANTED = 5;
const cls = (id: number, level: number, spells: number[] = []) => ({
  id, level, spells: spells.map((s) => ({ id: s })), spellcaster: id > 2, forcedie: 0,
  featGainPoints: [1, 0, 1, 0], featGainBonuses: [] as number[], spellGainPoints: [2, 1, 1, 1],
  isJedi: () => id > 2, getFeatStatus: (feat: { id: number }) => feat.id === GRANTED ? 3 : 0,
});
const level = (changes: object = {}) => ({ classId: 1, attributeIndex: -1, skillRankChanges: [0, 0], feats: [] as number[], spellsAdded: [] as number[], ...changes });

const person = (changes: object = {}): any => {
  const creature: any = {
    classes: [cls(1, 4)], levelStats: [level({ skillRankChanges: [4, 0], feats: [GRANTED, 8] }), level(), level({ feats: [9] }), level({ attributeIndex: 0 })],
    str: 15, dex: 14, con: 14, int: 14, wis: 12, cha: 10, feats: [GRANTED, 8, 9].map((id) => ({ id })), skills: [{ rank: 4 }, { rank: 0 }],
    isDead: () => false, getTag: () => '', getMaxHP: () => 40, getMaxFP: () => 0, setHP: jest.fn(), setFP: jest.fn(), updateAlignmentMastery: jest.fn(),
    getHasFeat: (id: number) => creature.feats.some((f: any) => f.id === id),
    getHasSpell: (id: number) => creature.classes.some((c: any) => c.spells.some((s: any) => s.id === id)),
    ...changes,
  };
  return creature;
};

beforeEach(() => {
  raised.mockClear();
  const G = GameState as any;
  G.GameKey = GameEngineType.KOTOR;
  G.SWRuleSet = { feats: Object.fromEntries([GRANTED, 8, 9, 20].map((id) => [id, { id }])) };
});

describe('who can start over', () => {
  it('needs a second level and the history of all of them', () => {
    expect(respecObstacle(person())).toBe('');
    expect(respecObstacle(undefined)).not.toBe('');
    expect(respecObstacle(person({ classes: [cls(1, 1)], levelStats: [level()] }))).toMatch(/no levels/);
    expect(respecObstacle(person({ levelStats: [level()] }))).toMatch(/incomplete/);
  });
});

describe('ability points', () => {
  it('are the 30 of a new character, whatever levels added', () => {
    expect(abilityPointsOf(person())).toBe(30);
  });

  it('include what the story added', () => {
    // Fourteen in strength became sixteen without a level.
    expect(abilityPointsOf(person({ str: 17 }))).toBeGreaterThan(30);
  });
});

describe('the levels of a new build', () => {
  const jedi = () => person({ classes: [cls(1, 3), cls(3, 1)] });

  it('are split between the classes as before', () => {
    expect(planLevels(jedi(), 0, 4)).toEqual([{ id: 0, level: 3 }, { id: 4, level: 1 }]);
  });

  it('leave a Jedi a Jedi when no path or a wrong one is given', () => {
    expect(planLevels(jedi(), 0, -1)[1].id).toBe(3);
    expect(planLevels(jedi(), 0, 1)[1].id).toBe(3);
  });

  it('are taken one class after the other, no more and no fewer', () => {
    const plan = planLevels(jedi(), 0, 5);
    const choices = { ability: 0, skills: [] as number[], feats: [] as number[], powers: [] as number[] };
    const copy = person({ classes: [cls(0, 1)] });
    takeLevels(copy, plan, [choices, choices, choices]);
    expect(copy.classes.map((c: any) => [c.id, c.level])).toEqual([[0, 3], [5, 1]]);
    expect(readyForLevel(copy, plan)).toBe(false);
    expect(() => takeLevels(copy, plan, [choices])).toThrow('too many levels');
    expect(() => takeLevels(person({ classes: [cls(0, 1)] }), plan, [choices])).toThrow('missing');
  });
});

describe('gifts of the story', () => {
  it('are what neither a pick nor a class accounts for', () => {
    expect(giftsOf(person())).toEqual({ feats: [], powers: [], skills: [0, 0] });
    const gifted = person({ classes: [cls(3, 4, [30, 31])], skills: [{ rank: 6 }, { rank: 0 }] });
    gifted.feats.push({ id: 20 });
    gifted.levelStats[1].spellsAdded = [30];
    expect(giftsOf(gifted)).toEqual({ feats: [20], powers: [31], skills: [2, 0] });
  });
});

describe('taking over a build', () => {
  it('refills vitality and keeps the experience', () => {
    const creature = person({ experience: 6000 });
    becomeLike(creature, person({ str: 8, skills: [{ rank: 1 }, { rank: 3 }], hitPoints: 24, experience: 0 }));
    expect(creature).toMatchObject({ str: 8, hitPoints: 24, experience: 6000, skills: [{ rank: 1 }, { rank: 3 }] });
    expect(creature.setHP).toHaveBeenCalledWith(40);
  });
});

describe('a companion', () => {
  const start = () => person({ classes: [cls(1, 1)], str: 14, feats: [{ id: 8 }] });

  it('can start over when only levels changed them', () => {
    expect(differsByLevelsOnly(person(), start())).toBe(true);
  });

  it.each<[string, object]>([
    ['their abilities', { str: 17 }],
    ['their feats', { feats: [GRANTED, 8, 9, 20].map((id) => ({ id })) }],
    ['their class', { classes: [cls(2, 4)] }],
  ])('can\'t when the story changed %s', (_what, changes) => {
    expect(differsByLevelsOnly(person(changes), start())).toBe(false);
  });
});
