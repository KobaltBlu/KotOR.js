import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@apps/forge/KotOR', () => ({ GameState: { SWRuleSet: { spells: [] as unknown[] } }, findTalentRow: () => 23 }));

import { findCast } from '@apps/forge/combat-sim/castForm';

const one = { id: 1, name: 'One', tag: '', hostile: false, hero: 1 };
const two = { id: 2, name: 'Two', tag: '', hostile: false, hero: 2 };
const boss = { id: 3, name: 'Boss', tag: 'Boss', hostile: true };
const cast = { by: 'boss', at: 'hero2', power: 23 };

describe('a cast of the scenario', () => {
  it('finds either hero by their number, and others by tag', () => {
    expect(findCast(cast, [one, two, boss]).form).toMatchObject({ by: 3, at: 2 });
    expect(findCast({ ...cast, at: 'hero' }, [one, two, boss]).form).toMatchObject({ by: 3, at: 1 });
  });

  it('does not take someone else for a second hero who is not there', () => {
    expect(findCast(cast, [one, boss]).problem).toBe('This one needs the second hero, who is not in the fight.');
  });
});
