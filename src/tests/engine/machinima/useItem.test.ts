import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';
import { findCarriedItem, usableItems } from '@engine/machinima/carriedItems';
import { MachinimaDirector } from '@engine/machinima/MachinimaDirector';
import { clipProblems, validateSequence, type Clip } from '@engine/machinima/MachinimaSequence';

const item = (tag: string, use: ModuleItemProperty | null, more: any = {}) => ({
  getTag: () => tag, getName: () => more.name ?? tag, getStackSize: () => more.count ?? 1, getInventoryRes: () => more.resref,
  properties: use === null ? [] : [{ isUseable: () => more.usable ?? true, is: (p: ModuleItemProperty) => p === use }],
  useItemOnObject: jest.fn(),
});
const carrier = (...items: any[]) => ({ getInventory: () => items, actionQueue: { add: () => {} } });

describe('carried items', () => {
  it('are found by tag or resref, whatever the capitals', () => {
    const frag = item('G_W_FragGren01', ModuleItemProperty.CastSpell, { resref: 'g_frag' });
    const who = carrier(item('sword', null), frag);
    expect(findCarriedItem(who, 'g_w_fraggren01')).toBe(frag);
    expect(findCarriedItem(who, ' G_FRAG ')).toBe(frag);
    expect(findCarriedItem(who, 'medpac')).toBeUndefined();
    expect(findCarriedItem(who, '')).toBeUndefined();
    expect(findCarriedItem(undefined, 'sword')).toBeUndefined();
  });

  it('lists what can be used, adding up stacks', () => {
    const cast = ModuleItemProperty.CastSpell;
    const who = carrier(item('robe', ModuleItemProperty.Armor), item('med', cast, { name: 'Medpac', count: 3 }), item('MED', cast, { count: 2 }),
      item('frag', cast, { name: 'Frag Grenade' }), item('spent', cast, { usable: false }));
    expect(usableItems(who)).toEqual([{ tag: 'frag', name: 'Frag Grenade', count: 1 }, { tag: 'med', name: 'Medpac', count: 5 }]);
  });
});

describe('the use item clip', () => {
  afterEach(() => { jest.restoreAllMocks(); });

  it('needs an item, and takes a target or none', () => {
    const problems = (clip: object) => clipProblems({ id: 'a', t: 0, type: 'useItem', ...clip } as Clip);
    expect(problems({ item: 'med' })).toEqual([]);
    expect(problems({ item: 'frag', target: 'sith' })).toEqual([]);
    expect(problems({ item: ' ', target: 3 })).toEqual(["item must be an item's tag or resref", 'target must be a tag']);
    expect(validateSequence({ name: 'x', tracks: [{ kind: 'actor', tag: 'pc', clips: [{ t: 0, type: 'useItem', item: 'frag', target: '@nobody' }] }] }).errors.join()).toMatch(/@nobody/);
  });

  const run = (clip: object, objects: Record<string, any>) => {
    jest.spyOn(MachinimaDirector, 'findObject').mockImplementation((tag: string) => objects[tag]);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    MachinimaDirector.runClip({ id: 'a', t: 0, type: 'useItem', ...clip } as Clip, { id: 't', kind: 'actor', tag: 'pc', clips: [] });
    return warn.mock.calls.map((c) => String(c[0]));
  };

  it('uses it on the target, or on whoever carries it', () => {
    const frag = item('frag', ModuleItemProperty.CastSpell);
    const pc = carrier(frag), sith = {};
    expect(run({ item: 'frag', target: 'sith' }, { pc, sith })).toEqual([]);
    expect(frag.useItemOnObject).toHaveBeenLastCalledWith(pc, sith, { isUserAction: true });
    run({ item: 'frag' }, { pc });
    expect(frag.useItemOnObject).toHaveBeenLastCalledWith(pc, pc, { isUserAction: true });
  });

  it('says so when it cannot', () => {
    const robe = item('robe', ModuleItemProperty.Armor);
    const pc = carrier(robe);
    expect(run({ item: 'frag' }, { pc }).join()).toMatch(/does not carry "frag"/);
    expect(run({ item: 'robe' }, { pc }).join()).toMatch(/cannot use "robe"/);
    expect(robe.useItemOnObject).not.toHaveBeenCalled();
    expect(run({ item: 'robe', target: 'gone' }, { pc }).at(-1)).toMatch(/no object "gone"/);
  });
});
