/**
 * Powers and scripts rattle a closed container; weapons don't.
 * @jest-environment node
 */
import '@engine/module';
import { describe, expect, it, jest } from '@jest/globals';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ModulePlaceableAnimState } from '@core/enums/module/ModulePlaceableAnimState';
import { EffectDamage } from '@engine/effects/EffectDamage';
import { Placeable } from '@engine/module/Placeable';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: class {} }));

function container(pose = ModulePlaceableAnimState.CLOSE, clips = ['damage']){
  const placeable: any = Object.create(Placeable.prototype);
  return Object.assign(placeable, {
    objectType: GameObjectType.GameObject | GameObjectType.Placeable, plot: true, combatData: {},
    animStateInfo: { currentAnimState: pose }, model: { odysseyAnimations: clips.map((name) => ({ name })) },
    animationConstantToAnimation: () => ({ name: 'damage' }), setAnimationState: jest.fn(),
    assignHostileActor: jest.fn(), onDamaged: jest.fn(), isDead: () => false,
  });
}
function hurt(placeable: any, fromWeapon: boolean){
  const effect = new EffectDamage();
  effect.setInt(0, 5);
  if(fromWeapon) effect.setInt(19, 1);
  effect.object = placeable;
  (effect as any).logToParty = () => {};
  effect.onApply();
  return placeable.setAnimationState.mock.calls.flat();
}

describe('damage to a closed container', () => {
  it('rattles it unless a weapon did it, even one that cannot be hurt', () => {
    expect(hurt(container(), false)).toEqual([ModulePlaceableAnimState.DAMAGE]);
    expect(hurt(container(), true)).toEqual([]);
  });

  it('only from its closed pose, and only on a model with the clip', () => {
    expect(hurt(container(ModulePlaceableAnimState.DEFAULT), false)).toEqual([]);
    expect(hurt(container(ModulePlaceableAnimState.CLOSE, []), false)).toEqual([]);
  });
});
