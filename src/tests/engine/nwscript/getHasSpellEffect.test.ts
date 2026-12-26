import { describe, expect, it } from '@jest/globals';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import '@engine/runtime/GameState';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';

const has = (spell: number, ...spells: number[]): number => {
  const object = { objectType: GameObjectType.GameObject, effects: spells.map((spellId) => ({ spellId })) };
  return (NWScriptDefK1.Actions[304].action as any).call({}, [spell, object]);
};

describe('GetHasSpellEffect', () => {
  it('finds an effect the spell made', () => {
    expect(has(164, -1, 164)).toBe(1);
    expect(has(165, -1, 164)).toBe(0);
  });

  it('says no for -1, though the effects of items carry it', () => {
    expect(has(-1, -1, -1)).toBe(0);
  });

  it('tells spell 0 from no spell', () => {
    expect(has(0, -1)).toBe(0);
    expect(has(0, 0)).toBe(1);
  });

  it('says no without an object', () => {
    expect((NWScriptDefK1.Actions[304].action as any).call({}, [164, undefined])).toBe(0);
  });
});
