/**
 * TSL's trained unarmed fighters parry, dodge and take hits with their own clips.
 * @jest-environment node
 */
import '@engine/module';
import { expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { CreatureAnimationService } from '@engine/module/creature/CreatureAnimationService';
import { SWCombatAnimation } from '@engine/rules/SWCombatAnimation';
import { GameState } from '@engine/runtime/GameState';

it('reads the "10" columns for them and the "8" columns for everyone else', () => {
  const names = new Map([[252, 'g8g1'], [482, 'c10p1'], [487, 'c10d1']].map(([id, name]) => [id, { name }] as [number, any]));
  const attack = { combatAnimation: SWCombatAnimation.From2DA({ __rowlabel: '94', parry8: '252', dodge8: '252', damage8: '252', parry10: '482', dodge10: '482', damage10: '487' }) };
  const animationNameMap = new Map<string, any>([['c2a1', attack], ...[...names.values()].map((a) => [a.name, a] as [string, any])]);
  const rules: any = { animationIdMap: names, animationNameMap };
  (GameState as any).SWRuleSet = rules;
  (GameState as any).GameKey = GameEngineType.TSL;
  let trained = true;
  const host: any = {
    equipment: {}, creatureAppearance: { modeltype: 'B' }, getHasFeat: (id: number) => trained && id === 207,
    getCombatAnimationWeaponType: () => 8, getCombatAnimationAttackType: () => 'g', getModelAnimationByName: () => ({}),
  };
  const service = new CreatureAnimationService(host, { getSWRuleSet: () => rules } as any);
  const clips = () => [service.getParryAnimation('c2a1'), service.getDodgeAnimation('c2a1'), service.getDamageAnimation('c2a1')].map((a) => a.name);
  expect(clips()).toEqual(['c10p1', 'c10p1', 'c10d1']);
  trained = false;
  expect(clips()).toEqual(['g8g1', 'g8g1', 'g8g1']);
});
