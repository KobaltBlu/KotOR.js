/**
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { getCreatureSpeedRates, getRuleSpeedRates, WALK_RATE_DEFAULT } from '@engine/pathfinding/movementRate';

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

  describe('from the loaded rules', () => {
    const load = (playerRun: number) => {
      const read = { rows: 0 };
      const row = (twoDAName: string, walkrate: number, runrate: number) => ({ label: twoDAName, walkrate, runrate, get twoDAName(){ read.rows++; return twoDAName; } });
      return { read, speeds: [row('PLAYER', 1.7, playerRun), row('NOMOVE', 0, 0), row('SLOW', 0.8, 2.5)] };
    };

    it('are the ones the table gives, by name or by number', () => {
      const { speeds } = load(5.4);
      for(const [id, name] of [[WALK_RATE_DEFAULT, 'PLAYER'], [WALK_RATE_DEFAULT, 'NOMOVE'], [WALK_RATE_DEFAULT, 'slow'], [WALK_RATE_DEFAULT, undefined], [2, 'PLAYER'], [5, 'PLAYER']] as const){
        const plain = { rows: speeds.map((s) => ({ '2daname': s.twoDAName, walkrate: s.walkrate, runrate: s.runrate })) };
        expect(getRuleSpeedRates(speeds, id, name)).toEqual(getCreatureSpeedRates(id, name, plain));
      }
    });

    it('go through the rules once, however often creatures ask', () => {
      const { speeds, read } = load(5.4);
      for(let i = 0; i < 50; i++) getRuleSpeedRates(speeds, WALK_RATE_DEFAULT, i % 2 ? 'SLOW' : 'PLAYER');
      expect(read.rows).toBe(speeds.length);
    });

    it('follow the rules when others are loaded', () => {
      expect(getRuleSpeedRates(load(5.4).speeds, WALK_RATE_DEFAULT, 'PLAYER').run).toBe(5.4);
      expect(getRuleSpeedRates(load(7).speeds, WALK_RATE_DEFAULT, 'PLAYER').run).toBe(7);
    });
  });
});
