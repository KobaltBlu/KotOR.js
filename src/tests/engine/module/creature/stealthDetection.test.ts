/**
 * Spotting and hearing a creature in stealth.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

let gameKey = 'k1';
let wall: { thickness: number, oneSided?: boolean } | undefined;
jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/runtime/context', () => ({
  getDefaultRuntimeContext: () => ({
    isReadyToProcessEvents: () => true, getParty: () => [] as unknown[],
    getGameKey: () => gameKey, getCurrentPlayer: () => player,
  }),
}));
jest.mock('@engine/pathfinding/visualLos', () => ({
  hasVisualLos: (_area: unknown, from: { x: number }, to: { x: number }, options: any) => {
    if(!wall || (wall.oneSided && from.x > to.x)) return true;
    options.hitPoint.set(from.x < to.x ? 5 : 5 + wall.thickness, 0, 0);
    return false;
  },
}));

import { Vector3 } from '@math';
import { CreaturePerceptionService } from '@engine/module/creature/CreaturePerceptionService';
import { PerceptionMask } from '@engine/enums/engine/PerceptionMask';
import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { SkillType } from '@core/enums/nwscript/SkillType';

let player: any;

function makeCreature(x: number, stealth: number, awareness: number): any {
  const creature: any = {
    position: new Vector3(x, 0, 0), effects: [], perceptionList: [], perceptionTimer: 3, spawned: true,
    detectMode: true, blindSpot: 120, stealthMode: false, combatData: { combatState: false },
    animationState: { index: ModuleCreatureAnimState.WALKING, animation: { stationary: false } },
    isDead: () => false, isHostile: () => false, clearHostileActionsVersus: jest.fn(), hasLineOfSight: () => creature.sight, sight: true,
    getPerceptionRangePrimary: () => 20, getPerceptionRangeSecondary: () => 20,
    getFacingVector: () => new Vector3(creature.facing, 0, 0), facing: 1,
    getSkillLevel: (skill: number) => skill === SkillType.STEALTH ? stealth : awareness,
    getAppearance: () => ({ sizecategory: creature.size }), size: 3,
    hasEffect: (type: number) => creature.effects.some((e: any) => e.type === type),
    notifyPerceptionSeenObject: (o: unknown, on: boolean) => mark(o, on, PerceptionMask.SEEN),
    notifyPerceptionHeardObject: (o: unknown, on: boolean) => mark(o, on, PerceptionMask.HEARD),
  };
  const mark = (object: unknown, on: boolean, bit: number) => {
    let entry = creature.perceptionList.find((e: any) => e.object === object);
    if(!entry) creature.perceptionList.push(entry = { object, data: 0 });
    entry.data = on ? entry.data | bit : entry.data & ~bit;
  };
  const service = new CreaturePerceptionService(creature);
  for(const name of ['isStealthedOrInvisible', 'isInvisibleToObserver', 'doSpotDetection', 'doListenDetection', 'getHideDice', 'hasSeenObject']){
    creature[name] = (...args: unknown[]) => (service as any)[name](...args);
  }
  creature.service = service;
  creature.look = (delta = 0) => {
    service.requestLook();
    service.updatePerceptionList(delta);
    return creature.perceptionList[0]?.data ?? 0;
  };
  return creature;
}

/** The lowest Awareness that notices the target, all dice being equal. */
function needed(check: 'doSpotDetection' | 'doListenDetection', guard: any): number {
  for(let awareness = -40; awareness <= 80; awareness++){
    guard.getSkillLevel = () => awareness;
    if(guard[check](player)) return awareness;
  }
  return NaN;
}

describe('stealth detection', () => {
  let guard: any;
  beforeEach(() => {
    gameKey = 'k1';
    wall = undefined;
    player = makeCreature(5, 20, 0);
    player.stealthMode = true;
    guard = makeCreature(0, 0, 10);
    guard.area = player.area = { creatures: [player], triggers: [], flags: 0, modListenCheck: 0 };
    guard.service.detectionDice.spot = guard.service.detectionDice.listen = 10;
    player.service.detectionDice.hideFromSight = player.service.detectionDice.hideFromHearing = 10;
  });

  it('can be noticed at all, by someone good enough', () => {
    expect(needed('doSpotDetection', guard)).toBe(21);
    expect(needed('doListenDetection', guard)).toBe(22); // 5 m away costs hearing 1
  });

  it('cannot hear someone under a silence effect', () => {
    guard.getSkillLevel = () => 80;
    expect(guard.doListenDetection(player)).toBe(true);
    player.effects.push({ type: GameEffectType.EffectSilence });
    expect(guard.doListenDetection(player)).toBe(false);
  });

  it('counts combat and standing still', () => {
    guard.combatData.combatState = true;
    expect(needed('doSpotDetection', guard)).toBe(31);
    guard.combatData.combatState = false;
    player.animationState.animation.stationary = true;
    expect(needed('doSpotDetection', guard)).toBe(26);
    guard.animationState.animation.stationary = true;
    expect(needed('doSpotDetection', guard)).toBe(21);
  });

  it('is harder from behind, by 5 in K1 and 10 across the TSL blind spot', () => {
    guard.facing = -1;
    expect(needed('doSpotDetection', guard)).toBe(26);
    gameKey = 'k2';
    expect(needed('doSpotDetection', guard)).toBe(31);
    guard.getFacingVector = () => new Vector3(-0.6, 0.8, 0);
    expect(needed('doSpotDetection', guard)).toBe(31);
    guard.blindSpot = 60;
    expect(needed('doSpotDetection', guard)).toBe(21);
  });

  it('gives no bonus from behind to anyone but the player', () => {
    guard.facing = -1;
    const npc = player;
    player = makeCreature(9, 0, 0);
    guard.getSkillLevel = () => 21;
    expect(guard.doSpotDetection(npc)).toBe(true);
  });

  it('makes a running TSL guard less watchful', () => {
    guard.lastMoveRan = true;
    expect(needed('doSpotDetection', guard)).toBe(21);
    gameKey = 'k2';
    expect(needed('doSpotDetection', guard)).toBe(26);
  });

  it('hears less through walls, more where the area carries sound, and small things poorly', () => {
    wall = { thickness: 2.5 };
    expect(needed('doListenDetection', guard)).toBe(32);
    // Met from one side only, 5 m from the middle of the map.
    wall.oneSided = true;
    expect(needed('doListenDetection', guard)).toBe(47);
    wall.oneSided = false;
    guard.area.flags = 1;
    expect(needed('doListenDetection', guard)).toBe(24);
    wall = undefined;
    guard.area.modListenCheck = 5;
    expect(needed('doListenDetection', guard)).toBe(17);
    player.size = 2;
    expect(needed('doListenDetection', guard)).toBe(21);
  });

  it('halves awareness when not searching', () => {
    guard.detectMode = false;
    expect(needed('doSpotDetection', guard)).toBe(42);
  });

  it('hides with 11 to 20 and searches with 1 to 20, kept for 20 seconds', () => {
    const hide = new Set<number>(), spot = new Set<number>();
    for(let i = 0; i < 600; i++){
      player.look(20); guard.look(20);
      hide.add(player.getHideDice().hideFromSight); spot.add(guard.getHideDice().spot);
    }
    expect([Math.min(...hide), Math.max(...hide)]).toEqual([11, 20]);
    expect([Math.min(...spot), Math.max(...spot)]).toEqual([1, 20]);
    guard.look(20);
    const kept = { ...guard.getHideDice() };
    for(let i = 0; i < 6; i++) guard.look(3);
    expect(guard.getHideDice()).toEqual(kept);
  });

  it('stays seen after entering stealth in plain view, until out of sight', () => {
    player.stealthMode = false;
    expect(guard.look() & PerceptionMask.SEEN).toBeTruthy();
    guard.getSkillLevel = () => -50;
    player.stealthMode = true;
    expect(guard.look() & PerceptionMask.SEEN).toBeTruthy();
    guard.sight = false;
    expect(guard.look()).toBe(0);
    guard.sight = true;
    expect(guard.look()).toBe(0);
  });

  it('only hears an invisible creature within weapon reach', () => {
    player.stealthMode = false;
    player.effects.push({ type: GameEffectType.EffectInvisibility, getInt: (i: number) => i === 0 ? 1 : 0 });
    expect(guard.look()).toBe(0);
    player.position.x = 1;
    expect(guard.look()).toBe(PerceptionMask.HEARD);
  });

  it('drops its orders against someone who turns invisible, once', () => {
    player.stealthMode = false;
    guard.look();
    player.effects.push({ type: GameEffectType.EffectInvisibility, getInt: (i: number) => i === 0 ? 1 : 0 });
    guard.look();
    guard.look();
    expect(guard.clearHostileActionsVersus).toHaveBeenCalledTimes(1);
    expect(guard.perceptionList[0].data & PerceptionMask.UNSEEABLE).toBeTruthy();
    player.effects.length = 0;
    expect(guard.look() & PerceptionMask.UNSEEABLE).toBe(0);
  });

  it('is only fooled by invisibility meant for its race', () => {
    const only = (race: number) => [{ type: GameEffectType.EffectInvisibility, getInt: (i: number) => [1, race][i] ?? 0 }];
    guard.race = 6;
    player.effects = only(6);
    expect(guard.isInvisibleToObserver(player)).toBe(true);
    player.effects = only(5);
    expect(guard.isInvisibleToObserver(player)).toBe(false);
  });
});
