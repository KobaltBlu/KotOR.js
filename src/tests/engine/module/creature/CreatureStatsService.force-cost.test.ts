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
