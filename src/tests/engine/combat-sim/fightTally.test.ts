import { afterEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { FightTally } from '@engine/combat-sim/FightTally';
import type { MoveWatch, SeenMove } from '@engine/combat-sim/MoveWatch';
import type { Creature } from '@engine/module/creature/Creature';
import { scriptCommands } from '@engine/nwscript/scriptCommands';
import { Vector3 } from '@math';

function someone(name: string) {
  const body = {
    hp: 100, held: false, position: new Vector3(), actionQueue: [] as unknown[], combatRound: { roundStarted: false },
    getHP: () => body.hp, getMaxHP: () => 100, isDead: () => body.hp <= 0, isDebilitated: () => body.held, getName: () => name, getTag: () => name,
  };
  return body;
}
const cast = (...all: ReturnType<typeof someone>[]) => all as unknown as Creature[];

/** A script giving one command, as the listener is told of it. */
function command(name: string, caller: object, script = 'boss') {
  scriptCommands.listener!({ name: script, caller, nwscript: { actionsMap: [{ name }] } } as never, { action: 0 } as never, [], undefined, false);
}

function start(heroes: Creature[]) {
  const seen: SeenMove[] = [];
  const moves = { seen, active: seen, behind: (_at: number, foe?: unknown) => (foe ? seen.at(-1) : undefined) } as unknown as MoveWatch;
  return { seen, tally: new FightTally(heroes, moves) };
}

describe('counting what happens in a fight', () => {
  afterEach(() => { scriptCommands.listener = null; });

  it('tells a move, another script and plain blows apart', () => {
    const [hero, malak] = [someone('Ann'), someone('malak')];
    const { seen, tally } = start(cast(hero));
    tally.tick(0, cast(malak));
    hero.hp -= 10;
    // A script that only asks something did not do that.
    command('GetIsObjectValid', malak);
    hero.hp -= 20;
    command('ApplyEffectToObject', malak);
    seen.push({ name: 'Sweep', foe: malak } as unknown as SeenMove);
    hero.hp -= 30;
    command('ApplyEffectToObject', malak);
    hero.hp -= 5;
    tally.tick(1, cast(malak));
    const { heroes: [{ lostTo, health }], moves } = tally.result(1, 'won', 1);
    expect(lostTo).toEqual({ Attacks: 15, 'Script boss': 20, Sweep: 30 });
    expect(moves).toEqual({ Sweep: { times: 1, hits: 1 } });
    expect(health).toBe(35);
  });

  it('counts again from where healing left them', () => {
    const hero = someone('Ann');
    const { tally } = start(cast(hero));
    for (const hp of [60, 90, 80]) {
      hero.hp = hp;
      tally.tick(0, []);
    }
    expect(tally.result(1, 'won', 1).heroes[0].lostTo).toEqual({ Attacks: 50 });
  });

  it('takes the longest time in one go that a hero was helpless or a foe did nothing', () => {
    const [hero, malak] = [someone('Ann'), someone('malak')];
    const { tally } = start(cast(hero));
    const states = [[0, true, false], [2, true, false], [3, false, true], [4, true, false], [5, true, false], [6, false, false]] as const;
    for (const [at, held, busy] of states) {
      hero.held = held;
      malak.combatRound.roundStarted = busy;
      tally.tick(at, cast(malak));
    }
    const result = tally.result(1, 'won', 6);
    expect(result.heroes[0].helpless).toBe(2);
    expect(result.foes[0].idle).toBe(2);
  });

  it('leaves someone else who listens to scripts in place', () => {
    const other = jest.fn();
    scriptCommands.listener = other as never;
    const { tally } = start([]);
    command('GetIsObjectValid', {});
    expect(other).toHaveBeenCalledTimes(1);
    tally.stop();
    expect(scriptCommands.listener).toBe(other);
  });
});
