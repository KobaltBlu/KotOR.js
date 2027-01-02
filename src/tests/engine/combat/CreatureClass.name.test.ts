/**
 * Class names come from the talk table. TSL's cut bounty hunter has neither a name nor a description there.
 * @jest-environment node
 */
import { describe, expect, test, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    SWRuleSet: { classes: [] as any[], acBonuses: [] as any[], attackBonusTables: new Map(), savingThrowTables: new Map() },
    TwoDAManager: { datatables: new Map() },
    TLKManager: { GetStringById: (id: number) => ({ 48000: { Value: 'Jedi Watchman' }, 1313: { Value: 'About the class' } } as any)[id] },
  },
}));

import { CreatureClass } from '@engine/combat/CreatureClass';

const fromRow = (row: Record<string, string>) => {
  const cls = new CreatureClass();
  cls.apply2DA(row);
  return cls;
};

describe('CreatureClass names', () => {
  test('reads the name and description from the talk table', () => {
    const cls = fromRow({ label: 'JediWatchman', name: '48000', description: '1313' });
    expect(cls.getName()).toBe('Jedi Watchman');
    expect(cls.getDescription()).toBe('About the class');
  });

  test.each(['', '****'])('a class with "%s" for a name goes by its label', (blank) => {
    const cls = fromRow({ label: 'BountyHunter(CUT!!!)', name: blank, description: blank });
    expect(cls.getName()).toBe('BountyHunter(CUT!!!)');
    expect(cls.getDescription()).toBe('');
  });
});
