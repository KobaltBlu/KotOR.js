import '@engine/module';
import { afterEach, beforeEach, describe, expect, test } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';
import { Item } from '@engine/module/Item';
import { GameState } from '@engine/runtime/GameState';

const TLK: Record<number, string> = {
  1: 'On Hit Name', 2: 'Stun', 3: 'Attribute Damage', 4: 'Strength', 5: 'DC 14', 6: 'Mild Poison', 7: 'Item Poison',
  8: 'Immunity', 9: 'Fear', 10: 'Will', 11: '2', 12: 'Penalty -3', 13: '+4', 14: 'Stealth', 15: 'Restriction',
  16: 'Regeneration', 17: 'Blaster Bolt Deflection: Increase', 18: 'Knockdown', 19: '-3', 20: 'Jedi',
  38583: 'On Hit', 38574: 'chance', 47878: 'seconds', 49135: 'DC', 48756: 'DC2', 783: 'Single Use', 41899: 'Uses',
  41900: 'unlimited', 41935: 'Saves', 41936: 'Skills', 41934: 'Restricted to', 32172: 'none',
};

const row = (values: Record<number, Record<string, unknown>>) => ({ rows: values });

describe('item description property lines', () => {
  const state = GameState as any;
  let saved: any;

  beforeEach(() => {
    saved = { tlk: state.TLKManager, tables: state.TwoDAManager, rules: state.SWRuleSet, key: state.GameKey };
    state.GameKey = GameEngineType.KOTOR;
    state.TLKManager = { GetStringById: (id: number) => ({ Value: TLK[id] ?? '' }) };
    state.TwoDAManager = { datatables: new Map<string, any>([
      ['iprp_onhit', row({ 1: { name: 2, param1resref: 1 }, 6: { name: 3, param1resref: 2 }, 7: { name: 7, param1resref: 10 }, 11: { name: 18, param1resref: '****' } })],
      ['iprp_paramtable', row({ 1: { name: 918, tableresref: 'IPRP_ONHITDUR' }, 2: { name: 919, tableresref: 'IPRP_ABILITIES' }, 10: { name: 924, tableresref: 'POISON' } })],
      ['iprp_onhitdur', row({ 0: { name: 5, effectchance: 25, durationrounds: 2 } })],
      ['iprp_onhitdc', row({ 1: { name: 5, value: 14 } })],
      ['iprp_abilities', row({ 0: { name: 4 } })],
      ['poison', row({ 0: { name: 6, dc_save: 15 } })],
      ['iprp_immunity', row({ 0: { name: 9 }, 1: { name: 2 } })],
      ['iprp_savingthrow', row({ 0: { name: 10 } })],
      ['skills', row({ 0: { name: 14 } })],
      ['classes', row({ 0: { name: 20 } })],
      ['plain', row({ 2: { name: 11 }, 4: { name: 13 } })],
      ['penalty', row({ 3: { name: 12 } })],
    ]) };
    const def = (name: number, sub = '', cost = -1) => ({ name, subtyperesref: sub, costtableresref: cost, param1resref: -1, hasSubType: () => !!sub });
    state.SWRuleSet = {
      costTables: { 0: { name: 'iprp_onhitdc' }, 1: { name: 'plain' }, 2: { name: 'penalty' } },
      itemPropsDef: {
        [ModuleItemProperty.OnHit]: def(1, 'iprp_onhit', 0),
        [ModuleItemProperty.Immunity]: def(8, 'iprp_immunity'),
        [ModuleItemProperty.ImprovedSavingThrowsSpecific]: def(1, 'iprp_savingthrow', 1),
        [ModuleItemProperty.ReducedSpecificSavingThrow]: def(1, 'iprp_savingthrow', 2),
        [ModuleItemProperty.Skill]: def(1, 'skills', 1),
        [ModuleItemProperty.DecreasedSkill]: def(1, 'skills', 2),
        [ModuleItemProperty.UseLimitationClass]: def(15, 'classes'),
        [ModuleItemProperty.UseLimitationRacial]: def(15, 'classes'),
        [ModuleItemProperty.Regeneration]: def(16, '', 1),
        [ModuleItemProperty.Blaster_Bolt_Deflect_Increase]: def(17, '', 1),
        [ModuleItemProperty.Blaster_Bolt_Defect_Decrease]: def(17, '', 2),
      },
    };
  });

  afterEach(() => {
    state.TLKManager = saved.tlk; state.TwoDAManager = saved.tables; state.SWRuleSet = saved.rules; state.GameKey = saved.key;
  });

  type Prop = [id: number, sub: number, cost: number, param?: number, upgrade?: number];
  const describeItem = (props: Prop[], over: Record<string, unknown> = {}) => {
    const item = Object.assign(Object.create(Item.prototype), {
      baseItem: { itemType: 1, weaponType: 1, itemClass: 'w', modelType: 0 }, upgrades: 0, charges: 7, maxCharges: 10, stackSize: 1,
      getDescription: () => 'END',
      properties: props.map(([propertyName, subType, costValue, param1Value = 255, upgradeType = 255]) => ({
        propertyName, subType, costValue, param1Value, upgradeType, useable: 1, isUseable: () => true,
      })),
    }, over) as Item;
    return item.getPropertyDescription().split('\n\n').map((line) => line.trim()).filter((line) => line && line !== 'END');
  };
  const lines = (props: Prop[], over?: Record<string, unknown>) => {
    const plain = new Set(describeItem([], over));
    return describeItem(props, over).filter((line) => !plain.has(line));
  };

  test('on-hit effects name chance, seconds and DC, or what they drain', () => {
    expect(lines([[ModuleItemProperty.OnHit, 1, 1, 0]])).toEqual(['On Hit: Stun 25% chance, 6 seconds, DC 14']);
    expect(lines([[ModuleItemProperty.OnHit, 6, 1, 0]])).toEqual(['On Hit: Attribute Damage Strength DC 14']);
    expect(lines([[ModuleItemProperty.OnHit, 7, 1, 0]])).toEqual(['On Hit: Mild Poison DC 15']);
    expect(lines([[ModuleItemProperty.OnHit, 11, 1]])).toEqual([]);
    state.GameKey = GameEngineType.TSL;
    expect(lines([[ModuleItemProperty.OnHit, 11, 1]])).toEqual(['On Hit: Knockdown DC2 14']);
  });

  test('used items show how many uses are left', () => {
    const cast = (cost: number) => lines([[ModuleItemProperty.CastSpell, 0, cost]]);
    expect(cast(1)).toEqual(['Single Use']);
    expect(cast(2)).toEqual(['Uses: 1/2']);
    expect(cast(6)).toEqual(['Uses: 7/10']);
    expect(cast(13)).toEqual(['Uses: unlimited']);
  });

  test('immunities, saves and skills share a line each', () => {
    expect(lines([
      [ModuleItemProperty.Immunity, 0, 0], [ModuleItemProperty.Skill, 0, 2], [ModuleItemProperty.ImprovedSavingThrowsSpecific, 0, 2],
      [ModuleItemProperty.Immunity, 1, 0], [ModuleItemProperty.ReducedSpecificSavingThrow, 0, 3], [ModuleItemProperty.Skill, 0, 4],
      [ModuleItemProperty.DecreasedSkill, 0, 3],
    ])).toEqual(['Immunity: Fear, Stun', 'Saves: Will +2, Will -3', 'Skills: Stealth +4, Stealth -3']);
  });

  test('restrictions, regeneration, hidden kinds and unfitted upgrades', () => {
    expect(lines([
      [ModuleItemProperty.UseLimitationClass, 0, 0], [ModuleItemProperty.UseLimitationRacial, 0, 0],
      [ModuleItemProperty.Regeneration, 0, 2], [ModuleItemProperty.Regeneration, 0, 4, 255, 3],
    ])).toEqual(['Restricted to: Jedi', 'Regeneration: 2']);
  });

  test('blaster deflection is a line each in K1 and one total in TSL', () => {
    const props: Prop[] = [[ModuleItemProperty.Blaster_Bolt_Deflect_Increase, 0, 5], [ModuleItemProperty.Blaster_Bolt_Defect_Decrease, 0, 3]];
    expect(lines(props)).toEqual(['Blaster Bolt Deflection: +5', 'Blaster Bolt Deflection:  -3']);
    state.GameKey = GameEngineType.TSL;
    expect(lines(props)).toEqual(['Blaster Bolt Deflection:  +2']);
  });

  test('robes and armour take their icon from the texture, other items from the model', () => {
    const icon = (modelType: number) => (Object.assign(Object.create(Item.prototype), {
      baseItem: { itemClass: 'a_Class4', modelType }, modelVariation: 3, textureVariation: 2,
    }) as Item).getIcon();
    expect([icon(1), icon(0)]).toEqual(['ia_Class4_002', 'ia_Class4_003']);
  });
});
