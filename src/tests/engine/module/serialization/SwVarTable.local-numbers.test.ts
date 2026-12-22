/**
 * Local variables are saved as the game keeps them: K1 3 boolean words and 8
 * number bytes, TSL 5 and 32. A number is one byte, so SetLocalNumber -1 is
 * saved (and read back) as 255 instead of failing the save.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const state = { GameKey: 'KOTOR' };
jest.mock('@engine/runtime/GameState', () => ({ GameState: state }));

import { SwVarTableSerializer } from '@engine/module/serialization/SwVarTableSerializer';
import { setDefaultRuntimeContext } from '@engine/runtime/context/defaultRuntimeContext';
import { createTestRuntimeContext } from '@engine/runtime/context/createTestRuntimeContext';
import { GameStateRuntimeAdapter } from '@engine/runtime/context/GameStateRuntimeAdapter';

function host(numbers: Record<number, number>){
  return {
    getLocalBoolean: () => false,
    getLocalNumber: (i: number) => numbers[i] ?? 0,
    setLocalNumber: () => {},
  };
}

function counts(struct: any){
  return {
    bits: struct.getFieldByLabel('BitArray').getChildStructs().length,
    bytes: struct.getFieldByLabel('ByteArray').getChildStructs().map((s: any) => s.getFieldByLabel('Variable').getValue()),
  };
}

describe('SWVarTable save', () => {
  it('K1 writes 3 boolean words and 8 numbers', () => {
    state.GameKey = 'KOTOR';
    const c = counts(SwVarTableSerializer.serialize(host({ 1: 7 })));
    expect(c.bits).toBe(3);
    expect(c.bytes).toHaveLength(8);
    expect(c.bytes[1]).toBe(7);
  });

  it('TSL writes 5 boolean words and 32 numbers', () => {
    state.GameKey = 'TSL';
    const c = counts(SwVarTableSerializer.serialize(host({ 28: 3 })));
    expect(c.bits).toBe(5);
    expect(c.bytes).toHaveLength(32);
    expect(c.bytes[28]).toBe(3);
  });

  it('takes the game from the runtime context', () => {
    state.GameKey = 'KOTOR';
    setDefaultRuntimeContext(createTestRuntimeContext({ getGameKey: () => 'k2' }));
    try {
      const c = counts(SwVarTableSerializer.serialize(host({})));
      expect(c.bits).toBe(5);
      expect(c.bytes).toHaveLength(32);
    } finally {
      setDefaultRuntimeContext(new GameStateRuntimeAdapter());
    }
  });

  it('a negative number is saved as its byte', () => {
    state.GameKey = 'KOTOR';
    const c = counts(SwVarTableSerializer.serialize(host({ 0: -1 })));
    expect(c.bytes[0]).toBe(255);
  });
});
