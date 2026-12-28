/**
 * @jest-environment node
 *
 * Who a mine on the ground spares, and the tag and DCs of doors and mines.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { CombatFeatType } from '@core/enums/combat/CombatFeatType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ModuleTriggerType } from '@core/enums/module/ModuleTriggerType';
import { Trigger } from '@engine/module/Trigger';
import { GameState } from '@engine/runtime/GameState';

const G = GameState as any;
const IMMUNITY_TRAP = 5;

function walker(over: any = {}): any {
  return {
    objectType: GameObjectType.GameObject | GameObjectType.Creature,
    feats: [], immunities: [], inParty: false,
    getHasFeat(feat: number){ return this.feats.includes(feat); },
    isPartyMember(){ return this.inParty; },
    combatRound: { hasEffectImmunity: (creature: any, type: number) => creature.immunities.includes(type) },
    ...over,
  };
}
function mine(): any {
  const trigger: any = Object.create(Trigger.prototype);
  return Object.assign(trigger, {
    type: ModuleTriggerType.TRAP, triggered: false, trapOneShot: true, isHostile: () => true,
  });
}

describe('ground mines', () => {
  let leader: any;
  beforeEach(() => {
    leader = walker({ inParty: true });
    G.PartyManager = { getCurrentPlayer: () => leader };
    G.GameKey = GameEngineType.TSL;
  });

  it('go off for an enemy, but not for one immune to traps', () => {
    for(const game of [GameEngineType.KOTOR, GameEngineType.TSL]){
      G.GameKey = game;
      expect(mine().canTrigger(walker())).toBe(true);
      expect(mine().canTrigger(walker({ immunities: [IMMUNITY_TRAP] }))).toBe(false);
    }
  });

  it('spare a creature with Mine Immunity', () => {
    expect(mine().canTrigger(walker({ feats: [CombatFeatType.MINE_IMMUNITY] }))).toBe(false);
  });

  it('spare the whole party while its leader has Point Guard', () => {
    leader.feats = [CombatFeatType.POINT_GUARD];
    expect(mine().canTrigger(walker({ inParty: true }))).toBe(false);
    expect(mine().canTrigger(walker())).toBe(true);
    leader.feats = [];
    expect(mine().canTrigger(walker({ inParty: true, feats: [CombatFeatType.POINT_GUARD] }))).toBe(true);
  });
});
