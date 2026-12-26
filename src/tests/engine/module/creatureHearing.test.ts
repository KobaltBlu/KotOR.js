/**
 * Hearing is tracked apart from sight.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/runtime/context', () => ({
  getDefaultRuntimeContext: () => ({ isReadyToProcessEvents: () => true, getParty: () => [] as unknown[] }),
}));

import { Vector3 } from '@math';
import { CreaturePerceptionService } from '@engine/module/creature/CreaturePerceptionService';
import { PerceptionMask } from '@engine/enums/engine/PerceptionMask';

type Entry = { object: unknown, data: number };

function makeCreature(x: number): any {
  return { position: new Vector3(x, 0, 0), isDead: () => false, isStealthedOrInvisible: () => false };
}

function makeListener(other: any){
  const events: string[] = [];
  const host: any = makeCreature(0);
  const mark = (bit: number, name: string) => (object: unknown, on: boolean) => {
    let entry = host.perceptionList.find((e: Entry) => e.object === object);
    if(!entry){
      if(!on) return;
      host.perceptionList.push(entry = { object, data: 0 });
    }
    if(!!(entry.data & bit) !== on) events.push(`${name} ${on}`);
    entry.data = on ? entry.data | bit : entry.data & ~bit;
  };
  Object.assign(host, {
    perceptionList: [] as Entry[], perceptionTimer: 3, spawned: true, sight: true,
    area: { creatures: [host, other], triggers: [] },
    getPerceptionRangePrimary: () => 20,
    getPerceptionRangeSecondary: () => 30,
    hasLineOfSight: () => host.sight,
    doSpotDetection: () => true,
    doListenDetection: () => true,
    isHostile: () => false,
    notifyPerceptionSeenObject: mark(PerceptionMask.SEEN, 'seen'),
    notifyPerceptionHeardObject: mark(PerceptionMask.HEARD, 'heard'),
  });
  const service = new CreaturePerceptionService(host);
  const update = () => { service.requestLook(); service.updatePerceptionList(0); return host.perceptionList[0]?.data ?? 0; };
  return { host, events, update };
}

describe('hearing and sight', () => {
  let other: any;
  beforeEach(() => { other = makeCreature(10); });

  it('hears a creature in plain view as well as seeing it', () => {
    const { update, events } = makeListener(other);
    expect(update()).toBe(PerceptionMask.SEEN | PerceptionMask.HEARD);
    expect(events).toEqual(['heard true', 'seen true']);
    update();
    expect(events).toHaveLength(2);
  });

  it('keeps hearing it behind a wall', () => {
    const { host, update, events } = makeListener(other);
    update();
    host.sight = false;
    expect(update()).toBe(PerceptionMask.HEARD);
    expect(events.slice(2)).toEqual(['seen false']);
  });

  it('stops hearing it out of earshot', () => {
    const { update, events } = makeListener(other);
    update();
    other.position.x = 40;
    expect(update()).toBe(0);
    expect(events.slice(2)).toEqual(['heard false', 'seen false']);
  });

  it('reports nothing for a creature that was never heard', () => {
    other.position.x = 40;
    const { update, events } = makeListener(other);
    expect(update()).toBe(0);
    expect(events).toEqual([]);
  });
});
