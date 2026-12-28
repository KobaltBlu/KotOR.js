/**
 * Messages a shot caused, which wait in the module's queue until it lands and
 * are kept by a save.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const TLK: Record<number, string> = {
  0: 'Bad StrRef', 0x55f: 'Fortitude Save', 0x570: 'success', 0x571: 'failure',
  0x57e: '<CUSTOM0> <CUSTOM1>. <CUSTOM2>! <CUSTOM3> (roll <CUSTOM4><CUSTOM5>) vs. DC <CUSTOM6>',
  0x5a4: 'fire <CUSTOM0>', 0xa3ae: 'poison <CUSTOM0>', 0x5b2: '<CUSTOM0> is immune to <CUSTOM1>',
  0x5b1: '<CUSTOM0> : Damage Reduction absorbs <CUSTOM1> damage : <CUSTOM2> points remaining',
  0x5c1: 'You cannot damage your target', 0x5c8: '<CUSTOM0> is immune to critical hits',
  0xa593: ' + base <CUSTOM0>', 0xa594: ' + mod <CUSTOM0>',
  0xd4: 'Dexterity', 0xa5a8: '<CUSTOM0> has their <CUSTOM1> attribute reduced by <CUSTOM2> for <CUSTOM3> seconds',
};

const queue: any[] = [];
const objects = new Map<number, any>();
const state: any = {
  GameKey: 'KOTOR',
  TLKManager: { GetStringById: (id: number) => ({ Value: TLK[id] ?? `#${id}` }) },
  PartyManager: { party: [], getCurrentPlayer: () => state.PartyManager.party[0], AddCombatMessage: (msg: string) => combat.push(msg) },
  GameObjectManager: { GetObjectById: (id: number) => objects.get(id) },
  module: {
    timeManager: { getFutureTimeFromSeconds: (seconds: number) => ({ pauseDay: 2, pauseTime: 1000 + seconds * 1000 }) },
    addEvent: (event: any) => queue.push(event),
  },
};
const combat: string[] = [];
jest.mock('@engine/runtime/GameState', () => ({ GameState: state }));
jest.mock('@engine/render/TextSprite3D', () => ({ TextSprite3D: { CreateOnObject: jest.fn() } }));
jest.mock('@engine/module/guards/isGameObject', () => ({ isGameObject: (object: any) => !!object?.id }));

import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFStruct } from '@core/resource/GFFStruct';
import {
  createAttackLog, damageWord, duringAttack, logAbilityReduced, logSavingThrow, queueWaitingFeedback, sendFeedbackTo, sendFeedbackToBoth,
} from '@engine/combat/combatLog';
import { applyDamageImmunity, reportAbsorptionTo } from '@engine/combat/damageMitigation';
import { OnHitType, createWeaponOnHitEffects } from '@engine/combat/weaponOnHitEffects';
import { EventFeedbackMessage } from '@engine/events/EventFeedbackMessage';
import { FeedbackMessageManager } from '@engine/managers/FeedbackMessageManager';
import { GameEffectType } from '@core/enums/effects/GameEffectType';

const FLIGHT = 640;
const lines = () => FeedbackMessageManager.Entries.map((entry) => entry.message);
const person = (id: number, name: string): any => {
  const object: any = { id, getName: () => name, effects: [] };
  objects.set(id, object);
  return object;
};

let revan: any;
let sith: any;

const shoot = (cause: () => void, attacker = revan, defender = sith) => {
  const log = createAttackLog();
  duringAttack(log, cause);
  queueWaitingFeedback(log, attacker, defender, FLIGHT);
  return log;
};

/** Through the bytes of a save and back. */
const saveAndLoad = (event: EventFeedbackMessage): EventFeedbackMessage => {
  const gff = new GFFObject();
  gff.RootNode.addField(new GFFField(GFFDataType.LIST, 'EventQueue')).addChildStruct(event.export());
  const saved: GFFStruct = new GFFObject(gff.getExportBuffer()).RootNode.getFieldByLabel('EventQueue')!.getChildStructs()[0];
  const loaded = new EventFeedbackMessage();
  loaded.setCallerId(saved.getFieldByLabel('CallerId')!.getValue());
  loaded.setObjectId(saved.getFieldByLabel('ObjectId')!.getValue());
  loaded.eventDataFromStruct(saved.getFieldByLabel('EventData')!.getChildStructs()[0]);
  return loaded;
};

beforeEach(() => {
  state.GameKey = 'KOTOR';
  state.GameEventFactory = { EventFeedbackMessage };
  state.FeedbackMessageManager = FeedbackMessageManager;
  FeedbackMessageManager.ClearEntries();
  queue.length = combat.length = 0;
  objects.clear();
  [revan, sith] = [person(1, 'Revan'), person(2, 'Sith')];
  state.PartyManager.party = [revan];
});

describe('what a shot caused', () => {
  it('waits for the bolt to land', () => {
    const log = shoot(() => sendFeedbackToBoth(sith, revan, 0x7e, [sith]));
    expect(log.waiting).toEqual([]);
    expect(lines()).toEqual([]);
    expect([queue[0].day, queue[0].time, queue[0].callerId, queue[0].objectId]).toEqual([2, 1000 + FLIGHT, 1, 2]);
    queue[0].execute();
    expect(lines()).toEqual(['Sith is immune to critical hits']);
  });

  it('stays with the attack when there is no flight to wait for', () => {
    const log = createAttackLog();
    duringAttack(log, () => sendFeedbackToBoth(sith, revan, 0x7e, [sith]));
    queueWaitingFeedback(log, revan, sith, 0);
    expect([log.waiting.length, queue.length]).toEqual([1, 0]);
  });

  it('is saved the way both games write it', () => {
    sith.effects = [{ type: GameEffectType.EffectDamageImmunityIncrease, getInt: (i: number) => [0x100, 50][i] }];
    shoot(() => {
      applyDamageImmunity(sith, 10, 0x100, reportAbsorptionTo(sith, revan));
      sendFeedbackToBoth(sith, revan, 0x43, [sith, 4, 16]);
      sendFeedbackTo(revan, 0x75);
      logSavingThrow(sith, revan, { kind: 1, against: 11, roll: 12, base: 3, modifier: -1, dc: 15 });
    });
    expect(queue.map((event) => [event.messageType, event.intList, event.objectList])).toEqual([
      [0, [0x3e, 5, 0x100], [2]],
      [0, [0x43, 4, 16], [2]],
      [3, [0x75], []],
      [1, [1, 11, 12, -1, 3, 15, 2], []],
    ]);
  });

  it('is told after loading as it would have been without the save', () => {
    sith.effects = [{ type: GameEffectType.EffectDamageImmunityIncrease, getInt: (i: number) => [0x100, 50][i] }];
    shoot(() => {
      applyDamageImmunity(sith, 10, 0x100, reportAbsorptionTo(sith, revan));
      sendFeedbackToBoth(sith, revan, 0x43, [sith, 4, 16]);
      sendFeedbackTo(revan, 0x75);
      logSavingThrow(sith, revan, { kind: 1, against: 11, roll: 12, base: 3, modifier: -1, dc: 15 });
    });
    for(const event of queue) saveAndLoad(event).execute();
    expect(lines()).toEqual([
      'Sith is immune to fire ',
      'Sith : Damage Reduction absorbs 4 damage : 16 points remaining',
      'You cannot damage your target',
      'Sith Fortitude Save. failure! 14 (roll 12 + base 3 + mod -1) vs. DC 15',
    ]);
  });
});

describe('a hit that weakens an ability', () => {
  const reduced = 'Sith has their Dexterity attribute reduced by 1 for 30 seconds';

  it('says which, by how much and for how long, at once or when a shot lands', () => {
    logAbilityReduced(sith, revan, 1, 1, 30);
    expect(lines()).toEqual([reduced]);
    FeedbackMessageManager.ClearEntries();
    shoot(() => logAbilityReduced(sith, revan, 1, 1, 30));
    expect([lines(), queue[0].messageType, queue[0].intList, queue[0].floatList]).toEqual([[], 0, [0x8e, 1, 1], [30]]);
    saveAndLoad(queue[0]).execute();
    expect(lines()).toEqual([reduced]);
  });

  it('is told for a weapon that does it, unless the target saves', () => {
    state.GameEffectFactory = new Proxy({}, { get: () => class {
      setCreator(){} setDuration(){} setDurationType(){} setInt(){}
    } });
    const blade: any = { properties: [{ subType: OnHitType.ABILITY_DAMAGE, param1Value: 1, costValue: 1, is: () => true, isUseable: () => true }] };
    sith.reflexSave = () => true;
    createWeaponOnHitEffects(revan, sith, blade);
    expect(lines()).toEqual([]);
    sith.reflexSave = () => false;
    createWeaponOnHitEffects(revan, sith, blade);
    expect(lines()).toEqual([reduced]);
  });
});

it.each(['KOTOR', 'TSL'])('immunity to poison names it in %s', (game) => {
  state.GameKey = game;
  sendFeedbackToBoth(sith, revan, 0x3e, [sith, 0, damageWord(0x2000)]);
  expect(game === 'TSL' ? combat : lines()).toEqual(['Sith is immune to poison ']);
});

describe('a message from a save of the original games', () => {
  const told = (messageType: number, intList: number[], more: object = {}) => {
    const event = new EventFeedbackMessage();
    Object.assign(event, { messageType, intList, objectList: [2], ...more });
    event.setCallerId(1);
    event.setObjectId(2);
    FeedbackMessageManager.ClearEntries();
    saveAndLoad(event).execute();
    return lines();
  };

  it('names the ability a hit weakened', () => {
    expect(told(0, [0x8e, 1, 2, 1], { floatList: [30] }))
      .toEqual(['Sith has their Dexterity attribute reduced by 2 for 30 seconds']);
  });

  it('reaches only the side it is meant for', () => {
    expect(told(3, [0x75])).toHaveLength(1);
    expect(told(4, [0x75])).toEqual([]);
    state.PartyManager.party = [sith];
    expect(told(3, [0x75])).toEqual([]);
    expect(told(4, [0x75])).toHaveLength(1);
    expect(told(0, [0x75])).toHaveLength(1);
  });

  it('says nothing between two others, or without a number', () => {
    expect(told(0, [])).toEqual([]);
    state.PartyManager.party = [person(3, 'Bastila')];
    expect(told(0, [0x75])).toEqual([]);
    expect(told(1, [1, 0, 12, 0, 3, 15, 2])).toEqual([]);
  });

  it('about a fight goes to the combat list in TSL', () => {
    state.GameKey = 'TSL';
    expect(told(0, [0x7e])).toEqual([]);
    expect(combat).toEqual(['Sith is immune to critical hits']);
  });
});
