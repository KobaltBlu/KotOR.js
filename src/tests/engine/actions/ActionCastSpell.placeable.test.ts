/**
 * A placeable can be made to cast a power: it leaves the placeable at once.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { TalentSpell: class { impactscript = 'k_sp1_generic'; proj = 1; constructor(public id: number){} } },
}));
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));
jest.mock('@engine/combat', () => ({
  SpellCastInstance: class {
    targetLocation = { copy(this: any, p: any){ this.x = p.x; } };
    impactscript = ''; conjureTime = 3000; castTime = 0; init = jest.fn();
    constructor(public owner: any, public target: any, public spell: any){}
    applySpellData({ fake }: any){ this.impactscript = fake ? '' : this.spell.impactscript; this.castTime = 1000; }
  },
}));

import { Vector3 } from '@math';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ActionCastSpell } from '@engine/actions/ActionCastSpell';

const INSTANT = 0x40000000;
let casts: any[];
function cast(params: Record<number, unknown>, over: any = {}){
  const action = new ActionCastSpell() as any;
  action.owner = {
    objectType: GameObjectType.GameObject | GameObjectType.Placeable, isDead: () => false,
    area: { attachSpellInstance: (instance: any) => casts.push(instance) }, ...over,
  };
  action.getParameter = (i: number) => params[i];
  return action.update(0.1);
}

describe('a placeable casting', () => {
  beforeEach(() => { casts = []; });
  const target = { objectType: GameObjectType.GameObject | GameObjectType.Creature, position: new Vector3(4, 0, 0) };

  it('casts at an object or a place without conjuring first', () => {
    expect(cast({ 0: 25, 5: target })).toBe(ActionStatus.COMPLETE);
    expect(cast({ 0: 25, 6: 9, 7: 0, 8: 0 })).toBe(ActionStatus.COMPLETE);
    expect(casts[0]).toMatchObject({ target, impactscript: 'k_sp1_generic', conjureTime: 0, castTime: 0 });
    expect(casts[1].targetLocation.x).toBe(9);
    expect(casts[0].init).toHaveBeenCalled();
  });

  it('only shows an instant cast', () => {
    cast({ 0: 25, 5: target, 9: INSTANT });
    expect(casts[0].impactscript).toBe('');
  });

  it('casts nothing once it is broken', () => {
    expect(cast({ 0: 25, 5: target }, { isDead: () => true })).toBe(ActionStatus.ERROR);
    expect(casts).toEqual([]);
  });
});
