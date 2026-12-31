import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

const used: { power: number; on: unknown }[] = [];
jest.mock('@engine/pathfinding/openWalkLocation', () => ({
  findOpenWalkLocation: (_area: unknown, from: { x: number; y: number; z: number }, to: { set(x: number, y: number, z: number): void }) => {
    to.set(from.x, from.y, from.z);
    return true;
  },
}));
let wallAt = Infinity;
jest.mock('@engine/pathfinding/walkLineClear', () => ({
  WalkLineHitCode: { Ok: 1, Creature: 2, Fail: 3 },
  hasWalkLineClear: (_area: unknown, from: { x: number }, to: { x: number }) => ({ code: from.x < wallAt && to.x >= wallAt ? 3 : 1 }),
}));
jest.mock('@engine/combat/itemForPower', () => ({ listItemPowers: (hero: { carried: unknown[] }) => hero.carried }));
jest.mock('@engine/runtime/EngineLocation', () => ({ __esModule: true, default: class { constructor(public x: number, public y: number){} } }));
jest.mock('@engine/talents', () => ({ TalentSpell: class { constructor(private readonly id: number){} useTalentOnObject(on: unknown){ used.push({ power: this.id, on }); } } }));
jest.mock('@engine/runtime/GameState', () => ({
  GameState: { SWRuleSet: { spells: [{ label: 'FORCE_POWER_STUN' }, { label: 'FORCE_POWER_HEAL' }, { label: 'SPECIAL_ABILITY_MEDPAC' }, { label: 'FORCE_POWER_PUSH' }] } },
}));

import { HeroDriver } from '@engine/combat-sim/HeroDriver';
import type { MoveWatch, SeenMove } from '@engine/combat-sim/MoveWatch';
import type { HeroDriverKind, ScenarioMove } from '@engine/combat-sim/CombatScenario';
import type { Creature } from '@engine/module/creature/Creature';
import { ActionType } from '@core/enums/actions/ActionType';
import { Vector3 } from '@math';

const [STUN, HEAL, MEDPAC] = [0, 1, 2];

function someone(x = 0, y = 0) {
  const orders: { attack?: unknown; walk?: { x: number; y: number } }[] = [];
  const body = {
    orders, position: new Vector3(x, y, 0), area: {}, destroyed: false, dead: false, held: false, hp: 100, knows: [] as number[], carried: [] as unknown[],
    actionQueue: [] as { type: ActionType }[], combatRound: { roundStarted: false, spellCastRound: false, scheduledActionList: [] as unknown[] },
    isDead: () => body.dead, isDebilitated: () => body.held, getHP: () => body.hp, getMaxHP: () => 100,
    getSpells: () => body.knows.map((id) => ({ id })), canCastKnownSpell: (id: number) => body.knows.includes(id),
    cancelCombat: () => {}, clearAllActions: () => { body.actionQueue = []; },
    playerAttackCreature: (attack: unknown) => { orders.push({ attack }); body.combatRound.roundStarted = true; },
    moveToLocation: (walk: { x: number; y: number }) => { orders.push({ walk }); body.actionQueue = [{ type: ActionType.ActionMoveToPoint }]; },
  };
  return body;
}
type Someone = ReturnType<typeof someone>;
const cast = (all: Someone[]) => all as unknown as Creature[];

function fight(kind: HeroDriverKind, hero: Someone, foes: Someone[], heroes = [hero]) {
  const active: SeenMove[] = [];
  const driver = new HeroDriver(kind, () => cast([hero])[0], { get active() { return active; } } as unknown as MoveWatch);
  return {
    active,
    begin: (move: Partial<ScenarioMove>, center = new Vector3(), on?: Someone) =>
      active.push({ name: 'Move', move: { answer: 'away', reach: 4, ...move }, foe: cast(foes)[0], on: on && cast([on])[0], center, began: 0 }),
    tick: (at: number) => driver.tick(at, cast(foes.filter((foe) => !foe.dead)), cast(heroes)),
  };
}

describe('a hero that plays itself', () => {
  beforeEach(() => { used.length = 0; wallAt = Infinity; jest.spyOn(Math, 'random').mockReturnValue(0.5); });
  afterEach(() => { jest.restoreAllMocks(); });

  it('fights the nearest foe, and orders it once', () => {
    const [hero, far, near] = [someone(), someone(9), someone(3)];
    const { tick } = fight('fight', hero, [far, near]);
    for (const at of [0, 1, 2, 3]) tick(at);
    expect(hero.orders).toEqual([{ attack: near }]);
    near.dead = true;
    tick(4);
    expect(hero.orders.at(-1)).toEqual({ attack: far });
  });

  it('gives the order again when it stands about', () => {
    const [hero, foe] = [someone(), someone(3)];
    const { tick } = fight('fight', hero, [foe]);
    tick(0);
    hero.combatRound.roundStarted = false;
    tick(1);
    expect(hero.orders).toHaveLength(1);
    tick(2);
    expect(hero.orders).toHaveLength(2);
  });

  it('can do nothing while it is held or down', () => {
    const [hero, foe] = [someone(), someone(3)];
    const { tick } = fight('careful', hero, [foe]);
    hero.held = true;
    tick(0);
    hero.held = false;
    hero.dead = true;
    tick(1);
    expect(hero.orders).toEqual([]);
  });

  it('steps out of a move after a moment, and fights on when it is over', () => {
    const [hero, foe] = [someone(1), someone(0)];
    const { active, begin, tick } = fight('careful', hero, [foe]);
    tick(0);
    begin({ reach: 4 });
    tick(0.25);
    expect(hero.orders).toHaveLength(1);
    tick(1);
    const { walk } = hero.orders[1];
    expect(Math.hypot(walk!.x, walk!.y)).toBeGreaterThan(4);
    hero.position.set(walk!.x, walk!.y, 0);
    hero.actionQueue = [];
    tick(2);
    expect(hero.orders).toHaveLength(2);
    active.length = 0;
    tick(3);
    expect(hero.orders.at(-1)).toEqual({ attack: foe });
  });

  it('does not step out through a wall', () => {
    const [hero, foe] = [someone(1), someone(0)];
    const { begin, tick } = fight('careful', hero, [foe]);
    wallAt = 2;
    begin({ reach: 4 });
    tick(0);
    tick(1);
    const { walk } = hero.orders.at(-1)!;
    expect(walk!.x).toBeLessThan(2);
    expect(Math.hypot(walk!.x, walk!.y)).toBeGreaterThan(4);
  });

  it('gets clear of a second move that begins while it is clear of the first', () => {
    const [hero, foe] = [someone(6), someone(7)];
    const { begin, tick } = fight('careful', hero, [foe]);
    begin({ reach: 5 });
    tick(0);
    begin({ reach: 4 }, new Vector3(7, 0, 0));
    tick(1);
    tick(2);
    const { walk } = hero.orders.at(-1)!;
    expect(Math.hypot(walk!.x, walk!.y)).toBeGreaterThanOrEqual(5);
    expect(Math.hypot(walk!.x - 7, walk!.y)).toBeGreaterThanOrEqual(4);
  });

  it('comes close when that is what helps', () => {
    const [hero, foe] = [someone(9), someone(0)];
    const { begin, tick } = fight('careful', hero, [foe]);
    begin({ answer: 'close', reach: 4 });
    tick(0);
    tick(1);
    expect(hero.orders.at(-1)!.walk!.x).toBeCloseTo(1.5);
  });

  it('stuns the foe when it can, and else gets away or hits on', () => {
    const [jedi, soldier, other, foe] = [someone(1), someone(1), someone(1), someone(0)];
    jedi.knows = [STUN];
    for (const [hero, answer] of [[jedi, 'stop'], [soldier, 'stop'], [other, 'hurt']] as const) {
      const { begin, tick } = fight('careful', hero, [foe]);
      begin({ answer });
      tick(0);
      tick(1);
    }
    expect(used).toEqual([{ power: STUN, on: foe }]);
    expect(soldier.orders.at(-1)).toHaveProperty('walk');
    expect(other.orders).toEqual([{ attack: foe }]);
  });

  it('leaves a move that is meant for the other hero to them', () => {
    const [hero, friend, foe] = [someone(1), someone(1, 1), someone(0)];
    const { begin, tick } = fight('careful', hero, [foe], [hero, friend]);
    begin({}, new Vector3(), friend);
    tick(0);
    tick(1);
    expect(hero.orders).toEqual([{ attack: foe }]);
  });

  it('does nothing about moves when it only fights, and is late when it is clumsy', () => {
    const [brute, clumsy, foe] = [someone(1), someone(1), someone(0)];
    const one = fight('fight', brute, [foe]);
    const two = fight('clumsy', clumsy, [foe]);
    for (const { begin, tick } of [one, two]) {
      begin({});
      tick(0);
      tick(1);
    }
    expect([brute, clumsy].map(({ orders }) => orders.length)).toEqual([1, 1]);
    one.tick(3);
    two.tick(3);
    expect(brute.orders).toHaveLength(1);
    expect(clumsy.orders.at(-1)).toHaveProperty('walk');
  });

  it('heals when it is hurt, from its things before its powers, and not again at once', () => {
    const [hero, foe] = [someone(), someone(3)];
    const scheduleItemCastSpell = jest.fn();
    hero.hp = 30;
    hero.knows = [HEAL];
    hero.carried = [{ item: { scheduleItemCastSpell }, spellId: MEDPAC, propertyIndex: 0 }];
    const { tick } = fight('fight', hero, [foe]);
    tick(0);
    expect(scheduleItemCastSpell).toHaveBeenCalledWith(hero, hero, MEDPAC, { isUserAction: true, activePropertyIndex: 0 });
    tick(1);
    expect(scheduleItemCastSpell).toHaveBeenCalledTimes(1);
    hero.carried = [];
    tick(7);
    expect(used).toEqual([{ power: HEAL, on: hero }]);
  });

  it('gives up on a way that is blocked, and does not try it again', () => {
    const [first, second, foe] = [someone(-2), someone(-2, 1), someone(0)];
    const { tick } = fight('careful', second, [foe], [first, second]);
    tick(0);
    expect(second.orders).toHaveLength(1);
    expect(second.orders[0]).toHaveProperty('walk');
    // Getting there, only slowly.
    for (const at of [0.5, 1, 1.5, 2]) {
      second.position.x += 0.4;
      tick(at);
    }
    expect(second.orders).toHaveLength(1);
    for (let at = 2.25; at <= 12; at += 0.25) tick(at);
    expect(second.orders).toHaveLength(2);
    expect(second.orders[1]).toEqual({ attack: foe });
  });

  it('goes round the foe as the second of two, once the first is there', () => {
    const [first, second, foe] = [someone(-9), someone(-2), someone(0)];
    const { tick } = fight('careful', second, [foe], [first, second]);
    tick(0);
    expect(second.orders).toEqual([{ attack: foe }]);
    first.position.set(-2, 0, 0);
    tick(1);
    expect(second.orders.at(-1)!.walk!.x).toBeCloseTo(2);
  });
});
