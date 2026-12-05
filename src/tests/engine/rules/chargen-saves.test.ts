/**
 * The character generation panel shows the creature's full saving throws:
 * a class's base save counts, not only the ability modifier.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { chargenSaves } from '@engine/rules/chargen-saves';

describe('chargenSaves', () => {
  it('reads the full saves from the creature', () => {
    // Level 1 Soldier, all attributes 8: Fortitude 2 - 1, Reflex 0 - 1, Will 0 - 1.
    const soldier = { getFortitudeSave: () => 1, getReflexSave: () => -1, getWillSave: () => -1 };
    expect(chargenSaves(soldier)).toEqual({ fort: 1, refl: -1, will: -1 });
  });
});
