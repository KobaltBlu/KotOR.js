import { describe, expect, it, jest } from '@jest/globals';
import { hasSecondHeroSeat, provideSecondHero, secondHeroSeat, type SecondHeroSeat } from '@engine/combat-sim/SecondHeroSeat';

describe('the second hero of a fight', () => {
  it('stays away, and says why, where the game has no multiplayer', async () => {
    const seat = secondHeroSeat();
    expect(hasSecondHeroSeat()).toBe(false);
    expect(seat.creature).toBeUndefined();
    expect(() => seat.expect(false)).not.toThrow();
    expect(() => seat.expect(true)).toThrow('needs multiplayer');
    await expect(seat.enter(new Uint8Array())).rejects.toThrow('needs multiplayer');
    expect(seat.order('attack', undefined)).toContain('needs multiplayer');
  });

  it('is the one that was provided, new for each fight', () => {
    const make = jest.fn(() => ({ order: (): undefined => undefined }) as unknown as SecondHeroSeat);
    provideSecondHero(make);
    expect(hasSecondHeroSeat()).toBe(true);
    expect(secondHeroSeat()).not.toBe(secondHeroSeat());
    expect(make).toHaveBeenCalledTimes(2);
  });
});
