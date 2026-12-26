/**
 * Spotting mines, and trapped doors and containers, by Awareness.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

let gameKey = 'k1';
let reputation = 0;
let party: any[] = [];
const mockPause = jest.fn();
jest.mock('@core/utility/Dice', () => ({ Dice: { roll: () => 4 } }));
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));
jest.mock('@engine/runtime/GameState', () => ({ GameState: {
  get GameKey(){ return gameKey === 'k2' ? 'TSL' : 'KOTOR'; },
  SWRuleSet: { currentDifficulty: 1 },
  FactionManager: { GetReputation: () => reputation },
  AutoPauseManager: { SignalAutoPauseEvent: (...args: unknown[]) => mockPause(...args) },
} }));
jest.mock('@engine/runtime/context', () => ({
  getDefaultRuntimeContext: () => ({
    isReadyToProcessEvents: () => true, getParty: () => party, getGameKey: () => gameKey, getCurrentPlayer: () => party[0],
  }),
}));

import { Vector3 } from '@math';
import { CreatureMineSpotting } from '@engine/module/creature/CreatureMineSpotting';
import { GameObjectTrapService } from '@engine/module/game-object/GameObjectTrapService';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';
import { ModuleTriggerType } from '@core/enums/module/ModuleTriggerType';

let nextId = 1;
function makeCreature(awareness: number): any {
  const creature: any = {
    id: nextId++, objectType: GameObjectType.GameObject | GameObjectType.Creature, factionId: 2, spawned: true,
    position: new Vector3(), detectMode: true, isDead: () => false, isPartyMember: () => party.includes(creature),
    animationState: { index: ModuleCreatureAnimState.WALKING }, getSkillLevel: () => awareness,
  };
  creature.spotting = new CreatureMineSpotting(creature);
  return creature;
}

function makeTrap(x: number, more: Record<string, unknown> = {}): any {
  const trap: any = {
    id: nextId++, position: new Vector3(x, 0, 0), factionId: 1, trapFlag: true, trapDetectable: true,
    trapDetectDC: 20, trapDetected: false, trapDetectedByIds: [], ...more,
  };
  const service = new GameObjectTrapService(trap);
  trap.setTrapDetectedBy = (creature: any) => service.setTrapDetectedBy(creature);
  trap.isTrapDetectedBy = (creature: any) => service.isTrapDetectedBy(creature);
  return trap;
}
const makeMine = (edge: number, more: Record<string, unknown> = {}) => makeTrap(edge + 30, {
  type: ModuleTriggerType.TRAP, showTrapState: jest.fn(),
  getNearestPoint: (_from: Vector3, out: Vector3) => out.set(edge, 0, 0), ...more,
});

describe('spotting traps', () => {
  let leader: any, companion: any, guard: any, area: any;
  const put = (creature: any, ...triggers: any[]) => { area.triggers = triggers; creature.area = area; };
  beforeEach(() => {
    gameKey = 'k1';
    reputation = 0;
    mockPause.mockClear();
    leader = makeCreature(6);
    companion = makeCreature(0);
    guard = makeCreature(6);
    party = [leader, companion];
    area = { triggers: [], doors: [], placeables: [] };
  });

  it('takes enough Awareness: d10 + 10 while searching', () => {
    const mine = makeMine(5);
    put(companion, mine);
    companion.spotting.update(0.1);
    expect(mine.trapDetected).toBe(false);
    put(leader, mine);
    leader.spotting.update(0.1);
    expect(mine.trapDetected).toBe(true);
    expect(mockPause).toHaveBeenCalledTimes(1);
  });

  it('looks ten times a second, out to 20 m from the nearest edge', () => {
    const near = makeMine(20), far = makeMine(20.5);
    put(leader, near, far);
    leader.spotting.update(0.05);
    expect(near.trapDetected).toBe(false);
    leader.spotting.update(0.05);
    expect([near.trapDetected, far.trapDetected]).toEqual([true, false]);
  });

  it('looks every 3 seconds, 3 m around, with a plain d10 when not searching', () => {
    leader.detectMode = false;
    const easy = makeMine(3, { trapDetectDC: 10 }), hard = makeMine(3, { trapDetectDC: 11 }), far = makeMine(4, { trapDetectDC: 1 });
    put(leader, easy, hard, far);
    leader.spotting.update(2.9);
    expect(easy.trapDetected).toBe(false);
    leader.spotting.update(0.1);
    expect([easy, hard, far].map((mine) => mine.trapDetected)).toEqual([true, false, false]);
  });

  it('counts standing still as searching in KotOR only', () => {
    leader.detectMode = false;
    leader.animationState.index = ModuleCreatureAnimState.IDLE;
    const mine = makeMine(10);
    put(leader, mine);
    gameKey = 'k2';
    leader.spotting.update(3);
    expect(mine.trapDetected).toBe(false);
    gameKey = 'k1';
    leader.spotting.update(0.1);
    expect(mine.trapDetected).toBe(true);
  });

  it('is 5 harder at a run in TSL only', () => {
    leader.lastMoveRan = true;
    const mine = makeMine(5);
    put(leader, mine);
    gameKey = 'k2';
    leader.spotting.update(0.1);
    expect(mine.trapDetected).toBe(false);
    gameKey = 'k1';
    leader.spotting.update(0.1);
    expect(mine.trapDetected).toBe(true);
  });

  it('tells the whole party, but a guard keeps it to itself', () => {
    const mine = makeMine(5);
    put(guard, mine);
    guard.spotting.update(0.1);
    expect(mine.isTrapDetectedBy(guard)).toBe(true);
    expect([mine.trapDetected, mine.isTrapDetectedBy(leader)]).toEqual([false, false]);
    put(leader, mine);
    leader.spotting.update(0.1);
    expect(mine.isTrapDetectedBy(companion)).toBe(true);
  });

  it('covers trapped doors and containers, and leaves others alone', () => {
    const door = makeTrap(5), box = makeTrap(6), plain = makeTrap(4, { trapFlag: false });
    area.doors = [door, plain];
    area.placeables = [box];
    put(leader);
    leader.spotting.update(0.1);
    expect([door, box, plain].map((trap) => trap.trapDetected)).toEqual([true, true, false]);
  });

  it('skips undetectable traps, friends\' traps and those of its own faction', () => {
    const hidden = makeMine(5, { trapDetectable: false }), own = makeMine(5, { factionId: 2 }), other = makeMine(5);
    reputation = 90;
    put(leader, hidden, own, other);
    leader.spotting.update(0.1);
    reputation = 0;
    expect([hidden, own, other].map((mine) => mine.trapDetected)).toEqual([false, false, false]);
    leader.spotting.update(0.1);
    expect([hidden, own, other].map((mine) => mine.trapDetected)).toEqual([false, false, true]);
  });

  it('always knows its own mines and flagged ones', () => {
    const own = makeMine(5, { trapDetectDC: 99, setByPlayerParty: 1 }), flagged = makeMine(5, { trapDetectDC: 99, trapFlagged: true });
    put(companion, own, flagged);
    companion.spotting.update(0.1);
    expect([own.trapDetected, flagged.trapDetected]).toEqual([true, true]);
  });
});
