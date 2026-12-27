/**
 * A fighter who dies while leading a duel lets go of whoever it held, before
 * its OnDeath script runs.
 * @jest-environment node
 */
import '@engine/module';
import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import { CombatRound } from '@engine/combat/CombatRound';
import { CreatureDeathCorpseService } from '@engine/module/creature/CreatureDeathCorpseService';
import { GameState } from '@engine/runtime/GameState';
import { ScriptHook } from '@core/enums/module/ScriptHook';
import { GameObjectType } from '@core/enums/module/GameObjectType';

jest.mock('@engine/module/creature/deathExperience', () => ({ applyDeathExperience: jest.fn() }));

function makeFighter(id: number): any {
  const fighter: any = {
    id,
    objectType: GameObjectType.GameObject | GameObjectType.Creature,
    combatData: {},
    actionQueue: [],
    scripts: {},
    equipment: {},
    animationState: {},
    isDead: () => false,
    isPartyMember: () => false,
    onCombatRoundEnd: jest.fn(),
    weaponPowered: jest.fn(),
    unlinkFromEncounter: jest.fn(),
    clearEffectsOnDeath: jest.fn(),
    scheduleDestroyAsCorpse: jest.fn(),
  };
  fighter.combatRound = new CombatRound(fighter);
  return fighter;
}

describe('dying in a duel', () => {
  beforeAll(() => {
    GameState.PartyManager = { party: [], getCurrentPlayer: (): undefined => undefined } as any;
  });

  it('lets go of the fighter it held', () => {
    const leader = makeFighter(1);
    const held = makeFighter(2);
    leader.combatRound.startCombatRound(held, true, true, 0);
    held.combatRound.startCombatRound(leader, true, false, 0);
    held.combatRound.pauseRound(leader, 1500, true);

    let heldWhenScriptRan: boolean | undefined;
    leader.scripts[ScriptHook.CreatureOnDeath] = {
      run: () => { heldWhenScriptRan = held.combatRound.roundPaused; },
    };
    leader.isDead = () => true;
    const service = new CreatureDeathCorpseService(leader, { getParty: (): unknown[] => [] } as any);
    jest.spyOn(service, 'playDeathAnimation').mockImplementation(() => {});
    service.onDeath();

    expect(heldWhenScriptRan).toBe(false);
    expect(held.combatRound.infinitePause).toBe(false);
    expect(held.combatRound.engaged).toBe(false);
    expect(leader.combatRound.roundStarted).toBe(false);
  });
});
