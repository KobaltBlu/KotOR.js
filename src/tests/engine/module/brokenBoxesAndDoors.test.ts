/**
 * @jest-environment node
 *
 * At 0 vitality a container breaks open and stays, anything else dies. A door
 * only dies to a death effect, and takes its linked door with it. When the
 * leader falls, the next member still standing takes over.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { Placeable } from '@engine/module/Placeable';
import { Door } from '@engine/module/door/Door';
import { EffectDeath } from '@engine/effects/EffectDeath';
import { PartyManager } from '@engine/managers/PartyManager';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ModulePlaceableState } from '@core/enums/module/ModulePlaceableState';
import { Vector3 } from '@math';

const G = GameState as any;
const attacker = () => ({
  objectType: GameObjectType.GameObject | GameObjectType.Creature,
  broadcastCombatStateToParty: jest.fn(),
  clearAllActions: jest.fn(),
});

function makeBox(hasInventory: boolean, hp = 0){
  const box: any = Object.create(Placeable.prototype);
  const damager = attacker();
  Object.assign(box, {
    objectType: GameObjectType.GameObject | GameObjectType.Placeable,
    hasInventory, plot: false, locked: true, deathApplied: false, scripts: {},
    state: ModulePlaceableState.CLOSED, position: new Vector3(0, 0, 0),
    combatData: { lastDamager: damager },
    isDead: () => hp <= 0,
    addEffect: jest.fn(), setAnimationState: jest.fn(), triggerEvent: jest.fn(),
    isOpen: () => false,
  });
  return { box, damager };
}

describe('placeables at 0 vitality', () => {
  beforeEach(() => {
    G.GameKey = GameEngineType.KOTOR;
    G.GameEffectFactory = { EffectDeath };
    G.PartyManager = { party: [{ position: new Vector3(10, 0, 0) }] };
  });

  it('dies when it holds nothing, and the attacker stops', () => {
    const { box, damager } = makeBox(false);
    box.onDamaged();
    expect(box.addEffect.mock.calls[0][0]).toBeInstanceOf(EffectDeath);
    expect(damager.clearAllActions).toHaveBeenCalled();
  });

  it('breaks open, unlocked and safe from damage, when it is a container', () => {
    const { box, damager } = makeBox(true);
    box.onDamaged();
    box.onDamaged();
    expect(box.addEffect).not.toHaveBeenCalled();
    expect([box.plot, box.locked]).toEqual([true, false]);
    expect(box.setAnimationState).toHaveBeenCalledTimes(1);
    expect(damager.clearAllActions).toHaveBeenCalledTimes(1);
  });

  it.each([[10, 0], [2, 1]])('opens in TSL for a leader %p m away: %p', (distance, times) => {
    G.GameKey = GameEngineType.TSL;
    G.PartyManager.party[0].position.x = distance;
    const { box } = makeBox(true);
    box.onDamaged();
    expect(box.locked).toBe(false);
    expect(box.setAnimationState).toHaveBeenCalledTimes(times);
  });

  it('is left alone while it has vitality', () => {
    const { box } = makeBox(false, 5);
    box.onDamaged();
    expect(box.addEffect).not.toHaveBeenCalled();
  });
});

describe('doors and death effects', () => {
  function makeDoor(linkedToFlags = 0, linkedTo = ''){
    const door: any = Object.create(Door.prototype);
    Object.assign(door, {
      objectType: GameObjectType.GameObject | GameObjectType.Door,
      linkedToFlags, linkedTo, combatData: {}, plot: false, min1HP: false, deathApplied: false,
      clearAllActions: jest.fn(), destroyDoor: jest.fn(), setHP: jest.fn(),
    });
    door.addEffect = (effect: EffectDeath) => { effect.setAttachedObject(door); effect.onApply(); };
    return door;
  }

  it('destroys the door, and the door it leads to, once each', () => {
    const a = makeDoor(1, 'b');
    const b = makeDoor(1, 'a');
    G.GameEffectFactory = { EffectDeath };
    G.GameObjectManager = { GetObjectByTag: (tag: string) => tag === 'a' ? a : b };
    a.addEffect(new EffectDeath());
    expect(a.destroyDoor).toHaveBeenCalledTimes(1);
    expect(b.destroyDoor).toHaveBeenCalledTimes(1);
  });

  it('leaves a plot door standing', () => {
    const door = makeDoor();
    door.plot = true;
    door.addEffect(new EffectDeath());
    expect(door.destroyDoor).not.toHaveBeenCalled();
  });
});

describe('when the leader falls', () => {
  const member = (dead: boolean) => ({ isDead: () => dead, playSoundSet: jest.fn() }) as any;

  it('passes control to the next member still standing', () => {
    const [a, b, c] = [member(true), member(true), member(false)];
    PartyManager.party = [a, b, c];
    const change = jest.spyOn(PartyManager, 'SwitchLeaderAtIndex').mockImplementation((i) => PartyManager.party[i ?? 0]);
    expect(PartyManager.SwitchToNextLivingMember()).toBe(c);
    expect(change).toHaveBeenCalledWith(2);
    expect(c.playSoundSet).toHaveBeenCalledTimes(1);
    PartyManager.party = [a, b];
    expect(PartyManager.SwitchToNextLivingMember()).toBeUndefined();
    change.mockRestore();
  });
});
