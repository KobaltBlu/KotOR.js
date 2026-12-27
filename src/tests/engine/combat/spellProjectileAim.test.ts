/**
 * Where a thrown or launched item leaves from and what it flies at.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import '@engine/module';
import { Vector3 } from '@math';
import { SpellCastInstance } from '@engine/combat/SpellCastInstance';
import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';

const cast = (spell: object, extra: object = {}): any => Object.assign(Object.create(SpellCastInstance.prototype), {
  spell, projectileTarget: new Vector3(1, 1, 0), owner: { model: { hasNode: () => true } }, ...extra,
});

describe('a spell projectile', () => {
  it('leaves from the right hand when thrown, and from the caster itself with no spawn point', () => {
    const first = (projspwnpoint: string) => cast({ projspwnpoint }).resolveProjectileHook()?.[0];
    expect(['throw', 'hand', 'head', '****', ''].map(first)).toEqual(['rhand', 'handconjure', 'headconjure', undefined, undefined]);
  });

  it('follows the body of its target when TSL launches it', () => {
    const target = { position: new Vector3(5, 0, 2), destroyed: false };
    const aim = (game: GameEngineType, itemtargeting: number) => {
      (GameState as any).GameKey = game;
      const it = cast({ itemtargeting }, { target });
      it.aimAtMovingTarget();
      return it.projectileTarget.toArray();
    };
    expect(aim(GameEngineType.TSL, 3)).toEqual([5, 0, 3.25]);
    target.position.set(7, 1, 2);
    expect(aim(GameEngineType.TSL, 3)).toEqual([7, 1, 3.25]);
    expect(aim(GameEngineType.TSL, 2)).toEqual([1, 1, 0]);
    expect(aim(GameEngineType.KOTOR, 3)).toEqual([1, 1, 0]);
  });
});
