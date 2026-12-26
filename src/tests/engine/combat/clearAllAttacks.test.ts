import '@engine/module';
import { describe, expect, jest, test } from '@jest/globals';
import { CombatRound } from '@engine/combat/CombatRound';

describe('clearing a round\'s attacks', () => {
  test('a blow already on its way is kept, landed and unused ones are wiped', () => {
    const round = new CombatRound({} as any);
    const [underWay, landed, unused] = round.attackList;
    underWay.damageApplyDelay = 400;
    landed.damageApplyDelay = 0;
    landed.damageApplied = true;
    for(const attack of [underWay, landed, unused]) attack.toHitTotal = 21;
    round.clearAllAttacks();
    expect(underWay.damageApplyDelay).toBe(400);
    expect([underWay, landed, unused].map((attack) => attack.toHitTotal)).toEqual([21, 0, 0]);
  });

  test('a blow on its way lands after its round was cut short', () => {
    const round = new CombatRound({} as any);
    const landed = jest.spyOn(round, 'signalAttackResult').mockImplementation(() => {});
    round.currentAttack = 1;
    round.attackList[0].damageApplyDelay = 400;
    round.roundStarted = round.roundPaused = false;
    round.update(0.3);
    expect(landed).not.toHaveBeenCalled();
    round.update(0.2);
    expect(landed).toHaveBeenCalledWith(round.attackList[0]);
  });
});
