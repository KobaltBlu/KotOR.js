/**
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { getCreatureSpeedRates, WALK_RATE_DEFAULT } from '@engine/pathfinding/movementRate';

const table = {
  rows: {
    0: { '2daname': 'PLAYER', walkrate: '1.70', runrate: '5.40' },
    1: { '2daname': 'NOMOVE', walkrate: '0.00', runrate: '0.00' },
  },
};

describe('creature speeds', () => {
  it('reads the rates of the row the appearance names', () => {
    expect(getCreatureSpeedRates(WALK_RATE_DEFAULT, 'PLAYER', table)).toMatchObject({ walk: 1.7, run: 5.4 });
  });

  it('gives an immobile creature no walk, and the slowest run there is', () => {
    expect(getCreatureSpeedRates(WALK_RATE_DEFAULT, 'NOMOVE', table)).toMatchObject({ walk: 0, run: 1 });
  });
});
