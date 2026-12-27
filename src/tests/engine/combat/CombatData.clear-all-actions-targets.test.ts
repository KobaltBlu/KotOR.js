/**
 * Throwing orders away forgets the targets of those that were under way: an
 * attack's attack targets, a power's targets. An attack still waiting in the
 * round's schedule is no order yet, so the targets stay.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { CombatData } from '@engine/combat/CombatData';
import { ActionType } from '@core/enums/actions/ActionType';
import { CombatMode } from '@core/enums/combat/CombatMode';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { GameObjectActionService } from '@engine/module/game-object/GameObjectActionService';

const foe: any = { id: 2 };

function makeCreature(...types: ActionType[]): any {
  const queue: any = types.map((type) => ({ type, dispose: (): void => undefined }));
  queue.clear = () => { queue.length = 0; };
  const self: any = {
    id: 1,
    objectType: GameObjectType.GameObject | GameObjectType.Creature,
    actionQueue: queue,
    setComputedPath: (): void => undefined,
    setCombatMode: jest.fn(),
  };
  self.combatData = new CombatData(self);
  self.combatData.lastAttackTarget = foe;
  self.combatData.lastAttemptedAttackTarget = foe;
  self.combatData.lastSpellTarget = foe;
  self.combatData.lastAttemptedSpellTarget = foe;
  return self;
}

const targets = ({ combatData }: any) => ({
  attack: [combatData.lastAttackTarget, combatData.lastAttemptedAttackTarget],
  spell: [combatData.lastSpellTarget, combatData.lastAttemptedSpellTarget],
});
const kept = [foe, foe];
const forgotten: undefined[] = [undefined, undefined];

describe.each([true, false])('clearing all orders (keeping the unclearable: %s)', (skip) => {
  let clear: (creature: any) => void;
  beforeEach(() => {
    clear = (creature) => new GameObjectActionService(creature, {} as any).clearAllActions(skip);
  });

  it('forgets who an attack was aimed at', () => {
    const creature = makeCreature(ActionType.ActionPhysicalAttacks, ActionType.ActionCombat);
    clear(creature);
    expect(targets(creature)).toEqual({ attack: forgotten, spell: kept });
  });

  it.each([ActionType.ActionCastSpell, ActionType.ActionItemCastSpell])('forgets who a power was aimed at (%s)', (type) => {
    const creature = makeCreature(type);
    clear(creature);
    expect(targets(creature)).toEqual({ attack: kept, spell: forgotten });
  });

  it('keeps the targets of an attack that has not begun', () => {
    const creature = makeCreature(ActionType.ActionCombat, ActionType.ActionMoveToPoint);
    clear(creature);
    expect(targets(creature)).toEqual({ attack: kept, spell: kept });
  });

  it('leaves the counterspell stance when that order goes', () => {
    const creature = makeCreature(ActionType.ActionCounterSpell);
    clear(creature);
    expect(creature.setCombatMode).toHaveBeenCalledWith(CombatMode.NONE, true);
  });
});

it('keeps the target of an attack that may not be cleared', () => {
  const creature = makeCreature(ActionType.ActionPhysicalAttacks);
  creature.actionQueue[0].clearable = false;
  new GameObjectActionService(creature, {} as any).clearAllActions(true);
  expect(targets(creature).attack).toEqual(kept);
});

it('ending combat forgets every target', () => {
  const creature = makeCreature();
  creature.combatData.reset();
  expect(targets(creature)).toEqual({ attack: forgotten, spell: forgotten });
});
