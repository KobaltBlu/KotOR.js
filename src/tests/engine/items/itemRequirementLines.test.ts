import '@engine/module';
import { afterEach, beforeEach, describe, expect, test } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';
import { Item } from '@engine/module/Item';
import { GameState } from '@engine/runtime/GameState';

const TLK: Record<number, string> = {
  1: 'Female', 2: 'Zabrak', 3: 'Atton',
  117597: 'Attributes Required', 117593: 'Minimum Constitution', 38536: 'Feats Required',
  47995: 'Gender Required', 48013: 'Race Required', 48026: 'Useable By', 130590: 'Cannot Equip', 102045: 'Bao-Dur',
  114160: ' when unarmed', 31385: 'Damage', 38566: 'Attack Bonus', 38571: 'Critical Threat', 38552: 'Physical', 38553: 'Universal',
  32172: 'none',
};

const row = (values: Record<number, Record<string, unknown>>) => ({ rows: values });

describe('what an item asks of its wearer', () => {
  const state = GameState as any;
  let saved: any;
  let influence: number;

  beforeEach(() => {
    saved = { tlk: state.TLKManager, tables: state.TwoDAManager, rules: state.SWRuleSet, key: state.GameKey, party: state.PartyManager };
    influence = -1;
    state.GameKey = GameEngineType.TSL;
    state.PartyManager = { Player: { getName: () => 'Meetra' }, getInfluence: (npc: number) => (npc === 1 ? influence : -1) };
    state.TLKManager = { GetStringById: (id: number) => ({ Value: TLK[id] ?? '' }) };
    state.TwoDAManager = { datatables: new Map<string, any>([
      ['iprp_attribcost', row({ 11: { name: 9, value: 12 } })],
      ['gender', row({ 1: { name: 1 } })],
      ['subrace', row({ 3: { name: 2 } })],
      ['iprp_pc', row({ 0: { name: '****' }, 2: { name: 3 } })],
    ]) };
    const def = (sub: string) => ({ name: -1, subtyperesref: sub, costtableresref: -1, param1resref: -1, hasSubType: () => true });
    state.SWRuleSet = { costTables: {}, itemPropsDef: { 60: def('Gender'), 61: def('Subrace'), 62: def('IPRP_PC'), 69: def('IPRP_ABILITIES') } };
  });

  afterEach(() => {
    state.TLKManager = saved.tlk; state.TwoDAManager = saved.tables; state.SWRuleSet = saved.rules;
    state.GameKey = saved.key; state.PartyManager = saved.party;
  });

  const text = (props: [id: number, sub: number, cost?: number][], over: Record<string, unknown> = {}, base: Record<string, unknown> = {}) =>
    (Object.assign(Object.create(Item.prototype), {
      baseItem: { itemType: 1, weaponType: 0, ...base }, baseItemId: 85, upgrades: 0, stackSize: 1, getDescription: () => 'END',
      properties: props.map(([propertyName, subType, costValue = 0]) => ({ propertyName, subType, costValue, param1Value: 255, upgradeType: 255, useable: 1, isUseable: () => true })),
    }, over) as Item).getPropertyDescription();

  test('names the lowest score, gender, race and characters, in that order', () => {
    const shown = text([
      [ModuleItemProperty.UseLimitationCharacter, 2], [ModuleItemProperty.UseLimitationCharacter, 0],
      [ModuleItemProperty.UseLimitationSubrace, 3], [ModuleItemProperty.UseLimitationGender, 1],
      [ModuleItemProperty.UseLimitationAttribute, 2, 11],
    ]);
    expect(shown).toContain(
      'Attributes Required:\nMinimum Constitution: 12\n\nGender Required:\nFemale\n\nRace Required:\nZabrak\n\nUseable By:\nAtton\nMeetra\n\n');
  });

  test('the first game shows none of them', () => {
    state.GameKey = GameEngineType.KOTOR;
    influence = 50;
    const shown = text([[ModuleItemProperty.UseLimitationAttribute, 2, 11], [ModuleItemProperty.UseLimitationGender, 1]], { baseItemId: 35 });
    expect(shown).not.toMatch(/Required|Cannot Equip/);
  });

  test('robes rule out Bao-Dur once he has joined', () => {
    expect(text([], { baseItemId: 35 })).not.toContain('Cannot Equip');
    influence = 50;
    expect(text([], { baseItemId: 35 })).toContain('Cannot Equip:\nBao-Dur\n\n');
    expect(text([], { baseItemId: 85 })).not.toContain('Cannot Equip');
  });

  test('gauntlets show what they add to bare-handed blows', () => {
    const shown = text([[ModuleItemProperty.Enhancement, 0, 3]], { baseItemId: 45 });
    expect(shown).toContain('Damage: Physical +3\n\n');
    expect(shown).toContain('Attack Bonus: +3 when unarmed\n');
    expect(shown).not.toContain('Critical Threat');
    expect(text([], { baseItemId: 45 })).not.toContain('Damage');
  });

  test('rockets show only their text', () => {
    expect(text([[ModuleItemProperty.UseLimitationGender, 1]], {}, { itemType: 0x31 })).toBe('END');
  });
});
