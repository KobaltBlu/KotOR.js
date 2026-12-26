import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';
import { writeOutName } from '@engine/multiplayer/world/ownerName';
import { GameState } from '@engine/runtime/GameState';

const chest = (name: string): any => ({ name });

beforeEach(() => {
  const state = GameState as any;
  state.PartyManager = { ActualPlayerTemplate: { getFieldByLabel: () => ({ getCExoLocString: () => ({ getValue: () => 'Luke Venn' }) }) } };
  state.module = { customTokens: new Map([[5, 'Anna $& Venn']]) };
  setMultiplayerRole('host');
});

afterEach(() => setMultiplayerRole('single'));

describe('writeOutName', () => {
  it.each([
    ["<FullName>'s Footlocker", "Luke Venn's Footlocker"],
    ["<CUSTOM5>'s Footlocker", "Anna $& Venn's Footlocker"],
  ])('turns %s into plain text, also for saved games', (name, plain) => {
    const object = chest(name);
    writeOutName(object);
    expect([object.name, object.locName.getValue()]).toEqual([plain, plain]);
  });

  it('leaves other names, and tokens nobody set, alone', () => {
    for(const name of ['Footlocker', '<CUSTOM6>', '']){
      const object = chest(name);
      writeOutName(object);
      expect(object).toEqual({ name });
    }
  });

  it.each(['single', 'guest'] as const)('changes nothing as %s', (role) => {
    setMultiplayerRole(role);
    const object = chest('<FullName>');
    writeOutName(object);
    expect(object).toEqual({ name: '<FullName>' });
  });
});
