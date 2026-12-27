/**
 * Who joins a fight, who never does, and what the dead and the vanished cause.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { Vector3 } from '@math';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ScriptHook } from '@core/enums/module/ScriptHook';
import { StandardFaction } from '@core/enums/nwscript/StandardFaction';
import { PerceptionMask } from '@engine/enums/engine/PerceptionMask';
import { EventOnMeleeAttacked } from '@engine/events/EventOnMeleeAttacked';
import { GameObjectDestructionService } from '@engine/module/game-object/GameObjectDestructionService';
import { GameObjectPerceptionService } from '@engine/module/game-object/GameObjectPerceptionService';
import { Creature } from '@engine/module/creature/Creature';
import { CreatureCombatService } from '@engine/module/creature/CreatureCombatService';
import { NWScriptEvent } from '@engine/nwscript/events/NWScriptEvent';
import { GameState } from '@engine/runtime/GameState';

const G = GameState as any;
const saved = { key: G.GameKey, party: G.PartyManager };
const CREATURE = GameObjectType.GameObject | GameObjectType.Creature;

beforeEach(() => {
  G.GameKey = GameEngineType.KOTOR;
  G.PartyManager = { party: [], getCurrentPlayer: (): any => undefined };
});
afterEach(() => {
  G.GameKey = saved.key;
  G.PartyManager = saved.party;
});

describe('calling others into a fight', () => {
  const joins = (distance: number, over: any = {}) => {
    const enemy: any = { combatData: {} };
    const friend: any = {
      position: new Vector3(distance, 0, 0), combatData: {}, isDead: () => false, getReputation: () => 0,
      getPerceptionRangePrimary: () => 20, setCombatState: jest.fn(), setExcitedState: jest.fn(),
    };
    const host: any = {
      position: new Vector3(), combatData: {}, isPartyMember: () => false, getReputation: () => 0,
      faction: { id: 2, creatures: [friend] }, setCombatState: jest.fn(), ...over,
    };
    new CreatureCombatService(host, { getParty: () => [friend] } as any).broadcastCombatStateToParty(enemy);
    return friend.setCombatState.mock.calls.length > 0;
  };

  it('reaches those who could have seen it', () => {
    expect([joins(20), joins(21)]).toEqual([true, false]);
  });

  it('reaches 30 metres in the party', () => {
    const party = { isPartyMember: () => true };
    expect([joins(30, party), joins(31, party)]).toEqual([true, false]);
  });

  it('reaches everyone in TSL from a creature that is always kept active', () => {
    expect(joins(200, { forceAlwaysUpdate: true })).toBe(false);
    G.GameKey = GameEngineType.TSL;
    expect(joins(200, { forceAlwaysUpdate: true })).toBe(true);
  });
});

describe('being in a fight', () => {
  const fighter = (faction: number, inParty: boolean): any => ({
    faction: { id: faction }, combatData: { combatState: false }, combatStateReason: 0, isDead: () => false,
    getDeadTemp: () => false, isPartyMember: () => inParty, weaponPowered: jest.fn(), setLocalNumber: jest.fn(),
  });
  const set = (host: any, active: boolean) => new CreatureCombatService(host, {} as any).setCombatState(active, 2);

  it('never happens to neutral creatures', () => {
    const [neutral, hostile] = [fighter(StandardFaction.NEUTRAL, false), fighter(StandardFaction.HOSTILE_1, false)];
    set(neutral, true);
    set(hostile, true);
    expect([neutral.combatData.combatState, hostile.combatData.combatState]).toEqual([false, true]);
  });

  it('clears the number TSL scripts keep on party members once it ends', () => {
    const member = fighter(StandardFaction.FRIENDLY_1, true);
    set(member, false);
    expect(member.setLocalNumber).not.toHaveBeenCalled();
    G.GameKey = GameEngineType.TSL;
    set(member, true);
    expect(member.setLocalNumber).not.toHaveBeenCalled();
    set(member, false);
    expect(member.setLocalNumber).toHaveBeenCalledWith(8, 0);
    const other = fighter(StandardFaction.HOSTILE_1, false);
    set(other, false);
    expect(other.setLocalNumber).not.toHaveBeenCalled();
  });
});

describe('being attacked', () => {
  const SPELL_SCRIPT = { name: 'spell script' };
  const victim = (over: any = {}): any => Object.assign(Object.create(Creature.prototype), {
    objectType: CREATURE, combatData: {}, isDead: () => false, getDeadTemp: () => false,
    assignHostileActor: jest.fn(), broadcastCombatStateToParty: jest.fn(), setExcitedState: jest.fn(), removeCombatInvisibilityEffects: jest.fn(),
    runSpellCastAtScript: jest.fn(), scripts: { [ScriptHook.CreatureOnAttacked]: { run: jest.fn() }, [ScriptHook.CreatureOnSpellAt]: SPELL_SCRIPT }, ...over,
  });
  const ran = (creature: any) => creature.scripts[ScriptHook.CreatureOnAttacked].run.mock.calls.length;
  const harmfulFrom = (caster: any) => {
    const event = new NWScriptEvent();
    event.getObject = () => caster;
    event.setInt(1, 1);
    return event;
  };

  it('runs no script on the dead or the fallen', () => {
    const [alive, dead, fallen] = [victim(), victim({ isDead: () => true }), victim({ getDeadTemp: () => true })];
    for(const creature of [alive, dead, fallen]){
      creature.onAttacked(1);
      creature.triggerSpellCastAtEvent(harmfulFrom(victim()));
      expect(creature.broadcastCombatStateToParty).toHaveBeenCalledTimes(2);
    }
    expect([alive, dead, fallen].map(ran)).toEqual([1, 0, 0]);
    // The power is noted for all three, but only the living one's script goes with it.
    expect([alive, dead, fallen].map((c) => c.runSpellCastAtScript.mock.calls.map(([, script]: any) => script))).toEqual([[SPELL_SCRIPT], [undefined], [undefined]]);
  });

  it.each([GameEngineType.KOTOR, GameEngineType.TSL])('by an area effect is a fight with its maker (%s)', (game) => {
    G.GameKey = game;
    const maker = victim();
    const cloud = { objectType: GameObjectType.GameObject | GameObjectType.AreaEffect, creator: maker };
    const hit = victim();
    hit.triggerSpellCastAtEvent(harmfulFrom(cloud));
    expect(maker.broadcastCombatStateToParty).toHaveBeenCalledWith(hit);
    expect(hit.broadcastCombatStateToParty).toHaveBeenCalledWith(maker);
  });

  it('still counts when the blow comes out of a save', () => {
    const [attacker, target] = [victim(), victim()];
    const event = new EventOnMeleeAttacked();
    event.setCaller(attacker);
    event.setObject(target);
    event.execute();
    expect(target.combatData.lastAttacker).toBe(attacker);
    expect(ran(target)).toBe(1);
  });
});

describe('a creature that is removed', () => {
  it('is noticed to vanish by those who saw or heard it, then forgotten', () => {
    const area: any = {};
    const gone: any = {
      id: 9, objectType: CREATURE, area, willDestroy: true, timeSinceDestroyStarted: 0, delayUntilDestroy: 0, noFadeOnDestroy: true,
      isDestroyable: true, isPartyMember: () => false, isDead: () => false, updateDestroyFade: jest.fn(), destroy: jest.fn(),
    };
    const notices: number[][] = [];
    const watcher = (data: number, dead = false) => {
      const seen: number[] = [];
      notices.push(seen);
      const creature: any = { objectType: CREATURE, isDead: () => dead, perceptionList: data ? [{ object: gone, objectId: 9, data }] : [] };
      creature.scripts = { [ScriptHook.CreatureOnNotice]: { run: () => seen.push(creature.lastPerceived.data) } };
      const service = new GameObjectPerceptionService(creature, {} as any);
      creature.notifyPerceptionHeardObject = (o: any, on: boolean) => service.notifyPerceptionHeardObject(o, on);
      creature.notifyPerceptionSeenObject = (o: any, on: boolean) => service.notifyPerceptionSeenObject(o, on);
      return creature;
    };
    area.creatures = [gone, watcher(PerceptionMask.SEEN | PerceptionMask.HEARD), watcher(PerceptionMask.SEEN), watcher(0), watcher(PerceptionMask.SEEN, true)];
    new GameObjectDestructionService(gone, {} as any).updateDestroy(0.1);
    expect(gone.destroy).toHaveBeenCalled();
    expect(notices).toEqual([[PerceptionMask.INAUDIBLE, PerceptionMask.INVISIBLE], [PerceptionMask.INVISIBLE], [], []]);
    expect(area.creatures.slice(1).map((c: any) => c.perceptionList.length)).toEqual([0, 0, 0, 0]);
  });
});
