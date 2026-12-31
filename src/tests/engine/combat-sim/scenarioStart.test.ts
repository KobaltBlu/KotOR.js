import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { ScenarioStart } from '@engine/combat-sim/ScenarioStart';
import { readCombatScenario } from '@engine/combat-sim/readCombatScenario';

const RIGHT_HAND = 0x10;

function someone(held: object | undefined, melee: object | undefined, ranged?: object) {
  return {
    spawned: true,
    getTag: () => 'Boss',
    equipment: { RIGHTHAND: held },
    equipmentService: {
      findMostDamagingMelee: () => melee && { item: melee, slot: RIGHT_HAND },
      findMostDamagingRanged: () => ranged,
    },
    equipItem: jest.fn(async () => undefined),
  };
}

function begin(creature: ReturnType<typeof someone>) {
  const { value } = readCombatScenario(JSON.stringify({
    game: 'k1', module: 'x', heroes: [{ build: { classes: [{ class: 'Soldier', levels: 1 }] } }], start: { armed: ['boss'] },
  }));
  (GameState as { module: unknown }).module = { area: { creatures: [creature] } };
  const start = new ScenarioStart(value!);
  start.applyToArrivals();
  return start;
}

describe('a creature that starts with its weapon drawn', () => {
  afterEach(() => { (GameState as { module: unknown }).module = undefined; });
  const [saber, blaster] = [{}, {}];

  it('draws its best melee weapon, once', () => {
    const boss = someone(undefined, saber, blaster);
    const start = begin(boss);
    start.applyToArrivals();
    expect(boss.equipItem.mock.calls).toEqual([[RIGHT_HAND, saber]]);
    expect(start.waitingFor).toEqual([]);
  });

  it('draws a ranged weapon when it has no other', () => {
    const boss = someone(undefined, undefined, blaster);
    begin(boss);
    expect(boss.equipItem.mock.calls).toEqual([[RIGHT_HAND, blaster]]);
  });

  it('keeps what it already holds, and is noted when it has nothing', () => {
    const ready = someone(saber, saber);
    expect(begin(ready).notes).toEqual([]);
    expect(ready.equipItem).not.toHaveBeenCalled();
    expect(begin(someone(undefined, undefined)).notes).toEqual(['Boss has no weapon to draw.']);
  });
});
