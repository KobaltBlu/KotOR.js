/**
 * A Force power a creature knows through its class is only available while its
 * current Force points cover the cost (both games): GetCreatureHasTalent,
 * GetCreatureTalentBest / Random skip it, and a non-cheat cast is not queued.
 *
 * Darth Bandon (Manaan) kept casting Death Field and heals at 0 Force points
 * because none of these checks existed.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { CreatureStatsService } from '@engine/module/creature/CreatureStatsService';
import { TalentSpell } from '@engine/talents/TalentSpell';
import { createTestRuntimeContext } from '@engine/runtime/context';

function power(id: number, cost: number, category = 0x1101, maxCR = 1){
  const s = new TalentSpell(id, false);
  s.forcepoints = cost;
  s.category = category;
  s.maxCR = maxCR;
  return s;
}

function bandon(fp: number, spells: TalentSpell[], armband: TalentSpell[] = []){
  const host: any = {
    feats: [], skills: [], effects: [],
    classes: [{ getSpells: () => spells }],
    equipment: armband.length ? { RIGHTARMBAND: { getSpells: () => armband } } : {},
    getFP: () => fp,
    getAdjustedForcePointCost: (s: any) => s.forcepoints,
    getTalents(){ return [...spells]; },
  };
  const stats = new CreatureStatsService(host, createTestRuntimeContext());
  host.getSpell = (id: number) => stats.getSpell(id);
  return stats;
}

const heal = power(9, 30);
const deathField = power(53, 40, 0x1101, 2);

describe('Force power cost gates', () => {
  afterEach(() => jest.restoreAllMocks());

  it('a known power counts as a talent only with enough Force points', () => {
    expect(bandon(40, [heal, deathField]).hasTalent(deathField)).toBe(true);
    expect(bandon(39, [heal, deathField]).hasTalent(deathField)).toBe(false);
    expect(bandon(30, [heal, deathField]).hasTalent(heal)).toBe(true);
    expect(bandon(0, [heal, deathField]).hasTalent(heal)).toBe(false);
  });

  it('best and random picks skip powers the creature cannot pay for', () => {
    expect(bandon(35, [heal, deathField]).getTalentBest(0x1101, 5)).toMatchObject({ id: 9 });
    expect(bandon(10, [heal, deathField]).getTalentBest(0x1101, 5)).toBeUndefined();
    jest.spyOn(Math, 'random').mockReturnValue(0.1);
    expect(bandon(0, [heal, deathField]).getRandomTalent(0x1101)).toBeUndefined();
    expect(bandon(35, [heal, deathField]).getRandomTalent(0x1101)).toMatchObject({ id: 9 });
  });

  it('powers from an item are not limited by Force points', () => {
    const shield = power(99, 20);
    expect(bandon(0, [], [shield]).canAffordSpell(shield)).toBe(true);
  });

  it('non-cheat script casts and talent casts check the cost before queueing', () => {
    const defs = fs.readFileSync(srcPath('engine', 'nwscript', 'NWScriptDefK1.ts'), 'utf8');
    const gate = /if\(!bCheat && isCreature\(this\.caller\) && !\(this\.caller as Creature\)\.hasForcePointsFor\(new GameState\.TalentSpell\(args\[0\]\)\)\)\{\s*return;/g;
    expect(defs.match(gate)?.length).toBe(2);
    const talent = fs.readFileSync(srcPath('engine', 'talents', 'TalentSpell.ts'), 'utf8');
    expect(talent).toMatch(/useTalentOnObject\([^)]*\)\{\s*\/\/[^\n]*\n\s*if\(\(oCaster as any\)\?\.canAffordSpell && !\(oCaster as any\)\.canAffordSpell\(this\)\)\{\s*return;/);
  });
});

describe('Force points of a creature spawned from a template', () => {
  const { GameState } = jest.requireMock('@engine/runtime/GameState') as any;
  afterEach(() => { GameState.GameKey = undefined; });

  // Darth Bandon (g_bandon001): Jedi Guardian 15, Wis 16, Cha 14, 150/150 Force points.
  function spawned(feats: number[] = []){
    const host: any = {
      race: 6, forcePoints: 150, bonusForcePoints: 0, effects: [],
      classes: [{ id: 3, level: 15, isJedi: () => true, getSpells: (): any[] => [] }],
      getWIS: () => 16, getCHA: () => 14,
      getHasFeat: (id: number) => feats.includes(id),
    };
    const stats = new CreatureStatsService(host, createTestRuntimeContext());
    host.getTotalClassLevel = () => stats.getTotalClassLevel();
    return { host, stats };
  }

  it('K1 adds Wisdom and Charisma bonuses per level to the max and current pool', () => {
    const { host, stats } = spawned();
    stats.initTemplateForcePoints(150);
    expect(stats.getMaxFP()).toBe(225);
    expect(host.currentForce).toBe(225);
  });

  it('TSL adds only the Wisdom bonus', () => {
    GameState.GameKey = 'TSL';
    const { host, stats } = spawned();
    stats.initTemplateForcePoints(150);
    expect(stats.getMaxFP()).toBe(195);
    expect(host.currentForce).toBe(195);
  });

  it('feat 116 adds 40 to both; a stored maximum wins', () => {
    const { host, stats } = spawned([116]);
    stats.initTemplateForcePoints(150);
    expect(stats.getMaxFP()).toBe(265);
    expect(host.currentForce).toBe(265);
    host.maxForcePoints = 94;
    expect(stats.getMaxFP()).toBe(94);
  });

  it('non-Jedi and droids have no maximum, so gaining Force points stays a number', () => {
    const { host, stats } = spawned();
    host.classes = [{ id: 0, level: 15, isJedi: () => false, getSpells: (): any[] => [] }];
    expect(stats.getMaxFP()).toBe(0);
    host.currentForce = 5; host.getMaxFP = () => stats.getMaxFP(); host.getFP = () => stats.getFP();
    host.setFP = (n: number) => stats.setFP(n);
    stats.addFP(10);
    expect(host.currentForce).toBe(5);
  });
});
