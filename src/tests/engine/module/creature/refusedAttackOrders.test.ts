/**
 * Attack orders both games ignore, and how bonus attacks add up.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ModuleDoorOpenState } from '@core/enums/module/ModuleDoorOpenState';
import { CombatRound } from '@engine/combat/CombatRound';
import { EffectModifyNumAttacks } from '@engine/effects/EffectModifyNumAttacks';
import { Door } from '@engine/module/door/Door';
import { CreatureCombatService } from '@engine/module/creature/CreatureCombatService';
import { GameState } from '@engine/runtime/GameState';

const before = { key: GameState.GameKey, party: GameState.PartyManager };
beforeEach(() => { (GameState as any).PartyManager = { getCurrentPlayer: (): any => undefined }; });
afterEach(() => { GameState.GameKey = before.key; (GameState as any).PartyManager = before.party; });

describe('attack orders', () => {
  const host = () => ({
    combatRound: { addAction: jest.fn(), disengaged: false }, combatData: { setAttemptedAttackTargetIfInvalid: jest.fn(), setPlayerOrderedTarget: jest.fn() },
    broadcastCombatStateToParty: jest.fn(), actionQueue: { actionTypeExists: () => true },
  }) as any;
  const service = (owner: any) => new CreatureCombatService(owner, { getParty: (): any[] => [] } as any);

  it.each([[ModuleDoorOpenState.CLOSED, 1], [ModuleDoorOpenState.OPEN1, 0], [ModuleDoorOpenState.OPEN2, 0], [ModuleDoorOpenState.DESTROYED, 0]])(
    'a door in state %i takes %i', (openState, queued) => {
      const owner = host();
      const door: any = Object.assign(Object.create(Door.prototype), { objectType: GameObjectType.GameObject | GameObjectType.Door, openState, isDead: () => false });
      service(owner).attackCreature(door);
      expect(owner.combatRound.addAction).toHaveBeenCalledTimes(queued);
    });

  it('leave Darth Nihilus alone in TSL while he is off limits', () => {
    let offLimits = true;
    const order = (tag: string) => {
      const combat = service(host());
      const attack = jest.spyOn(combat, 'attackCreature').mockImplementation(() => undefined);
      combat.playerAttackCreature({
        objectType: GameObjectType.GameObject | GameObjectType.Creature, isDead: () => false, getTag: () => tag,
        getLocalBoolean: (index: number) => index === 52 && offLimits,
      } as any);
      return attack.mock.calls.length;
    };
    GameState.GameKey = GameEngineType.TSL;
    expect([order('DarthNihilus'), order('Visas')]).toEqual([0, 1]);
    offLimits = false;
    expect(order('DarthNihilus')).toBe(1);
    offLimits = true;
    GameState.GameKey = GameEngineType.KOTOR;
    expect(order('DarthNihilus')).toBe(1);
  });
});

describe('bonus attacks of 2 and 1 together', () => {
  let creature: any;
  const attacks = () => creature.combatRound.calculateOnHandAttacks();
  const give = (amount: number) => {
    const effect = new EffectModifyNumAttacks();
    effect.setInt(0, amount);
    effect.setAttachedObject(creature);
    effect.onApply();
    return effect;
  };
  beforeEach(() => {
    creature = { objectType: GameObjectType.GameObject | GameObjectType.Creature, equipment: {} };
    creature.combatRound = new CombatRound(creature);
  });

  it.each([[GameEngineType.TSL, 2, 3], [GameEngineType.KOTOR, 1, 2]])('%s: losing one leaves the other whole only in TSL', (game, withoutTwo, withoutOne) => {
    GameState.GameKey = game;
    const two = give(2);
    let one = give(1);
    expect(attacks()).toBe(3);
    two.onRemove();
    expect(attacks()).toBe(withoutTwo);

    creature.combatRound = new CombatRound(creature);
    give(2);
    one = give(1);
    one.onRemove();
    expect(attacks()).toBe(withoutOne);
  });
});
