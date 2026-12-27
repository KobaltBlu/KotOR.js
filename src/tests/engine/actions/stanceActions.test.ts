/**
 * KotOR II stances: the stance actions hold a stance on the creature while they
 * run, and IsMeditating reads the meditative one.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

import '@engine/runtime/GameState';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { ActionStanceMeditative } from '@engine/actions/ActionStanceMeditative';
import { ActionStanceTotalDefense } from '@engine/actions/ActionStanceTotalDefense';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { CreatureStance } from '@engine/enums/engine/CreatureStance';
import { GameObjectType } from '@core/enums/module/GameObjectType';

function creature(): any {
  return {
    objectType: GameObjectType.GameObject | GameObjectType.Creature,
    stance: CreatureStance.NONE,
    isDead: () => false,
    isDebilitated: () => false,
    getDeadTemp: () => false,
    clearCombatMode: jest.fn(),
    setAnimationState: jest.fn(),
    setFacingObject: jest.fn(),
    clearLocomotionState: jest.fn(),
  };
}

const isMeditating = (target: unknown) => (NWScriptDefK2.Actions as any)[811].action.call({}, [target]);

describe('meditative stance', () => {
  it('holds the stance while it runs and drops it when it completes', () => {
    const owner = creature();
    const action = new ActionStanceMeditative();
    action.setOwner(owner);
    expect(action.update(0)).toBe(ActionStatus.IN_PROGRESS);
    expect(owner.stance).toBe(CreatureStance.MEDITATIVE);
    expect(isMeditating(owner)).toBe(1);
    let status = ActionStatus.IN_PROGRESS;
    for (let i = 0; i < 10 && status === ActionStatus.IN_PROGRESS; i++) status = action.update(0.02);
    expect(status).toBe(ActionStatus.COMPLETE);
    expect(owner.stance).toBe(CreatureStance.NONE);
    expect(isMeditating(owner)).toBe(0);
  });

  it('drops the stance when the action is cleared before it ends', () => {
    const owner = creature();
    const action = new ActionStanceMeditative();
    action.setOwner(owner);
    action.update(0);
    expect(isMeditating(owner)).toBe(1);
    action.dispose();
    expect(owner.stance).toBe(CreatureStance.NONE);
    expect(isMeditating(owner)).toBe(0);
  });
});

describe('total defense stance', () => {
  it('starts the end-of-round script timer again', () => {
    const owner = creature();
    owner.endRoundScriptTimer = 100;
    const action = new ActionStanceTotalDefense();
    action.setOwner(owner);
    action.update(0);
    expect(owner.endRoundScriptTimer).toBe(3000);
  });

  it('holds total defense, which is not meditating, and drops it when cleared', () => {
    const owner = creature();
    const target = { objectType: GameObjectType.GameObject | GameObjectType.Creature };
    const action = new ActionStanceTotalDefense();
    action.setOwner(owner);
    (action as any).getParameter = () => target;
    expect(action.update(0)).toBe(ActionStatus.IN_PROGRESS);
    expect(owner.stance).toBe(CreatureStance.TOTAL_DEFENSE);
    expect(isMeditating(owner)).toBe(0);
    action.dispose();
    expect(owner.stance).toBe(CreatureStance.NONE);
  });
});

describe('IsMeditating', () => {
  it('answers no for anything that is not a creature', () => {
    expect(isMeditating(undefined)).toBe(0);
    expect(isMeditating({ objectType: GameObjectType.Placeable, stance: CreatureStance.MEDITATIVE })).toBe(0);
  });
});
