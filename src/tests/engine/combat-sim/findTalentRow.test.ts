/**
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { findTalentRow } from '@engine/combat-sim/buildHero';

const rows = [
  { label: 'Advanced_Jedi_Defense', constant: 'FEAT_ADVANCED_JEDI_DEFENSE', getName: () => 'Advanced Jedi Defense' },
  null,
  { label: 'FORCE_POWER_HEAL', constant: '****', getName: () => 'Heal' },
  { label: 'Whirlwind', constant: 'FEAT_FLURRY_2', getName: () => 'Master Flurry' },
];

describe('naming a feat or power in a build', () => {
  it.each([
    ['its row', 3, 3],
    ['its constant', 'FEAT_ADVANCED_JEDI_DEFENSE', 0],
    ['its constant without the start', 'jedi defense', -1],
    ['its label, however it is written', 'advanced jedi defense', 0],
    ['a power without its start', 'heal', 2],
    ['the name the game shows', 'Master Flurry', 3],
    ['an empty row', 1, -1],
    ['nothing in the table', 'FEAT_NONE', -1],
  ])('by %s', (_how, wanted, row) => {
    expect(findTalentRow(rows, wanted)).toBe(row);
  });
});
