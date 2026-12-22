/**
 * GeneratePlayerTemplate — combat-test PC UTC shape.
 * @jest-environment node
 */
import { describe, expect, test, beforeEach, jest } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { CombatFeatType } from '@core/enums/combat/CombatFeatType';

jest.mock('@engine/runtime/GameState', () => {
  const appearances: any[] = [];
  appearances[177] = { normalhead: 5 };
  appearances[134] = { normalhead: 5 };
  // feat.2da rows: melee proficiency granted at 1, a granted feat past level
  // 20, and a feat only on the selectable list.
  const feats: any[] = [];
  feats[44] = { constant: 'FEAT_WEAPON_PROFICIENCY_MELEE_WEAPONS', jgd_list: '3', jgd_granted: '1' };
  feats[300] = { constant: 'FEAT_LATE', jgd_list: '3', jgd_granted: '25' };
  feats[301] = { constant: 'FEAT_PICK', jgd_list: '1', jgd_granted: '1' };
  return {
    GameState: {
      GameKey: 'KOTOR',
      GameObjectManager: { GetNextPlayerId: () => 0x7fffffff },
      SWRuleSet: {
        creatureAppearances: appearances,
        feats,
        classes: { 3: <any>{
          id: 3, label: 'JediGuardian', featstable: 'JGD',
          savingThrows: [] as any[], attackBonuses: [] as any[], featGainPoints: [] as any[], featGainBonuses: [] as any[], spellGainPoints: [] as any[], acbonuses: [] as any[],
        } },
        spells: [
          { id: 4, label: 'FORCE_PUSH' },
          { id: 9, label: 'FORCE_LIGHTNING' },
          { id: 21, label: 'FORCE_HEAL' },
        ],
        expTable: {
          expList: Array.from({ length: 21 }, (_: unknown, i: number) => i * 10000),
        },
      },
    },
  };
});

jest.mock('@engine/module/creature/Creature', () => ({
  Creature: class {},
  createDefaultPartyFollowInfo: () => ({}),
}));
jest.mock('@engine/module/PlayerCharacter', () => ({ PlayerCharacter: class {} }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => false }));
jest.mock('@engine/loaders', () => ({ ResourceLoader: {} }));
jest.mock('@core/filesystem/GameFileSystem', () => ({ GameFileSystem: {} }));
jest.mock('@engine/save/CurrentGame', () => ({ CurrentGame: {} }));
jest.mock('@engine/pathfinding/PartyFollowPath', () => ({ partyFollowPath: () => {} }));
jest.mock('@engine/pathfinding/openWalkLocation', () => ({ findOpenWalkLocation: (): null => null }));
jest.mock('@engine/combat/attackRange', () => ({ getPathPersonalSpace: () => 0.5 }));

import { GameState } from '@engine/runtime/GameState';
import { PartyManager } from '@engine/managers/PartyManager';

describe('PartyManager.GeneratePlayerTemplate', () => {
  beforeEach(() => {
    (GameState as any).GameKey = GameEngineType.KOTOR;
    PartyManager.PlayerTemplate = undefined as any;
  });

  test('builds a Guardian L20 combat-test UTC with fixed types and feats', () => {
    const tpl = PartyManager.GeneratePlayerTemplate();
    const root = tpl.RootNode;

    expect(root.getFieldByLabel('Race').getType()).toBe(GFFDataType.BYTE);
    expect(root.getFieldByLabel('Race').getValue()).toBe(6);
    expect(root.getFieldByLabel('IsPC').getType()).toBe(GFFDataType.BYTE);
    expect(root.getFieldByLabel('HitPoints').getType()).toBe(GFFDataType.SHORT);
    expect(root.getFieldByLabel('HitPoints').getValue()).toBe(280);
    expect(root.getFieldByLabel('CurrentHitPoints').getValue()).toBe(280);
    expect(root.getFieldByLabel('MaxHitPoints').getValue()).toBe(280);
    expect(root.getFieldByLabel('ForcePoints').getValue()).toBe(200);
    expect(root.getFieldByLabel('CurrentForce').getValue()).toBe(200);
    expect(root.getFieldByLabel('Str').getValue()).toBe(18);
    expect(root.getFieldByLabel('Dex').getValue()).toBe(18);
    expect(root.getFieldByLabel('NaturalAC').getValue()).toBe(5);
    expect(root.getFieldByLabel('Gender').getValue()).toBe(0);
    expect(root.getFieldByLabel('Appearance_Head').getValue()).toBe(5);
    expect(root.getFieldByLabel('Appearance_Type').getValue()).toBe(177);
    expect(root.getFieldByLabel('Experience').getValue()).toBe(190000);

    const classStructs = root.getFieldByLabel('ClassList').getChildStructs();
    expect(classStructs).toHaveLength(1);
    expect(classStructs[0].getFieldByLabel('Class').getValue()).toBe(3);
    expect(classStructs[0].getFieldByLabel('ClassLevel').getValue()).toBe(20);
    expect(classStructs[0].hasField('SpellsPerDayList')).toBe(true);
    const known = classStructs[0].getFieldByLabel('KnownList0').getChildStructs();
    const knownIds = known.map((s) => s.getFieldByLabel('Spell').getValue());
    expect(knownIds).toEqual(expect.arrayContaining([4, 9, 21]));

    const feats = root.getFieldByLabel('FeatList').getChildStructs();
    expect(feats.length).toBeGreaterThan(0);
    const featIds = feats.map((s) => s.getFieldByLabel('Feat').getValue());
    expect(featIds).toContain(CombatFeatType.WEAPON_PROF_LIGHTSABER);
    expect(featIds).toContain(CombatFeatType.MASTER_FLURRY);
    expect(featIds).toContain(CombatFeatType.FORCE_JUMP_MASTERY);
    // Class-granted feats come along (the short sword needs melee proficiency).
    expect(featIds).toContain(44);
    expect(featIds).not.toContain(300);
    expect(featIds).not.toContain(301);
    expect(new Set(featIds).size).toBe(featIds.length);

    const skills = root.getFieldByLabel('SkillList').getChildStructs();
    expect(skills).toHaveLength(8);
    expect(skills[0].getFieldByLabel('Rank').getType()).toBe(GFFDataType.BYTE);
    expect(skills[0].getFieldByLabel('Rank').getValue()).toBe(20);
    expect(skills[3].getFieldByLabel('Rank').getValue()).toBe(20);
    expect(skills[7].getFieldByLabel('Rank').getValue()).toBe(20);

    const equip = root.getFieldByLabel('Equip_ItemList').getChildStructs();
    expect(equip).toHaveLength(2);
  });

  test('uses TSL appearance and name when GameKey is TSL', () => {
    (GameState as any).GameKey = GameEngineType.TSL;
    const tpl = PartyManager.GeneratePlayerTemplate();
    expect(tpl.RootNode.getFieldByLabel('Appearance_Type').getValue()).toBe(134);
    expect(tpl.RootNode.getFieldByLabel('PortraitId').getValue()).toBe(10);
  });
});
