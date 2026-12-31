import '@engine/module';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { ModuleCreatureAmbientState } from '@core/enums/module/ModuleCreatureAmbientState';
import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';
import { StageState } from '@engine/combat-sim/StageState';
import type { GameEffect } from '@engine/effects';
import { GameObjectManager } from '@engine/managers/GameObjectManager';
import { Creature } from '@engine/module/creature/Creature';
import { CreatureLocoState } from '@engine/pathfinding/creatureLoco';
import { startForcePushSequence } from '@engine/pathfinding/forcePushLoco';
import { GameState } from '@engine/runtime/GameState';

const real = { module: GameState.module, objects: GameState.GameObjectManager, rules: GameState.SWRuleSet, party: GameState.PartyManager, variables: GameState.GlobalVariableManager };

describe('putting the stage back', () => {
  let someone: Creature;
  let stage: StageState;

  beforeEach(() => {
    someone = new Creature();
    Object.assign(GameState, {
      module: { area: { creatures: [someone], placeables: [], areaOfEffects: [], spellInstances: [] }, eventQueue: [], effects: [] },
      PartyManager: { party: [] },
      GameObjectManager,
      SWRuleSet: { animations: Array.from({ length: 600 }, (_, row) => ({ name: `row${row}` })) },
      GlobalVariableManager: { Globals: { Boolean: new Map(), Number: new Map(), String: new Map() } },
    });
    someone.hitPoints = 20;
    someone.setHP(20);
    stage = StageState.take();
  });
  afterEach(() => { Object.assign(GameState, { module: real.module, GameObjectManager: real.objects, SWRuleSet: real.rules, PartyManager: real.party, GlobalVariableManager: real.variables }); });

  const restore = () => stage.restore(StageState.standing());

  it('stands someone up who was still lying where a push threw them', () => {
    startForcePushSequence(someone);
    someone.creatureLocoState = CreatureLocoState.ForcePushed;
    someone.ambientAnimState = ModuleCreatureAmbientState.PRONE_FORCE_PUSHED;
    restore();
    expect(someone.forcePushSequenceActive).toBe(false);
    expect(someone.creatureLocoState).toBe(CreatureLocoState.PathWalk);
    expect(someone.ambientAnimState).toBe(ModuleCreatureAmbientState.IDLE);
    expect(someone.animationState.index).toBe(ModuleCreatureAnimState.PAUSE);
  });

  it('does not play getting up from being knocked down', () => {
    const [getUp, stand] = ['getupdead', 'pause1'].map((name) => ({ name }));
    someone.animationState = { index: ModuleCreatureAnimState.PAUSE, animation: getUp, next: [stand], started: true, speed: 1 } as unknown as Creature['animationState'];
    restore();
    expect(someone.animationState.next).toBeUndefined();
    expect(someone.animationState.animation).not.toBe(getUp);
  });

  it('takes off what an effect leaves behind when it goes', () => {
    const daze = {} as GameEffect;
    const push = {} as GameEffect;
    someone.effects = [push];
    someone.removeEffect = (effect) => {
      someone.effects = someone.effects.filter((each) => each !== effect);
      if (effect === push) someone.effects.push(daze);
    };
    restore();
    expect(someone.effects).toEqual([]);
  });
});
