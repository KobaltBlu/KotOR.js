/**
 * @jest-environment node
 *
 * A power on its way when the game is saved still lands after loading.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameEventType } from '@core/enums/events/GameEventType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { SpellCastInstance } from '@engine/combat/SpellCastInstance';
import { GameEventFactory } from '@engine/events/GameEventFactory';
import { Module } from '@engine/module/Module';
import { Vector3 } from '@math';

const G = GameState as any;
const area = { id: 7 };
const creature = (id: number, x: number) => ({
  id, area, objectType: GameObjectType.GameObject | GameObjectType.Creature,
  position: new Vector3(x, 0, 0), spellTargetPosition: new Vector3(), combatData: {},
  getAdjustedForcePointCost: () => 12,
}) as any;

describe('a power in flight', () => {
  let caster: any, target: any;
  const makeCast = (over: any = {}) => Object.assign(Object.create(SpellCastInstance.prototype), {
    owner: caster, target, spell: { id: 5, impactscript: 'k_sp1_generic' },
    targetLocation: new Vector3(3, 0, 0), castTime: 1500, conjureTime: 0,
    impacted: false, completed: false, interrupted: false, holdOnHand: false, ...over,
  }) as SpellCastInstance;

  beforeEach(() => {
    caster = creature(1, 0);
    target = creature(2, 3);
    G.GameKey = GameEngineType.TSL;
    G.GameEventFactory = GameEventFactory;
    G.GameObjectManager = { GetObjectById: (id: number) => id === 1 ? caster : id === 2 ? target : undefined };
    G.module = { area, timeManager: { getFutureTimeFromSeconds: (s: number) => ({ pauseDay: 1, pauseTime: s * 1000 }) } };
  });

  it('is saved with the queue, and only while it is on its way', () => {
    const module: any = Object.create(Module.prototype);
    const waiting = {};
    module.eventQueue = [waiting];
    module.area = { spellInstances: [
      makeCast(), makeCast({ impacted: true }), makeCast({ conjureTime: 100 }), makeCast({ holdOnHand: true }),
    ] };
    const events = module.getEventsToSave();
    expect(events).toHaveLength(2);
    expect(events[0]).toBe(waiting);
    expect([events[1].spellId, events[1].targetId, events[1].time]).toEqual([5, 2, 1500]);
    expect(module.eventQueue).toHaveLength(1);
  });

  it('runs its script after loading, at the place its target is now', () => {
    const struct = makeCast().createImpactEvent()!.export();
    const data = struct.getFieldByLabel('EventData')!.getChildStructs()[0];
    expect(data.getFieldByLabel('FinalForceCost')!.getValue()).toBe(12);
    const back = GameEventFactory.EventFromStruct(struct) as any;
    const instance: any = { run: jest.fn() };
    G.NWScript = { Load: () => instance };
    G.TalentSpell = class { oTarget: any; constructor(public id: number){} };
    target.position.set(9, 0, 0);
    back.execute();
    expect(instance.run).toHaveBeenCalledWith(caster, 0);
    expect(instance.talent.oTarget).toBe(target);
    expect(caster.spellTargetPosition.x).toBe(9);
  });

  it('keeps the Force cost out of K1 saves', () => {
    G.GameKey = GameEngineType.KOTOR;
    const data = makeCast().createImpactEvent()!.export().getFieldByLabel('EventData')!.getChildStructs()[0];
    expect(data.hasField('FinalForceCost')).toBe(false);
  });

  it('reads powers set off by weapon hits too', () => {
    const struct = makeCast().createImpactEvent()!.export();
    struct.getFieldByLabel('EventId')!.setValue(GameEventType.EventItemOnHitSpellImpact);
    const back = GameEventFactory.EventFromStruct(struct) as any;
    expect([back.type, back.impactScript, back.spellId]).toEqual([GameEventType.EventItemOnHitSpellImpact, 'k_sp1_generic', 5]);
  });
});
