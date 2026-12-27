/**
 * When creatures look around, how far, and what follows from noticing someone.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

let gameKey = 'k1';
let party: any[] = [];
let mode = 1;
let nextId = 1;
const ranges: any[] = [];
ranges[11] = { primaryRange: 20, secondaryRange: 20 };
ranges[12] = { primaryRange: 250, secondaryRange: 20 };
ranges[18] = { primaryRange: 35, secondaryRange: 20 };
jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/runtime/context', () => ({
  getDefaultRuntimeContext: () => ({
    isReadyToProcessEvents: () => true, getParty: () => party, getGameKey: () => gameKey,
    getCurrentPlayer: () => party[0], getMode: () => mode, getSWRuleSet: () => ({ ranges }),
  }),
}));

import { Vector3 } from '@math';
import { CreaturePerceptionService } from '@engine/module/creature/CreaturePerceptionService';
import { CreatureConcealment } from '@engine/module/creature/CreatureConcealment';
import { GameObjectPerceptionService } from '@engine/module/game-object/GameObjectPerceptionService';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameEffectSetStateType } from '@core/enums/effects/GameEffectSetStateType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { PerceptionMask } from '@engine/enums/engine/PerceptionMask';

function makeCreature(x: number): any {
  const creature: any = {
    id: nextId++, position: new Vector3(x, 0, 0), effects: [], perceptionList: [], perceptionTimer: 0, spawned: true,
    objectType: GameObjectType.GameObject | GameObjectType.Creature,
    perceptionRange: { primaryRange: 9, secondaryRange: 8 }, combatData: { combatState: false },
    isDead: () => false, isHostile: (other: any) => party.includes(creature) !== party.includes(other), sight: true, hidden: false, opacity: 1,
    hasLineOfSight: () => creature.sight, resetExcitedDuration: jest.fn(),
    isStealthedOrInvisible: () => creature.hidden, isInvisibleToObserver: () => false,
    isPartyMember: () => party.includes(creature), hasEffect: () => false,
    doSpotDetection: (target: any) => !target.hidden, doListenDetection: (target: any) => !target.hidden,
    removeEffect: (effect: any) => { creature.effects = creature.effects.filter((e: any) => e !== effect); },
    setOpacity: (value: number) => { creature.opacity = value; },
    notifyPerceptionSeenObject: (o: unknown, on: boolean) => mark(o, on, PerceptionMask.SEEN),
    notifyPerceptionHeardObject: (o: unknown, on: boolean) => mark(o, on, PerceptionMask.HEARD),
  };
  const mark = (object: unknown, on: boolean, bit: number) => {
    let entry = creature.perceptionList.find((e: any) => e.object === object);
    if(!entry) creature.perceptionList.push(entry = { object, data: 0 });
    entry.data = on ? entry.data | bit : entry.data & ~bit;
  };
  const range = new GameObjectPerceptionService(creature);
  creature.getPerceptionRangePrimary = () => range.getPerceptionRangePrimary();
  creature.getPerceptionRangeSecondary = () => range.getPerceptionRangeSecondary();
  const service = new CreaturePerceptionService(creature);
  creature.service = service;
  creature.hasNoticed = (o: any) => service.hasNoticed(o);
  creature.sees = (o: any) => service.hasSeenObject(o);
  creature.tick = (delta: number) => service.updatePerceptionList(delta);
  return creature;
}

describe('noticing others', () => {
  let leader: any, companion: any, guard: any, stranger: any, area: any;
  beforeEach(() => {
    gameKey = 'k1';
    mode = EngineMode.INGAME;
    leader = makeCreature(0);
    leader.isPC = 1;
    companion = makeCreature(1);
    guard = makeCreature(5);
    stranger = makeCreature(7);
    party = [leader, companion];
    area = { creatures: [guard, stranger], triggers: [], stealthXPEnabled: 1, loseStealthXP: jest.fn() };
    for(const creature of [leader, companion, guard, stranger]) creature.area = area;
  });

  it('looks at everyone at once, and at the party on every update after that', () => {
    leader.position.x = stranger.position.x = 100;
    guard.tick(0.02);
    expect([guard.sees(leader), guard.sees(stranger)]).toEqual([false, false]);
    leader.position.x = 0;
    stranger.position.x = 7;
    guard.tick(0.02);
    expect([guard.sees(leader), guard.sees(stranger)]).toEqual([true, false]);
    guard.tick(3.9);
    expect(guard.sees(stranger)).toBe(false);
    guard.tick(0.1);
    expect(guard.sees(stranger)).toBe(true);
  });

  it('looks around from a room that is not being drawn', () => {
    guard.room = { model: { userData: { visActive: false } } };
    guard.tick(0.02);
    expect(guard.sees(leader)).toBe(true);
  });

  it('gives the player character a look five times a second, companions one every four', () => {
    guard.position.x = 400;
    leader.tick(0); companion.tick(0);
    guard.position.x = 5;
    leader.tick(0.1); companion.tick(0.1);
    expect(leader.sees(guard)).toBe(false);
    leader.tick(0.1); companion.tick(3.8);
    expect([leader.sees(guard), companion.sees(guard)]).toEqual([true, false]);
    companion.tick(0.1);
    expect(companion.sees(guard)).toBe(true);
  });

  it('lets whoever leads see through walls, and nobody else', () => {
    leader.sight = companion.sight = false;
    leader.tick(0); companion.tick(0);
    expect([leader.sees(guard), companion.sees(guard)]).toEqual([true, false]);
    party = [companion, leader];
    companion.service.requestLook();
    companion.tick(0);
    expect(companion.sees(guard)).toBe(true);
  });

  it('uses the range for the part a creature plays', () => {
    const far = (creature: any) => creature.getPerceptionRangePrimary();
    expect([far(leader), far(companion), far(guard)]).toEqual([250, 20, 9]);
    guard.combatData.combatState = companion.combatData.combatState = leader.combatData.combatState = true;
    expect([far(leader), far(companion), far(guard)]).toEqual([250, 35, 35]);
  });

  it('does not start a fight just by seeing an enemy', () => {
    guard.tick(0);
    expect(guard.sees(leader)).toBe(true);
    expect(guard.resetExcitedDuration).not.toHaveBeenCalled();
  });

  it('takes stealth experience once, six seconds after noticing the player', () => {
    guard.tick(0);
    for(let i = 0; i < 5; i++) guard.tick(1);
    expect(area.loseStealthXP).not.toHaveBeenCalled();
    for(let i = 0; i < 10; i++) guard.tick(1);
    expect(area.loseStealthXP).toHaveBeenCalledTimes(1);
  });

  it('takes it at once when the guard attacks', () => {
    guard.tick(0);
    guard.service.hurryStealthLoss();
    guard.tick(0.02);
    expect(area.loseStealthXP).toHaveBeenCalledTimes(1);
  });

  describe('a Mind Trick', () => {
    const trick = (state: number) => ({ type: GameEffectType.EffectSetState, getInt: () => state });
    beforeEach(() => {
      gameKey = 'k2';
      guard.effects = [trick(GameEffectSetStateType.MIND_TRICK)];
    });

    it('ends in TSL when an enemy comes within about 3 metres', () => {
      guard.tick(0);
      expect(guard.effects).toHaveLength(1);
      guard.position.x = 3;
      guard.tick(0.02);
      expect(guard.effects).toHaveLength(0);
    });

    it('holds in K1, against a friend, and against someone in stealth', () => {
      guard.position.x = 3;
      party = [leader];
      gameKey = 'k1';
      guard.tick(0);
      gameKey = 'k2';
      const hostile = guard.isHostile;
      guard.isHostile = () => false;
      guard.tick(0.02);
      guard.isHostile = hostile;
      leader.stealthMode = true;
      guard.tick(0.02);
      expect(guard.effects).toHaveLength(1);
    });
  });

  describe('drawing someone in stealth', () => {
    it('fades them out over two seconds, and back once noticed', () => {
      const concealment = new CreatureConcealment(guard);
      concealment.update(0.1);
      guard.hidden = true;
      concealment.update(1);
      expect(guard.opacity).toBeCloseTo(0.5);
      concealment.update(1);
      expect(concealment.isHidden()).toBe(true);
      leader.notifyPerceptionHeardObject(guard, true);
      concealment.update(1);
      expect(concealment.isHidden()).toBe(false);
      concealment.update(1);
      expect(guard.opacity).toBe(1);
    });

    it('keeps them unseen in free look', () => {
      guard.hidden = true;
      mode = EngineMode.FREELOOK;
      const concealment = new CreatureConcealment(guard);
      concealment.update(0.1);
      expect(concealment.isHidden()).toBe(true);
    });

    it('never hides the party, or someone already hidden from the start fading', () => {
      companion.hidden = guard.hidden = true;
      const own = new CreatureConcealment(companion);
      own.update(5);
      expect(own.isHidden()).toBe(false);
      const theirs = new CreatureConcealment(guard);
      theirs.update(0.01);
      expect(theirs.isHidden()).toBe(true);
    });
  });
});
