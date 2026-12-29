/**
 * @jest-environment node
 *
 * A guest has no effects of its own to judge by, only what the host said.
 */
import { describe, expect, it } from '@jest/globals';
import '@engine/runtime/GameState';
import { Creature } from '@engine/module/creature/Creature';

describe('a creature the host says is held', () => {
  const creature = (heldByHost: boolean, isDebilitated: boolean) => {
    const made: any = Object.create(Creature.prototype);
    Object.defineProperty(made, 'combatService', { value: { isDebilitated: () => isDebilitated } });
    made.heldByHost = heldByHost;
    return made as Creature;
  };

  it('counts as debilitated', () => {
    expect(creature(true, false).isDebilitated()).toBe(true);
  });

  it('is judged by its own effects otherwise', () => {
    expect(creature(false, true).isDebilitated()).toBe(true);
    expect(creature(false, false).isDebilitated()).toBe(false);
  });
});
