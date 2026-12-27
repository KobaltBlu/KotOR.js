/**
 * @jest-environment node
 *
 * Who may use or wear an item: TSL's own limits and how both games read
 * alignment limits.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';

const addStrRef = jest.fn();
jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    TwoDAManager: { datatables: new Map([['iprp_pc', { rows: [{}, { expectedtag: 'Kreia' }] }]]) },
    FeedbackMessageManager: { AddStrRef: (id: number) => addStrRef(id) },
  },
}));

import { GameState } from '@engine/runtime/GameState';
import { canUseItemForMenu, reportEquipRefusal } from '@engine/menu/actionMenuUsable';

const ALIGN = 43, RACE = 45, GENDER = 60, SUBRACE = 61, CHARACTER = 62, ABILITY = 69;

function item(limits: [number, number, number?][], baseItemId = 0): any {
  return {
    baseItemId,
    baseItem: { equipableSlots: 2, droidOrHuman: 0, denySubrace: 0, requiredFeat0: -1, requiredFeat1: -1, requiredFeat2: -1, requiredFeat3: -1, requiredFeat4: -1 },
    properties: limits.map(([propertyName, subType, value]) => ({
      propertyName, subType, isUseable: () => true, getCostTableRow: () => ({ value: String(value ?? 0) }),
    })),
  };
}

function creature(over: any = {}): any {
  return {
    race: 6, subraceIndex: 0, goodEvil: 50, classes: [], isPC: 0, tag: 'someone',
    str: 10, dex: 10, con: 10, wis: 10, cha: 10, gender: 0,
    getHasFeat: () => false, getGender(){ return this.gender; }, isPartyMember: () => true,
    ...over,
  };
}

const allowed = (limits: [number, number, number?][], over: any = {}, base = 0) =>
  canUseItemForMenu(creature(over), item(limits, base));

beforeEach(() => { (GameState as any).GameKey = GameEngineType.TSL; addStrRef.mockClear(); });

describe('alignment limits', () => {
  it('pass in TSL when any one of them matches', () => {
    expect(allowed([[ALIGN, 2], [ALIGN, 1]], { goodEvil: 50 })).toBe(true);
    expect(allowed([[ALIGN, 2], [ALIGN, 1]], { goodEvil: 80 })).toBe(true);
    expect(allowed([[ALIGN, 2], [ALIGN, 1]], { goodEvil: 20 })).toBe(false);
  });

  it('must all match in K1', () => {
    (GameState as any).GameKey = GameEngineType.KOTOR;
    expect(allowed([[ALIGN, 2]], { goodEvil: 80 })).toBe(true);
    expect(allowed([[ALIGN, 2], [ALIGN, 1]], { goodEvil: 80 })).toBe(false);
  });

  it('read the alignment itself in TSL', () => {
    const at = (row: number) => [0, 40, 41, 59, 60, 100].filter((goodEvil) => allowed([[ALIGN, row]], { goodEvil }));
    expect(at(0)).toEqual([0, 40, 41, 59, 60, 100]);
    expect(at(1)).toEqual([41, 59]);
    expect(at(2)).toEqual([60, 100]);
    expect(at(3)).toEqual([0, 40]);
    expect(at(4)).toEqual([0]);
    expect(at(5)).toEqual([100]);
  });
});

describe('TSL limits', () => {
  it('ask for an ability score', () => {
    expect(allowed([[ABILITY, 2, 12]], { con: 11 })).toBe(false);
    expect(allowed([[ABILITY, 2, 12]], { con: 12 })).toBe(true);
    // an Intelligence limit looks at Constitution
    expect(allowed([[ABILITY, 3, 12]], { con: 12, int: 8 })).toBe(true);
  });

  it('name one character, or the player', () => {
    expect(allowed([[CHARACTER, 1]], { tag: 'kreia' })).toBe(true);
    expect(allowed([[CHARACTER, 1]], { tag: 'atton' })).toBe(false);
    expect(allowed([[CHARACTER, 0]], { isPC: 1 })).toBe(true);
    expect(allowed([[CHARACTER, 0]], { tag: 'kreia' })).toBe(false);
    expect(allowed([[CHARACTER, 0], [CHARACTER, 1]], { tag: 'kreia' })).toBe(true);
  });

  it('name a gender', () => {
    expect(allowed([[GENDER, 1]], { gender: 1 })).toBe(true);
    expect(allowed([[GENDER, 1]], { gender: 0 })).toBe(false);
    expect(allowed([[GENDER, 1]], { gender: 2 })).toBe(true);
  });

  it('name a subrace, beside races and never for droids', () => {
    expect(allowed([[SUBRACE, 1]], { subraceIndex: 1 })).toBe(true);
    expect(allowed([[SUBRACE, 1]], { subraceIndex: 0 })).toBe(false);
    expect(allowed([[SUBRACE, 1]], { subraceIndex: 1, race: 5 })).toBe(false);
    expect(allowed([[SUBRACE, 1], [RACE, 6]], { subraceIndex: 0 })).toBe(true);
  });

  it('keep robes and light suits off Bao-Dur', () => {
    expect(allowed([], { tag: 'BaoDur' }, 0x23)).toBe(false);
    expect(allowed([], { tag: 'BaoDur' }, 0x26)).toBe(true);
    expect(allowed([], { tag: 'atton' }, 0x23)).toBe(true);
  });

  it('do nothing in K1', () => {
    (GameState as any).GameKey = GameEngineType.KOTOR;
    expect(allowed([[ABILITY, 2, 12], [CHARACTER, 1], [GENDER, 1], [SUBRACE, 1]])).toBe(true);
  });
});

describe('reportEquipRefusal', () => {
  it('says why, to party members only', () => {
    reportEquipRefusal(creature(), item([[ABILITY, 2, 12]]));
    expect(addStrRef.mock.calls).toEqual([[117590]]);
    addStrRef.mockClear();
    reportEquipRefusal(creature({ isPartyMember: () => false }), item([[ABILITY, 2, 12]]));
    reportEquipRefusal(creature(), item([[CHARACTER, 1]]));
    reportEquipRefusal(creature(), { ...item([[ABILITY, 2, 12]]), nonEquippable: true });
    expect(addStrRef).not.toHaveBeenCalled();
  });
});
