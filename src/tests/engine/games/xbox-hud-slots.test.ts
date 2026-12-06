import { ActionMenuPanel } from '@engine/menu/ActionMenuPanel';
import {
  K1_XBOX_SLOTS, TSL_XBOX_SLOTS, chosenFilledSlot, entryMatches, nextFilledSlot, resolveActiveSource,
  slotActionCount, slotSelectedAction, stepSlotAction, weaponSwapStrRef,
  TLK_SWITCH_WEAPON, TLK_SWITCH_WEAPONS, TLK_EQUIP_WEAPON, TLK_EQUIP_WEAPONS,
  TLK_UNEQUIP_WEAPON, TLK_UNEQUIP_WEAPONS, placeableUseStrRef, TLK_OPEN, TLK_USE, TLK_SEARCH,
} from '@engine/games/xbox-hud/xbox-hud-slots';

function panel(names: string[], keyed = false): ActionMenuPanel {
  const p = new ActionMenuPanel();
  names.forEach((name, i) => p.addAction((keyed ? { id: 100 + i, name } : { name }) as any));
  return p;
}

describe('xbox HUD slots', () => {
  it('puts every PC panel on the bar exactly once', () => {
    const key = (r: { isTarget: boolean; index: number }) => `${r.isTarget ? 't' : 's'}${r.index}`;
    expect(K1_XBOX_SLOTS).toHaveLength(6);
    expect([...new Set(K1_XBOX_SLOTS.flat().map(key))].sort()).toEqual(['s0', 's1', 's2', 's3', 't0', 't1', 't2']);
    expect(TSL_XBOX_SLOTS).toHaveLength(7);
    expect(TSL_XBOX_SLOTS.flat().map(key).sort()).toEqual(['s0', 's1', 's2', 's3', 's4', 's5', 't0', 't1', 't2']);
  });

  it('counts actions across a slot', () => {
    expect(slotActionCount([panel(['a', 'b']), panel([]), panel(['c'])])).toBe(3);
    expect(slotActionCount([undefined, panel([])])).toBe(0);
  });

  it('shows the first panel with actions when the remembered one is empty', () => {
    const panels = [panel([]), panel(['medpac'])];
    expect(resolveActiveSource(panels, 0)).toBe(1);
    expect(slotSelectedAction(panels, 0)).toEqual({ source: 1, action: { name: 'medpac' } });
    expect(resolveActiveSource([panel([])], 0)).toBe(-1);
  });

  it('runs on from one panel into the next and wraps back', () => {
    const panels = [panel(['a', 'b'], true), panel(['c'])];
    let active = 0;
    active = stepSlotAction(panels, active, 1);
    expect(slotSelectedAction(panels, active)!.action.name).toBe('b');
    active = stepSlotAction(panels, active, 1);
    expect(slotSelectedAction(panels, active)!.action.name).toBe('c');
    active = stepSlotAction(panels, active, 1);
    expect(slotSelectedAction(panels, active)!.action.name).toBe('a');
    active = stepSlotAction(panels, active, -1);
    expect(slotSelectedAction(panels, active)!.action.name).toBe('c');
    active = stepSlotAction(panels, active, -1);
    expect(slotSelectedAction(panels, active)!.action.name).toBe('b');
  });

  it('cycles inside a single panel', () => {
    const panels = [panel(['a', 'b']), panel([])];
    const active = stepSlotAction(panels, 0, -1);
    expect(active).toBe(0);
    expect(slotSelectedAction(panels, active)!.action.name).toBe('b');
  });

  it('skips empty slots when moving along the bar', () => {
    expect(nextFilledSlot([2, 0, 1, 0], -1, 1)).toBe(0);
    expect(nextFilledSlot([2, 0, 1, 0], -1, -1)).toBe(2);
    expect(nextFilledSlot([2, 0, 1, 0], 0, 1)).toBe(2);
    expect(nextFilledSlot([2, 0, 1, 0], 2, 1)).toBe(0);
    expect(nextFilledSlot([0, 0], -1, 1)).toBe(-1);
  });

  it('puts TSL forms before party behaviours', () => {
    expect(TSL_XBOX_SLOTS[5]).toEqual([{ isTarget: false, index: 5 }]);
    expect(TSL_XBOX_SLOTS[6]).toEqual([{ isTarget: false, index: 4 }]);
  });

  it('names the weapon-set entry for what the sets hold', () => {
    expect(weaponSwapStrRef(false, false, false, false)).toBe(-1);
    expect(weaponSwapStrRef(false, false, true, false)).toBe(TLK_EQUIP_WEAPON);
    expect(weaponSwapStrRef(false, false, true, true)).toBe(TLK_EQUIP_WEAPONS);
    expect(weaponSwapStrRef(true, false, false, false)).toBe(TLK_UNEQUIP_WEAPON);
    expect(weaponSwapStrRef(true, true, false, false)).toBe(TLK_UNEQUIP_WEAPONS);
    expect(weaponSwapStrRef(true, false, true, false)).toBe(TLK_SWITCH_WEAPON);
    expect(weaponSwapStrRef(true, true, true, false)).toBe(TLK_SWITCH_WEAPONS);
    expect(weaponSwapStrRef(true, false, true, true)).toBe(TLK_SWITCH_WEAPONS);
  });

  it('falls back to the first filled slot', () => {
    expect(chosenFilledSlot([0, 0, 2, 1], -1)).toBe(2);
    expect(chosenFilledSlot([0, 0, 2, 1], 3)).toBe(3);
    expect(chosenFilledSlot([0, 0, 2, 0], 3)).toBe(2);
    expect(chosenFilledSlot([0, 0], -1)).toBe(-1);
  });

  it('splits KotOR target panels the way the console does', () => {
    const feat = { talent: { objectType: 0x04 } };
    const power = { talent: { objectType: 0x02 } };
    const attack = { name: 'Attack' };
    expect(entryMatches(feat, 'feats')).toBe(true);
    expect(entryMatches(attack, 'feats')).toBe(false);
    expect(entryMatches(attack, 'notFeats')).toBe(true);
    expect(entryMatches(power, 'powers')).toBe(true);
    expect(entryMatches(attack, 'notPowers')).toBe(true);
    expect(entryMatches(power, 'notPowers')).toBe(false);
    // Each split panel is covered exactly once.
    const k1 = K1_XBOX_SLOTS.flat();
    expect(k1.filter((r) => r.isTarget && r.index === 0).map((r) => r.filter).sort()).toEqual(['feats', 'notFeats']);
    expect(k1.filter((r) => r.isTarget && r.index === 1).map((r) => r.filter).sort()).toEqual(['notPowers', 'powers']);
  });

  it('offers Use, Open or Search on usable placeables', () => {
    const base = { usable: true, container: false, locked: false, tsl: false, otherActions: false, useSearch: false };
    expect(placeableUseStrRef({ ...base, usable: false })).toBe(-1);
    expect(placeableUseStrRef(base)).toBe(TLK_USE);
    expect(placeableUseStrRef({ ...base, container: true })).toBe(TLK_OPEN);
    // KotOR keeps Open on a locked container alongside Bash.
    expect(placeableUseStrRef({ ...base, container: true, locked: true, otherActions: true })).toBe(TLK_OPEN);
    // TSL drops it while Bash or Security is offered, and may call it Search.
    expect(placeableUseStrRef({ ...base, tsl: true, container: true, locked: true, otherActions: true })).toBe(-1);
    expect(placeableUseStrRef({ ...base, tsl: true, container: true, locked: true })).toBe(TLK_OPEN);
    expect(placeableUseStrRef({ ...base, tsl: true, container: true, useSearch: true })).toBe(TLK_SEARCH);
    expect(placeableUseStrRef({ ...base, container: true, useSearch: true })).toBe(TLK_OPEN);
  });
});
