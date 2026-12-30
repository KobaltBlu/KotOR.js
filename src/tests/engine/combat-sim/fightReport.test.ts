import { describe, expect, it } from '@jest/globals';
import { checkFights } from '@engine/combat-sim/checkFights';
import { summarise, type FightGroup, type FightOutcome, type FightResult } from '@engine/combat-sim/FightReport';
import { reportText } from '@engine/combat-sim/reportText';

const fight = (seed: number, outcome: FightOutcome, more: Partial<FightResult> = {}): FightResult => ({
  seed, outcome, seconds: 30, moves: {},
  heroes: [{ name: 'Ann', health: outcome === 'won' ? 50 : 0, fell: outcome === 'lost', lostTo: {}, helpless: 0 }],
  foes: [{ name: 'Malak', tag: 'malak', health: 40, idle: 0 }],
  ...more,
});
const hero = (lostTo: Record<string, number>, helpless = 0) => ({ name: 'Ann', health: 10, fell: false, lostTo, helpless });
const group = (...fights: FightResult[]): FightGroup => ({ heroes: 1, driver: 'careful', fights });

describe('a group of fights in a few numbers', () => {
  it('counts wins and losses, and the rest as neither', () => {
    const summary = summarise(group(fight(1, 'won'), fight(2, 'lost'), fight(3, 'too long'), fight(4, 'won')));
    expect(summary).toMatchObject({ won: 2, lost: 1, other: 1, wins: 50, health: 25 });
  });

  it('spreads what was lost over every hero of every fight, the worst first', () => {
    const { lostTo } = summarise(group(
      fight(1, 'won', { heroes: [hero({ Attacks: 10, Sweep: 40 }), hero({ Attacks: 10 })] }),
      fight(2, 'won', { heroes: [hero({}), hero({})] }),
    ));
    expect(Object.entries(lostTo)).toEqual([['Sweep', 10], ['Attacks', 5]]);
  });

  it('tells how often a move came and how many of them hurt someone', () => {
    const { moves } = summarise(group(
      fight(1, 'won', { moves: { Sweep: { times: 3, hits: 1 } } }), fight(2, 'won', { moves: { Sweep: { times: 1, hits: 0 }, Storm: { times: 2, hits: 2 } } }),
    ));
    expect(moves).toEqual({ Sweep: { times: 2, hits: 25 }, Storm: { times: 1, hits: 100 } });
  });
});

describe('holding fights against what the scenario asks', () => {
  it('has nothing to say without checks or without fights', () => {
    expect(checkFights({}, [group(fight(1, 'won'))])).toEqual([]);
    expect(checkFights({ idleSeconds: 1 }, [group()])).toEqual([]);
  });

  it('finds the fight in which a hero was helpless for too long', () => {
    const groups = [group(fight(1, 'won'), fight(2, 'won', { heroes: [hero({}, 7.5)] }))];
    const [found] = checkFights({ helplessSeconds: 6 }, groups);
    expect(found.passed).toBe(false);
    expect(found.found).toContain('1 of 2');
    expect(found.found).toContain('7.5 s (Ann, one hero, careful, seed 2)');
    expect(checkFights({ helplessSeconds: 7.5 }, groups)[0].passed).toBe(true);
  });

  it('looks at each way of playing on its own', () => {
    const groups: FightGroup[] = [
      group(fight(1, 'won'), fight(2, 'won')),
      { heroes: 2, driver: 'fight', fights: [fight(1, 'won'), fight(2, 'lost')] },
    ];
    const found = checkFights({ wins: { careful: [60, 100], fight: [0, 40] } }, groups);
    expect(found.map(({ passed }) => passed)).toEqual([true, false]);
    expect(found[1]).toMatchObject({ text: 'Stand and fight, two heroes: wins 0 to 40%', found: 'Won 1 of 2 (50%).' });
  });

  it('holds the length of every fight against both ends', () => {
    const lasting = (...seconds: number[]) => [group(...seconds.map((each, i) => fight(i, 'won', { seconds: each })))];
    expect(checkFights({ fightSeconds: [20, 60] }, lasting(20, 60))[0].passed).toBe(true);
    expect(checkFights({ fightSeconds: [20, 60] }, lasting(19, 40, 61))[0]).toMatchObject({ passed: false, found: '2 of 3 did not. They took 19 to 61 s.' });
  });
});

describe('a report as text', () => {
  it('leaves out what did not happen, and says what failed', () => {
    const groups = [group(fight(1, 'won', { heroes: [hero({ Sweep: 40, Attacks: 0.2 })], moves: { Sweep: { times: 2, hits: 1 } } })), { heroes: 2, driver: 'fight' as const, fights: [] }];
    const text = reportText({ name: 'Malak', seed: 1, groups, checks: checkFights({ wins: { careful: [0, 50] } }, groups), notes: ['A note.'], isCut: true });
    expect(text).toContain('Seeds from 1, stopped early');
    expect(text).toContain('One hero, careful: 1 fights');
    expect(text).toContain('Sweep: 2.0 times a fight, hurt someone 50% of the time');
    expect(text).toContain('FAILED: Careful, one hero: wins 0 to 50%.');
    expect(text).toContain('A note.');
    expect(text).not.toContain('Attacks');
    expect(text).not.toContain('Two heroes');
  });
});
