import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: { TwoDAManager: { datatables: new Map() }, module: { area: { placeables: [] as unknown[] } } } }));

import { MoveWatch } from '@engine/combat-sim/MoveWatch';
import type { ScenarioMove } from '@engine/combat-sim/CombatScenario';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { TwoDAObject } from '@core/resource/TwoDAObject';
import { GameState } from '@engine/runtime/GameState';
import { Vector3 } from '@math';

const { area } = GameState.module as unknown as { area: { placeables: object[] } };

function someone(tag: string, x = 0) {
  return {
    position: new Vector3(x, 0, 0), effects: [] as object[], destroyed: false, dead: false,
    getTag: () => tag, getTemplateResRef: () => tag, isDead(): boolean { return this.dead; },
  };
}
const shown = (type: GameEffectType, visual: number, from?: object) => ({ type, getInt: () => visual, getObject: () => from });
const glow = (visual: number) => shown(GameEffectType.EffectVisualEffect, visual);
const watch = (moves: Record<string, Partial<ScenarioMove>>) => new MoveWatch(moves as Record<string, ScenarioMove>);
type People = Parameters<MoveWatch['tick']>[1];
const people = (...all: object[]) => all as unknown as People;

const sweep = { visual: 'VFX_DUR_SHIELD_GREEN_01', answer: 'away' as const, reach: 4 };

describe('telling a foe\'s moves by what is seen of them', () => {
  beforeEach(() => {
    area.placeables = [];
    // Its rows have gaps in their numbers, so a place in the table is not a number.
    const table = new TwoDAObject();
    table.rows = { 0: { __rowlabel: '10', label: 'VFX_OTHER' }, 1: { __rowlabel: '2044', label: 'VFX_DUR_SHIELD_GREEN_01' } };
    GameState.TwoDAManager.datatables.set('visualeffects', table);
  });

  it('sees one begin and end with the glow it is named by', () => {
    const malak = someone('malak');
    const moves = watch({ Sweep: sweep });
    moves.tick(0, people(malak), []);
    expect(moves.active).toEqual([]);
    malak.effects.push(glow(1), glow(2044));
    moves.tick(1, people(malak), []);
    moves.tick(2, people(malak), []);
    expect(moves.active).toMatchObject([{ name: 'Sweep', foe: malak, began: 1 }]);
    malak.effects = [];
    moves.tick(3, people(malak), []);
    expect(moves.active).toEqual([]);
    expect(moves.seen).toMatchObject([{ began: 1, ended: 3 }]);
  });

  it('knows whom a beam is for, and who sent it', () => {
    const [malak, other, hero] = [someone('malak'), someone('other'), someone('hero')];
    hero.effects.push(shown(GameEffectType.EffectBeam, 2044, malak));
    const moves = watch({ Drain: { ...sweep, by: 'MALAK' }, Other: { ...sweep, by: 'other' } });
    moves.tick(0, people(malak, other), people(someone('first'), hero));
    expect(moves.active).toMatchObject([{ name: 'Drain', foe: malak, on: hero }]);
  });

  it('puts the middle of what is on the floor in between all of it, and leaves out what stood there before', () => {
    area.placeables = [someone('spot', 100)];
    const moves = watch({ Storm: { marker: 'spot', answer: 'away', reach: 5, lasts: 2 } });
    moves.tick(0, people(someone('malak')), []);
    expect(moves.active).toEqual([]);
    area.placeables.push(someone('spot', 4), someone('spot', 8));
    moves.tick(1, people(someone('malak')), []);
    expect(moves.active[0].center.x).toBeCloseTo(6);
  });

  it('ends a move after its time, and does not begin it again while the sign is still there', () => {
    const malak = someone('malak');
    malak.effects.push(glow(2044));
    const moves = watch({ Sweep: { ...sweep, lasts: 2 } });
    for (const at of [0, 1, 2, 3]) moves.tick(at, people(malak), []);
    expect(moves.active).toEqual([]);
    malak.effects = [];
    moves.tick(4, people(malak), []);
    malak.effects.push(glow(2044));
    moves.tick(5, people(malak), []);
    expect(moves.seen.map(({ began }) => began)).toEqual([0, 5]);
  });

  it('ends with the foe, and stands behind what happens until shortly after', () => {
    const malak = someone('malak');
    malak.effects.push(glow(2044));
    const moves = watch({ Sweep: sweep });
    moves.tick(0, people(malak), []);
    malak.dead = true;
    moves.tick(1, people(), []);
    expect(moves.behind(1.5)?.name).toBe('Sweep');
    expect(moves.behind(5)).toBeUndefined();
  });

  it('says so when the game has no such effect', () => {
    expect(watch({ Sweep: { ...sweep, visual: 'VFX_NOT_THERE' } }).notes[0]).toContain('VFX_NOT_THERE');
    expect(watch({ Sweep: { ...sweep, visual: 1 } }).notes).toHaveLength(1);
    expect(watch({ Sweep: { ...sweep, visual: 2044 } }).notes).toEqual([]);
  });
});
