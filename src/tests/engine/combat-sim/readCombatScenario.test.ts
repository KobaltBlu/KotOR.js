/**
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { readCombatScenario, readHeroBuild, stripJsonComments } from '@engine/combat-sim/readCombatScenario';

const minimal = { game: 'k1', module: 'lev_m40ac', heroes: [{ build: { class: 'Soldier', level: 4 } }] };
const read = (scenario: object) => readCombatScenario(JSON.stringify(scenario));

describe('reading a scenario', () => {
  it('fills in what a small file leaves out', () => {
    const { value, problems } = read(minimal);
    expect(problems).toEqual([]);
    expect(value).toMatchObject({
      game: 'k1',
      module: 'lev_m40ac',
      scripts: [],
      foes: [],
      heroes: [{ build: { gender: 'male', classes: [{ class: 'Soldier', levels: 4 }], feats: [], powers: [], items: {} } }],
      start: { place: {}, health: {}, hostile: [], armed: [], remove: [] },
    });
  });

  it('reads the start state, with a tag alone as a place', () => {
    const { value, problems } = read({
      ...minimal,
      start: {
        place: { darthmalak: 'malak_wp', bastila: { position: [1, 2, 3], facing: 90 } },
        health: { darthmalak: 25 },
        localBooleans: { darthmalak: { 11: true } },
        globals: { LEV_MALAK: true, K_LEVEL: -5, NAME: 'x' },
        armed: ['darthmalak'],
      },
    });
    expect(problems).toEqual([]);
    expect(value!.start.place).toEqual({ darthmalak: { at: 'malak_wp' }, bastila: { position: [1, 2, 3], facing: 90 } });
    expect(value!.start.armed).toEqual(['darthmalak']);
    expect(value!.start.localBooleans).toEqual({ darthmalak: { 11: true } });
    expect(value!.start.globals).toEqual({ LEV_MALAK: true, K_LEVEL: -5, NAME: 'x' });
  });

  it('takes a hero from a file, and foes as hostile unless told otherwise', () => {
    const { value } = read({
      ...minimal,
      heroes: [{ build: 'heroes/guardian.hero', at: 'start' }],
      foes: [{ template: 'n_kath01', at: 'start' }, { template: 'n_kath01', at: 'start', hostile: false }],
    });
    expect(value!.heroes[0].build).toBe('heroes/guardian.hero');
    expect(value!.foes.map((foe) => foe.hostile)).toEqual([true, false]);
  });

  it('tells every mistake at once, each with its place', () => {
    const { value, problems } = read({
      game: 'k3',
      heroes: [{ build: { class: 'Soldier', level: 0, equip: { tail: 'x' } } }],
      foes: [{ template: 'a_name_that_is_too_long' }],
      start: { health: { malak: 250 }, localBooleans: { malak: { first: true } } },
      helath: {},
    });
    expect(value).toBeUndefined();
    const all = problems.join('\n');
    for (const place of [
      'game:', 'module:', 'heroes[0].build.level:', '"tail"', 'foes[0].template:', 'start.health.malak:',
      'start.localBooleans.malak:', '"helath"',
    ]) expect(all).toContain(place);
  });

  it('reads who plays a hero, the foe\'s moves and what a report asks for', () => {
    const { value, problems } = read({
      ...minimal,
      heroes: [{ ...minimal.heroes[0], driver: 'careful' }],
      moves: { Sweep: { by: 'malak', visual: 2044, answer: 'away', reach: 4 }, Storm: { marker: 'invisible009', lasts: 4.3, answer: 'hurt', reach: 5.5 } },
      checks: { idleSeconds: 5, fightSeconds: [30, 120], wins: { careful: [60, 100] } },
      longest: 90,
    });
    expect(problems).toEqual([]);
    expect(value).toMatchObject({
      heroes: [{ driver: 'careful' }], longest: 90,
      moves: { Sweep: { by: 'malak', visual: 2044, answer: 'away', reach: 4 }, Storm: { marker: 'invisible009', lasts: 4.3 } },
      checks: { idleSeconds: 5, fightSeconds: [30, 120], wins: { careful: [60, 100] } },
    });
    expect(read(minimal).value).toMatchObject({ moves: {}, checks: {}, longest: 180 });
  });

  it('tells what is wrong with moves and checks', () => {
    const all = read({
      ...minimal,
      heroes: [{ ...minimal.heroes[0], driver: 'brave' }],
      moves: { Sweep: { answer: 'duck', reach: 4 }, Wave: { visual: 'A', marker: 'b' } },
      checks: { wins: { careful: [80, 60], nobody: [0, 1] } },
    }).problems.join('\n');
    for (const place of ['heroes[0].driver', 'moves.Sweep.answer', 'moves.Sweep:', 'moves.Wave:', 'checks.wins.careful', '"nobody"']) expect(all).toContain(place);
  });

  it('reads powers and script calls to play on their own', () => {
    const { value, problems } = read({
      ...minimal,
      foes: [{ template: 'n_kath01', still: true, count: 5, arrange: 'ring', spacing: 3 }, { template: 'n_kath01' }],
      casts: [{ power: 23, at: 'n_kath01', apart: 6 }, { script: 'k_malak_ud', call: 'Sweep()', by: 'malak' }],
    });
    expect(problems).toEqual([]);
    expect(value!.casts).toMatchObject([
      { by: 'hero', at: 'n_kath01', power: 23, apart: 6 }, { by: 'malak', at: 'hero', script: 'k_malak_ud', call: 'Sweep()' },
    ]);
    expect(value!.foes).toMatchObject([
      { still: true, count: 5, arrange: 'ring', spacing: 3 }, { still: false, count: 1, arrange: 'line' },
    ]);
    expect(read(minimal).value!.casts).toEqual([]);
  });

  it('wants a power or a script with its call, not both', () => {
    const { problems } = read({ ...minimal, casts: [{}, { power: 1, script: 'a', call: 'b' }, { script: 'a' }] });
    for (const i of [0, 1, 2]) expect(problems.join('\n')).toContain(`casts[${i}]:`);
  });

  it('has room for two heroes', () => {
    const [hero] = minimal.heroes;
    expect(read({ ...minimal, heroes: [hero, { ...hero, at: 'far_side' }] }).value!.heroes[1].at).toBe('far_side');
    expect(read({ ...minimal, heroes: [hero, hero, hero] }).problems).toEqual([
      'heroes: a fight has two heroes at most.',
    ]);
  });

  it('allows comments, and leaves what looks like one in text alone', () => {
    const text = '{ // one\n "name": "a // b", /* two\n lines */ "x": 1 }';
    expect(JSON.parse(stripJsonComments(text))).toEqual({ name: 'a // b', x: 1 });
    expect(stripJsonComments(text).split('\n')).toHaveLength(3);
  });

  it('says when a file is not readable at all', () => {
    expect(readCombatScenario('{ "game": ').problems[0]).toContain("can't be read");
  });
});

describe('reading a hero', () => {
  it('takes two classes in order', () => {
    const { value, problems } = readHeroBuild(JSON.stringify({
      classes: [{ class: 'Soldier', levels: 5 }, { class: 'Jedi Guardian', levels: 13 }],
      feats: ['FEAT_FLURRY', 28],
    }));
    expect(problems).toEqual([]);
    expect(value!.classes.map((entry) => entry.levels)).toEqual([5, 13]);
    expect(value!.feats).toEqual(['FEAT_FLURRY', 28]);
  });

  it('refuses both ways of giving the class', () => {
    expect(readHeroBuild(JSON.stringify({ class: 'Scout', level: 1, classes: [{ class: 'Scout', levels: 1 }] })).problems).toHaveLength(1);
  });
});
