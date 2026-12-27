/**
 * The mouse pointer stays off load screens and movies, and comes back half a
 * second after they end.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { PointerHold } from '@engine/runtime/pointerHold';

describe('mouse pointer around load screens and movies', () => {
  it.each([[EngineMode.LOADING, false], [EngineMode.MOVIE, false], [EngineMode.INGAME, true]])('mode %s, movie %s', (mode, movie) => {
    const hold = new PointerHold();
    expect(hold.update(0.1, EngineMode.INGAME, false)).toBe(false);
    expect(hold.update(5, mode, movie)).toBe(true);
    expect(hold.update(0.3, EngineMode.INGAME, false)).toBe(true);
    expect(hold.update(0.3, EngineMode.INGAME, false)).toBe(false);
  });
});
