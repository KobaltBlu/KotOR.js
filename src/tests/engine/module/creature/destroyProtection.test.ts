/**
 * Creatures the destroy event leaves alone.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { EventDestroyObject } from '@engine/events/EventDestroyObject';
import { GameObjectDestructionService } from '@engine/module/game-object/GameObjectDestructionService';
import { GameObjectType } from '@core/enums/module/GameObjectType';

const G = GameState as any;
const saved = { module: G.module, factory: G.GameEventFactory, party: G.PartyManager };
const destroyObject = (NWScriptDefK1 as any).Actions[241].action;

function creature(over: Record<string, unknown> = {}): any {
  const c: any = {
    id: 1, objectType: GameObjectType.GameObject | GameObjectType.Creature,
    isDestroyable: true, inParty: false, willDestroy: false, destroyed: false,
    timeSinceDestroyStarted: 0, delayUntilDestroy: 0, delayUntilFade: 0, fadeOutTime: 0, noFadeOnDestroy: false,
    isPartyMember(){ return this.inParty; }, isDead: () => false,
    destroy: jest.fn(), setOpacity: jest.fn(), ...over,
  };
  const service = new GameObjectDestructionService(c, {} as any);
  for(const name of ['setWillDestroy', 'setDelayUntilDestroy', 'setDelayUntilFade', 'setFadeOutTime', 'setNoFadeOnDestroy',
    'updateDestroyFade', 'updateDestroy', 'getDestroyFadeOpacity']){
    c[name] = (service as any)[name].bind(service);
  }
  return c;
}

let events: EventDestroyObject[];
beforeEach(() => {
  events = [];
  G.GameEventFactory = { EventDestroyObject };
  G.module = {
    timeManager: { getFutureTimeFromSeconds: () => ({ pauseDay: 1, pauseTime: 0 }) },
    addEvent: (e: EventDestroyObject) => { events.push(e); },
  };
  G.PartyManager = { party: [], Player: undefined, SwitchLeaderAtIndex: jest.fn(), RemovePartyMemberCreature: jest.fn(() => true) };
});
afterEach(() => {
  G.module = saved.module;
  G.GameEventFactory = saved.factory;
  G.PartyManager = saved.party;
});

describe('DestroyObject on a creature', () => {
  it('destroys an ordinary creature', () => {
    const c = creature();
    destroyObject.call({}, [c, 0, 1, 0]);
    c.updateDestroy(0.1);
    expect(c.destroy).toHaveBeenCalled();
  });

  it('leaves alone a creature marked not destroyable, and does not stop it', () => {
    const c = creature({ isDestroyable: false });
    destroyObject.call({}, [c, 2, 1, 0]);
    expect(c.willDestroy).toBe(false);
    events.forEach((e) => e.execute());
    expect(c.willDestroy).toBe(false);
    expect(c.destroy).not.toHaveBeenCalled();
  });

  it('leaves a party member alone', () => {
    const c = creature({ inParty: true });
    destroyObject.call({}, [c, 0, 0, 0]);
    events.forEach((e) => e.execute());
    expect(c.willDestroy).toBe(false);
  });

  it('a member who leaves the party before the event runs is destroyed', () => {
    const c = creature({ inParty: true });
    destroyObject.call({}, [c, 1, 1, 0]);
    c.inParty = false;
    events.forEach((e) => e.execute());
    c.updateDestroy(0.1);
    expect(c.destroy).toHaveBeenCalled();
  });

  it('a creature marked not destroyable during the delay is kept', () => {
    const c = creature();
    destroyObject.call({}, [c, 1, 1, 0]);
    c.updateDestroy(0.5);
    c.isDestroyable = false;
    c.updateDestroy(0.6);
    expect(c.destroy).not.toHaveBeenCalled();
    expect(c.willDestroy).toBe(false);
  });

  it('a companion in control hands over, leaves the party and stays', () => {
    const leader = creature({ inParty: true });
    const fallen = creature({ isDead: () => true });
    const next = creature();
    G.PartyManager.party = [leader, fallen, next];
    destroyObject.call({}, [leader, 0, 0, 0]);
    expect(G.PartyManager.SwitchLeaderAtIndex).toHaveBeenCalledWith(2);
    expect(G.PartyManager.RemovePartyMemberCreature).toHaveBeenCalledWith(leader, true);
    expect(leader.willDestroy).toBe(false);
    expect(events).toHaveLength(0);
  });
});
