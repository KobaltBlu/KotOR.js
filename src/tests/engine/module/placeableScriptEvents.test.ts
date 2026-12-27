/**
 * Which scripts a door and a placeable run when they are attacked and hurt.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { CombatActionType } from '@core/enums/combat/CombatActionType';
import { SignalEventType } from '@core/enums/events/SignalEventType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ScriptHook } from '@core/enums/module/ScriptHook';
import { GFFObject } from '@core/resource/GFFObject';
import { EventSignalEvent } from '@engine/events/EventSignalEvent';
import { FeedbackMessageManager } from '@engine/managers/FeedbackMessageManager';
import { Door } from '@engine/module/door/Door';
import { Placeable } from '@engine/module/Placeable';
import { Trigger } from '@engine/module/Trigger';
import { GameState } from '@engine/runtime/GameState';

const state = GameState as any;
const creature = (): any => ({
  objectType: GameObjectType.GameObject | GameObjectType.Creature,
  broadcastCombatStateToParty: jest.fn(),
  removeCombatInvisibilityEffects: jest.fn(),
  clearAllActions: jest.fn(),
  getEffects: (): any[] => [], effects: [], hasEffect: () => false,
});
const script = () => ({ run: jest.fn() });

beforeEach(() => { state.PartyManager = { party: [] }; });

describe.each([
  ['door', () => new Door(new GFFObject()), ScriptHook.DoorOnMeleeAttacked, ScriptHook.DoorOnSpellCastAt, ScriptHook.DoorOnDamaged],
  ['placeable', () => new Placeable(new GFFObject()), ScriptHook.PlaceableOnMeleeAttacked, ScriptHook.PlaceableOnSpellCastAt, ScriptHook.PlaceableOnDamaged],
] as const)('an attacked %s', (_name, create, onMelee, onSpell, onDamaged) => {
  it.each([CombatActionType.ATTACK, CombatActionType.CAST_SPELL])('runs OnMeleeAttacked for attack kind %s', (kind) => {
    const target: any = create(), attacker = creature(), melee = script(), spell = script();
    target.scripts[onMelee] = melee;
    target.scripts[onSpell] = spell;
    target.combatData.lastAttacker = attacker;
    target.onAttacked(kind);
    expect(melee.run).toHaveBeenCalledWith(target);
    expect(spell.run).not.toHaveBeenCalled();
    expect(attacker.broadcastCombatStateToParty).toHaveBeenCalledTimes(1);
    expect(attacker.removeCombatInvisibilityEffects).toHaveBeenCalledTimes(1);
  });

  it('runs OnDamaged for the hit that breaks it too', () => {
    const target: any = create(), damager = creature(), hurt = script();
    target.scripts[onDamaged] = hurt;
    target.combatData.lastDamager = damager;
    target.isDead = () => true;
    target.hasInventory = true;
    target.openDoor = target.swingOpen = jest.fn();
    target.onDamaged();
    expect(hurt.run).toHaveBeenCalledWith(target);
    expect(damager.broadcastCombatStateToParty).toHaveBeenCalled();
  });
});

it('says so when the leader sets off a mine on the ground', () => {
  const said = jest.spyOn(FeedbackMessageManager, 'SendFeedbackMessage').mockImplementation(() => {});
  const leader = creature();
  state.PartyManager = { party: [leader] };
  for(const by of [creature(), leader]){
    const mine: any = new Trigger(new GFFObject());
    mine.detonate = jest.fn();
    const event: any = new EventSignalEvent();
    event.getCaller = () => by;
    event.getObject = () => mine;
    event.eventType = SignalEventType.OnTrapTriggered;
    event.execute();
    expect(mine.detonate).toHaveBeenCalled();
    expect(said.mock.calls).toEqual(by === leader ? [[0x52]] : []);
  }
});
