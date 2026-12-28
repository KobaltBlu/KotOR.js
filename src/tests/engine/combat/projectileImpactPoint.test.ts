/**
 * Where a shot meets its target, and where a bouncing grenade is heard.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/audio/playSoundAt', () => ({ playSoundAt: jest.fn() }));

import '@engine/module';
import { AudioPriorityGroup } from '@core/enums/audio/AudioPriorityGroup';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { playSoundAt } from '@engine/audio/playSoundAt';
import { getProjectileImpactPosition } from '@engine/combat/CombatProjectile';
import { SpellCastInstance } from '@engine/combat/SpellCastInstance';
import { Vector3 } from '@math';

afterEach(() => jest.restoreAllMocks());

const target = (type: GameObjectType, node: string): any => ({
  objectType: GameObjectType.GameObject | type,
  position: new Vector3(1, 2, 3),
  model: {
    name: 'thing01',
    getNodeWorldPosition: (names: string[], out: Vector3) => names.includes(node) && !!out.set(9, 9, 9),
  },
});

describe('the impact point', () => {
  it('is named after the model on doors and placeables, and plain on creatures', () => {
    const at = (type: GameObjectType, node: string) => getProjectileImpactPosition(target(type, node)).toArray();
    expect(at(GameObjectType.Creature, 'impact')).toEqual([9, 9, 9]);
    expect(at(GameObjectType.Placeable, 'thing01_impact')).toEqual([9, 9, 9]);
    expect(at(GameObjectType.Door, 'thing01impc')).toEqual([9, 9, 9]);
    expect(at(GameObjectType.Placeable, 'impact')).toEqual([1, 2, 4.25]);
    expect(at(GameObjectType.Door, 'impact')).toEqual([1, 2, 4.25]);
  });
});

describe('a grenade bounce', () => {
  it('sounds where it lands and leaves the thrower alone', () => {
    jest.spyOn(SpellCastInstance, 'getGrenadeSoundBySurfaceId').mockReturnValue({ getSoundResRef: () => 'gren_metal' } as any);
    const owner = { audioEmitter: { playSound: jest.fn(), setPosition: jest.fn() } };
    const landing = new Vector3(4, 5, 0);
    const cast: any = Object.assign(Object.create(SpellCastInstance.prototype), {
      owner, grenadeLeg: 0, grenadeWaypoints: [{ surfaceId: -1, position: landing }, { surfaceId: 3, position: new Vector3() }],
    });
    cast.playGrenadeTouchdowns(1);
    expect((playSoundAt as jest.Mock).mock.calls).toEqual([['gren_metal', landing, AudioPriorityGroup.COMBAT]]);
    expect(owner.audioEmitter.playSound).not.toHaveBeenCalled();
    expect(owner.audioEmitter.setPosition).not.toHaveBeenCalled();
  });
});
