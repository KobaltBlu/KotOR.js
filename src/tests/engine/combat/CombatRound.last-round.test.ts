/**
 * What GetLastHostileTarget, GetLastAttackAction, GetLastForcePowerUsed and
 * GetLastCombatFeatUsed say about a creature's last round.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { CombatActionType } from '@core/enums/combat/CombatActionType';
import { CombatRound } from '@engine/combat/CombatRound';
import { CombatData } from '@engine/combat/CombatData';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';

const ask = (creature: any) => [721, 722, 723, 724].map((id) => (NWScriptDefK1 as any).Actions[id].action.call({ caller: creature }, [creature]));
const NOTHING = [undefined, -1, -1, 0];

describe('last round', () => {
  const partyManager = GameState.PartyManager;
  let creature: any, enemy: any, seenByScript: any[];

  beforeEach(() => {
    GameState.PartyManager = { getCurrentPlayer: (): undefined => undefined, party: [] } as any;
    enemy = { id: 2, objectType: GameObjectType.GameObject | GameObjectType.Creature, isDead: () => false };
    seenByScript = [];
    creature = {
      id: 1, objectType: GameObjectType.GameObject | GameObjectType.Creature,
      equipment: {}, isDead: () => false, isSimpleCreature: () => true,
      actionQueue: { actionTypeExists: () => false, add: () => {} },
      onCombatRoundEnd: () => { seenByScript = ask(creature); },
    };
    creature.combatData = new CombatData(creature);
    creature.combatRound = new CombatRound(creature);
  });
  afterEach(() => { GameState.PartyManager = partyManager; });

  const endRound = (action: any, target = enemy) => {
    creature.combatRound.roundStarted = true;
    creature.combatRound.action = action;
    creature.combatData.lastAttackTarget = target;
    creature.combatRound.endCombatRound({ skipQueueAttackActions: true });
  };
  /** As in play: the order is dropped when the cast is done, before the round ends. */
  const endCastRound = (actionType: number, spellId: number, powerId: number) => {
    creature.combatRound.roundStarted = true;
    creature.combatRound.action = { actionType, spell: { id: spellId } };
    creature.combatRound.setSpellCastRound(powerId, 0);
    creature.combatRound.removeSpellActionFromRound();
    endRound(creature.combatRound.action);
  };
  const castPower = (id: number) => endCastRound(CombatActionType.CAST_SPELL, id, id);
  const useItem = (id: number) => endCastRound(CombatActionType.ITEM_CAST_SPELL, id, 0);
  const feat = (id: number) => ({ actionType: CombatActionType.ATTACK_USE_FEAT, feat: { id } });

  it('says there was none before the first round, and 0 for something that is no creature', () => {
    expect(ask(creature)).toEqual(NOTHING);
    expect(ask(undefined)).toEqual([undefined, 0, 0, 0]);
  });

  it('counts a round only after its end-of-round script', () => {
    endRound(feat(28));
    expect(seenByScript).toEqual(NOTHING);
    expect(ask(creature)).toEqual([enemy, 3, -1, 28]);

    castPower(9);
    expect(seenByScript).toEqual([enemy, 3, -1, 28]);
    // The feat stays the last one used.
    expect(ask(creature)).toEqual([enemy, 4, 9, 28]);
  });

  it('keeps the last power through plain attacks, and an item counts as power 0', () => {
    castPower(9);
    endRound({ actionType: CombatActionType.ATTACK });
    expect(ask(creature)).toEqual([enemy, 3, 9, 0]);
    useItem(87);
    expect(ask(creature)).toEqual([enemy, 4, 0, 0]);
  });

  it('does not report the feat of a ranged attack', () => {
    creature.equipment.RIGHTHAND = { isRangedWeapon: () => true };
    endRound(feat(30));
    expect(ask(creature)).toEqual([enemy, 3, -1, 0]);
  });

  it('has no target once the target is dead, and forgets everything after combat', () => {
    endRound(feat(28), { ...enemy, isDead: () => true });
    expect(ask(creature)[0]).toBeUndefined();
    creature.combatData.forgetLastRound();
    expect(ask(creature)).toEqual(NOTHING);
  });
});
