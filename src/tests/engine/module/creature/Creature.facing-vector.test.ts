/**
 * The facing direction follows the creature's own turn, with or without a
 * model, so checks like "is the Jedi facing the shooter" see where it stands.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import '@engine/runtime/GameState';
import { Creature } from '@engine/module/creature/Creature';
import { CombatRound } from '@engine/combat/CombatRound';
import { Vector3 } from '@math';

function turned(yaw: number): any {
  const creature: any = Object.create(Creature.prototype);
  creature.rotation = { z: yaw };
  creature.markCollisionMatrixDirty = () => {};
  return creature;
}

const facing = (creature: any) => creature.getFacingVector().toArray().map((n: number) => Math.round(n * 100) / 100 + 0);

describe('Creature.getFacingVector', () => {
  it.each([
    [0, [0, 1, 0]],
    [Math.PI / 2, [-1, 0, 0]],
    [Math.PI, [0, -1, 0]],
    [-Math.PI / 2, [1, 0, 0]],
  ])('points along a turn of %f', (yaw, expected) => {
    expect(facing(turned(yaw as number))).toEqual(expected);
  });

  it('turns the creature to a facing it is given', () => {
    const creature = turned(0);
    creature.setFacingVector(new Vector3(1, 0, 0));
    expect(creature.rotation.z).toBeCloseTo(-Math.PI / 2);
    expect(facing(creature)).toEqual([1, 0, 0]);
  });

  it('tells creatures that face each other from ones that face the same way', () => {
    const round = new CombatRound(turned(0));
    expect(round.areFacingEachOther(turned(Math.PI), turned(0))).toBe(true);
    expect(round.areFacingEachOther(turned(0), turned(0))).toBe(false);
  });
});
