/**
 * Mines on doors and placeables. Someone the object is not friendly to sets
 * the mine off by touching or attacking it. In TSL a mine set on a door is
 * also a breaching charge: after three seconds it goes off against the lock,
 * and a beaten door opens a second later.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const messages: string[] = [];
const queued: any[] = [];
let now = 0;

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    GameKey: 'TSL',
    SWRuleSet: { currentDifficulty: 1 },
    PartyManager: { getCurrentPlayer: () => ({ getTotalClassLevel: () => 10 }) },
    TLKManager: { GetStringById: (id: number) => ({ getDisplayText: () => ({
      128533: 'Failed', 128534: 'Succeeded',
      128535: '<CUSTOM1>: <CUSTOM2> ( <CUSTOM3> + <CUSTOM4>/2 + <CUSTOM5> ) VS <CUSTOM6>',
    } as Record<number, string>)[id] }) },
    GameEventFactory: {
      get EventSignalEvent(){ return jest.requireActual<any>('@engine/events/EventSignalEvent').EventSignalEvent; },
    },
    GameObjectManager: { GetObjectById: (): unknown => undefined },
    module: {
      timeManager: {
        pauseDay: 0, get pauseTime(){ return now; },
        getFutureTimeFromSeconds: (s: number) => ({ pauseDay: 0, pauseTime: now + s * 1000 }),
      },
      addEvent: (e: unknown) => { queued.push(e); },
    },
  },
}));
jest.mock('@engine/managers/FeedbackMessageManager', () => ({
  FeedbackMessageManager: {
    AddMessage: (m: string) => { messages.push(m); },
    SendFeedbackMessage: (id: number) => { messages.push(`#${id}`); },
  },
}));
jest.mock('@engine/effects/hasteSlow', () => ({ hasImmunityType: (c: any) => !!c.trapImmune }));
for(const kind of ['Creature', 'Door', 'Placeable', 'Trigger']){
  jest.doMock(`@engine/module/guards/is${kind}`, () => ({ [`is${kind}`]: (o: any) => o?.kind === kind }));
}
jest.doMock('@engine/module/guards/isGameObject', () => ({ isGameObject: (o: any) => !!o?.kind }));

import type * as MinedObject from '@engine/actions/minedObject';
import type * as LockPicking from '@engine/actions/lockPicking';
import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { CombatActionType } from '@core/enums/combat/CombatActionType';

const mines = require('@engine/actions/minedObject') as typeof MinedObject;
const { getOpenLockDC } = jest.requireActual<typeof LockPicking>('@engine/actions/lockPicking');
const { EventSignalEvent } = require('@engine/events/EventSignalEvent');

/** Run everything due by `ms`. */
function advanceTo(ms: number){
  for(;;){
    const next = queued.filter((e) => e.time <= ms).sort((a, b) => a.time - b.time)[0];
    if(!next) break;
    queued.splice(queued.indexOf(next), 1);
    now = Math.max(now, next.time);
    next.execute();
  }
  now = ms;
}

function creature(overrides: any = {}){
  return {
    kind: 'Creature', id: 1, faction: { id: 1 }, skill: 0, party: false,
    position: { distanceTo: () => 1 },
    isPartyMember(){ return this.party; }, getSkillLevel(){ return this.skill; }, ...overrides,
  } as any;
}
const player = (overrides: any = {}) => creature({ party: true, faction: { id: 0 }, ...overrides });

function mined(kind: 'Door' | 'Placeable', overrides: any = {}){
  const script = { run: jest.fn(), enteringObject: undefined as any };
  const object: any = {
    kind, id: 2, faction: { id: 5 }, reputation: 50, openLockDC: 28, openLockDiff: 4,
    locked: true, trapFlag: true, trapOneShot: true, open: false, script,
    linkedToObject: { kind: 'Trigger', detonate: jest.fn() },
    combatData: {}, position: {},
    getReputation(){ return this.reputation; },
    getScriptInstance(hook: string){ return /TrapTriggered/i.test(hook) ? script : undefined; },
    setLocked(l: boolean){ this.locked = l; }, isOpen(){ return this.open; },
    openDoor(){ this.open = true; }, unlock(){ this.locked = false; }, ...overrides,
  };
  object.mine = object.linkedToObject;
  return object;
}

beforeEach(() => {
  queued.length = 0; messages.length = 0; now = 0;
  (GameState as any).GameKey = GameEngineType.TSL;
  (GameState as any).SWRuleSet.currentDifficulty = 1;
});

describe('TSL breaching mine', () => {
  it('blows after three seconds and opens a beaten door a second later', () => {
    const door = mined('Door');
    mines.startMineFuse(door, player({ skill: 10 }), 15); // 20 + 5 + 3 = 28
    advanceTo(2999);
    expect(door.mine.detonate).not.toHaveBeenCalled();
    advanceTo(3000);
    expect(door.mine.detonate).toHaveBeenCalledTimes(1);
    expect(door.trapFlag).toBe(false);
    expect(door.script.run).not.toHaveBeenCalled();
    expect(messages).toEqual(['Succeeded: 28 ( 20 + 10/2 + 3 ) VS 28']);
    expect([door.locked, door.open]).toEqual([true, false]);
    advanceTo(4000);
    expect([door.locked, door.open]).toEqual([false, true]);
  });

  it('is spent on a lock it cannot beat, which stays shut', () => {
    const door = mined('Door', { openLockDC: 29 });
    mines.startMineFuse(door, player({ skill: 10 }), 15);
    advanceTo(10000);
    expect(door.mine.detonate).toHaveBeenCalledTimes(1);
    expect(messages[0]).toMatch(/^Failed/);
    expect([door.trapFlag, door.locked, door.open]).toEqual([false, true, false]);
  });

  it('unlocks a placeable at once, with next to no help from Demolitions', () => {
    const box = mined('Placeable', { openLockDC: 24 });
    mines.startMineFuse(box, player({ skill: 20 }), 15); // 20 + 1 + 3
    advanceTo(3000);
    expect(box.locked).toBe(false);
  });

  it('does nothing once the mine has been recovered', () => {
    const door = mined('Door');
    mines.startMineFuse(door, player({ skill: 30 }), 15);
    door.trapFlag = false;
    advanceTo(10000);
    expect(door.open).toBe(false);
    expect(messages).toEqual([]);
  });

  it('survives a save during the fuse', () => {
    const door = mined('Door');
    const setter = player({ skill: 10 });
    mines.startMineFuse(door, setter, 15);
    const saved = queued.pop();
    const loaded = new EventSignalEvent();
    loaded.eventDataFromStruct(saved.export().getFieldByLabel('EventData').getChildStructs()[0]);
    loaded.setObject(door); loaded.setCaller(setter); loaded.setTime(saved.time);
    queued.push(loaded);
    advanceTo(4000);
    expect(door.open).toBe(true);
  });

  it('has no fuse in K1', () => {
    (GameState as any).GameKey = GameEngineType.KOTOR;
    mines.startMineFuse(mined('Door'), player(), 15);
    expect(queued).toHaveLength(0);
  });

  it('takes the lock preset and the difficulty setting into account', () => {
    expect(getOpenLockDC(mined('Door', { openLockDiff: 1 }))).toBe(21);
    expect(getOpenLockDC(mined('Door', { openLockDiff: 3, openLockDiffMod: -2, pcLevelAtSpawn: 8 }))).toBe(34);
    (GameState as any).SWRuleSet.currentDifficulty = 2;
    expect(getOpenLockDC(mined('Door'))).toBe(33);
    (GameState as any).SWRuleSet.currentDifficulty = 0;
    expect(getOpenLockDC(mined('Door', { openLockDC: 3 }))).toBe(0);
  });
});

describe('mine set off by touch', () => {
  it('goes off for someone the object is not friendly to, instead of opening', () => {
    const door = mined('Door');
    const user = creature();
    expect(mines.setOffMineByUse(door, user)).toBe(true);
    advanceTo(0);
    expect(door.script.run).toHaveBeenCalledTimes(1);
    expect(door.script.enteringObject).toBe(user);
    expect(door.mine.detonate).toHaveBeenCalledTimes(1);
    expect([door.trapFlag, door.open]).toEqual([false, false]);
  });

  it.each([
    ['a friend', { reputation: 90 }, creature()],
    ['a member of its own faction', { faction: { id: 1 } }, creature()],
    ['anyone when it has no mine', { trapFlag: false }, creature()],
  ])('stays quiet for %s', (_who, overrides, user) => {
    expect(mines.setOffMineByUse(mined('Door', overrides), user)).toBe(false);
    expect(queued).toHaveLength(0);
  });

  it('leaves the mine in place for someone immune to traps', () => {
    const door = mined('Door');
    expect(mines.setOffMineByUse(door, creature({ trapImmune: true }))).toBe(true);
    advanceTo(0);
    expect(door.script.run).not.toHaveBeenCalled();
    expect(door.trapFlag).toBe(true);
  });

  it('goes off for its own setter after a badly failed set', () => {
    const door = mined('Door', { reputation: 100 });
    mines.signalTrapTriggered(door, player());
    advanceTo(0);
    expect(door.script.run).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a close attack', 4, CombatActionType.ATTACK, true],
    ['an attack from afar', 4.1, CombatActionType.ATTACK, false],
    ['a spell', 1, CombatActionType.CAST_SPELL, false],
  ])('%s', (_what, distance, type, goesOff) => {
    const door = mined('Door');
    door.combatData.lastAttacker = creature({ position: { distanceTo: () => distance } });
    mines.setOffMineByAttack(door, type);
    advanceTo(0);
    expect(door.script.run).toHaveBeenCalledTimes(goesOff ? 1 : 0);
  });
});
