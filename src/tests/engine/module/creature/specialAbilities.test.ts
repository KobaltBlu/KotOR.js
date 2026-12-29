/**
 * Special abilities, item powers and what GetCreatureHasTalent answers.
 *
 * kas_m24aa: katarns carry their slam attack as a special ability, one use
 * per entry.
 * @jest-environment node
 */
import { afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: { SWRuleSet: { spells: [] as any[] } } }));

import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';
import { GameState } from '@engine/runtime/GameState';
import { CreatureStatsService } from '@engine/module/creature/CreatureStatsService';
import { SPECIAL_ABILITY_CLASS } from '@engine/module/creature/specialAbilities';
import { TalentSpell } from '@engine/talents/TalentSpell';
import { createTestRuntimeContext } from '@engine/runtime/context';

const SLAM = 83, SONIC = 131, GRENADE = 87, PUSH = 23;
const spell = (id: number, category: number, maxCR = 1, over: any = {}) =>
  Object.assign(new TalentSpell(id, false), { category, maxCR, forcepoints: 10, exclusion: 0 }, over);
const ability = (id: number, level = 0) => ({ spell: id, spellFlags: 1, spellCasterLevel: level });
const itemWith = (id: number, over: any = {}) => ({
  baseItem: { equipableSlots: 0 }, upgrades: 0, charges: 0,
  properties: [{ is: (p: number) => p === ModuleItemProperty.CastSpell, subType: id, upgradeType: -1, useable: 1 }],
  ...over,
});

function creature(over: any = {}){
  const host: any = {
    feats: [], skills: [], effects: [], equipment: {}, inventory: [], specialAbilities: [],
    classes: [{ id: 0, getSpells: (): any[] => [] }],
    getFP: () => 20,
    getHP: () => 10,
    getAdjustedForcePointCost: (s: any) => s.forcepoints,
    isDead: () => false,
    getFeatRemainingUses: () => 0,
    ...over,
  };
  const stats = new CreatureStatsService(host, createTestRuntimeContext());
  host.getSpell = (id: number) => stats.getSpell(id);
  host.getSkillRank = (id: number) => host.skills[id]?.rank ?? 0;
  return { host, stats };
}
const powersFirst = () => jest.spyOn(Math, 'random').mockReturnValue(0);

describe('creature special abilities', () => {
  beforeAll(() => {
    const spells: any = (GameState as any).SWRuleSet.spells;
    spells[SLAM] = spell(SLAM, 0x1304, 6);
    spells[SONIC] = spell(SONIC, 0x1304, 9);
    spells[GRENADE] = spell(GRENADE, 0x1304, 3);
    spells[PUSH] = spell(PUSH, 0x1304, 1);
  });
  afterEach(() => jest.restoreAllMocks());

  it('each entry works once, and brings its own caster level', () => {
    const { host, stats } = creature({ specialAbilities: [ability(SLAM, 7), ability(SLAM, 9)] });
    expect(stats.getSpellClassIndex(SLAM)).toBe(SPECIAL_ABILITY_CLASS);
    expect(stats.spendSpecialAbility(SLAM)).toBe(true);
    expect(host.abilityCasterLevel).toBe(7);
    expect(stats.spendSpecialAbility(SLAM)).toBe(true);
    expect(host.abilityCasterLevel).toBe(9);
    expect(stats.spendSpecialAbility(SLAM)).toBe(false);
    expect(stats.getSpellClassIndex(SLAM)).toBe(0);
  });

  it('are offered as talents until they are used up', () => {
    powersFirst();
    const { stats } = creature({ specialAbilities: [ability(SLAM)] });
    expect(stats.getRandomTalent(0x1304)).toMatchObject({ id: SLAM });
    stats.spendSpecialAbility(SLAM);
    expect(stats.getRandomTalent(0x1304)).toBeUndefined();
  });

  it('come before known powers, the highest rated first when the best is asked for', () => {
    powersFirst();
    const { stats } = creature({
      specialAbilities: [ability(SLAM), ability(SONIC)],
      classes: [{ id: 0, getSpells: () => [(GameState as any).SWRuleSet.spells[PUSH]] }],
    });
    expect(stats.getTalentBest(0x1304, 20)).toMatchObject({ id: SONIC });
    expect(stats.getTalentBest(0x1304, 20, 0, 0, SONIC)).toMatchObject({ id: SLAM });
  });

  it('powers of worn and carried items are offered too', () => {
    powersFirst();
    expect(creature({ inventory: [itemWith(GRENADE)] }).stats.getRandomTalent(0x1304)).toMatchObject({ id: GRENADE });
    expect(creature({ equipment: { BELT: itemWith(GRENADE) } }).stats.getRandomTalent(0x1304)).toMatchObject({ id: GRENADE });
    const vest = itemWith(GRENADE, { baseItem: { equipableSlots: 2 } });
    expect(creature({ inventory: [vest] }).stats.getRandomTalent(0x1304)).toBeUndefined();
  });
});

describe('CreatureStatsService.hasTalent', () => {
  const power = (id: number) => ({ id, objectType: 0x03 }) as any;
  const skill = (id: number) => ({ id, objectType: 0x09 }) as any;

  it('counts special abilities and items, but not for a creature with only a Jedi class', () => {
    const gear = { specialAbilities: [ability(SLAM)], inventory: [itemWith(GRENADE)] };
    const soldier = creature(gear).stats;
    expect([SLAM, GRENADE, PUSH].map((id) => soldier.hasTalent(power(id)))).toEqual([true, true, false]);
    const jedi = creature({ ...gear, classes: [{ id: 3, getSpells: () => [spell(PUSH, 0)] }] }).stats;
    expect([SLAM, GRENADE, PUSH].map((id) => jedi.hasTalent(power(id)))).toEqual([false, false, true]);
  });

  it('is false for the dead and for powers the AI state rules out', () => {
    const gear = { specialAbilities: [ability(SLAM)] };
    expect(creature({ ...gear, isDead: () => true }).stats.hasTalent(power(SLAM))).toBe(false);
    expect(creature({ ...gear, aiStateMask: 0 }).stats.hasTalent(power(SLAM))).toBe(false);
  });

  it('counts a skill anyone can use untrained', () => {
    const untrained = { rank: 0, isUntrained: () => true, canAllClassesUse: () => true };
    const trained = { rank: 0, isUntrained: () => false, canAllClassesUse: () => true };
    const { stats } = creature({ skills: [untrained, trained] });
    expect(stats.hasTalent(skill(0))).toBe(true);
    expect(stats.hasTalent(skill(1))).toBe(false);
  });
});

describe('CreatureStatsService.canLevelUp', () => {
  it('waits until a fallen creature is back up', () => {
    const { host } = creature({ getTotalClassLevel: () => 1, getXP: () => 5000 });
    const stats = new CreatureStatsService(host, createTestRuntimeContext({
      getSWRuleSet: () => ({ expTable: { expList: [0, 1000, 3000] } }),
    } as any));
    expect(stats.canLevelUp()).toBe(true);
    host.isDead = () => true;
    expect(stats.canLevelUp()).toBe(false);
  });
});
