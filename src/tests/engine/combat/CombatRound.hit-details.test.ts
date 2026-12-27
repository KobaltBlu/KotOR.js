/**
 * When blows land, who flinches, what a hit shows, and what lightsaber forms
 * do to critical hits.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    TwoDAManager: { datatables: new Map() },
    FeedbackMessageManager: { AddMessage: jest.fn(), GetFeedbackTypeEnabled: () => false },
    SWRuleSet: { animationIdMap: new Map() },
    TLKManager: { GetStringById: () => ({ Value: '', getDisplayText: () => '' }) },
    PartyManager: { party: [] as any[], getCurrentPlayer: (): any => undefined },
    GameKey: 'KOTOR',
  },
}));

jest.mock('@engine/odyssey', () => ({
  OdysseyModelAnimation: { GetAnimation2DA: (): any => undefined },
}));

jest.mock('@engine/effects/EffectDamage', () => ({
  EffectDamage: class {
    ints: number[] = [];
    setCreator() {}
    setInt(i: number, v: number){ this.ints[i] = v; }
    getInt(i: number){ return this.ints[i] ?? -1; }
  },
}));

const effectChannels: { value: number[] } = { value: [] };
jest.mock('@engine/effects/effectBonuses', () => ({
  getAttackEffectBonus: () => 0,
  getDamageIncreaseBonusesByChannel: () => effectChannels.value,
}));

jest.mock('@engine/combat/difficultySettings', () => ({
  getWeaponMaxDice: () => 0,
  weightWeaponDiceRoll: (roll: number) => roll,
}));

jest.mock('@engine/render/TextSprite3D', () => ({
  TextSprite3D: { CreateOnObject: jest.fn() },
}));

jest.mock('@engine/combat/CombatProjectile', () => ({
  getProjectileImpactPosition: (): any => undefined,
  spawnCombatProjectile: jest.fn(),
}));

jest.mock('@engine/pathfinding/visualLos', () => ({ hasVisualLos: () => true }));

jest.mock('@engine/combat/attackSummaryFeedback', () => ({
  formatAttackSummaryFeedback: () => ({ message: '', color: 0 }),
  AttackSummaryStrRef: {},
}));

jest.mock('@engine/combat/duelDebug', () => ({ duelLog: () => {}, duelWho: () => '' }));

jest.mock('@engine/combat/attackActionQueue', () => ({ queueAttackActions: () => {} }));

jest.mock('@engine/combat/damageMitigation', () => ({
  damageFlagsFromChannels: () => 0,
  mitigateDamageAmount: jest.fn((_t: unknown, n: number) => n),
  scaleDamageChannels: (c: unknown) => c,
  sumDamageChannels: () => 0,
}));

jest.mock('@engine/combat/rangedImpactVfx', () => ({ spawnWorldImpactVfx: jest.fn(), VFX_COM_BLASTER_IMPACT_GROUND: 4032 }));

import { Vector3 } from "@math";
import { AttackResult } from '@core/enums/combat/AttackResult';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { CombatRound } from '@engine/combat/CombatRound';
import { spawnWorldImpactVfx } from '@engine/combat/rangedImpactVfx';
import { LightsaberForm } from '@core/enums/combat/LightsaberForm';
import { SWCombatAnimation } from '@engine/rules/SWCombatAnimation';
import { GameState } from '@engine/runtime/GameState';

const state = GameState as any;
beforeEach(() => { state.GameKey = GameEngineType.KOTOR; });

describe('when a swing lands', () => {
  const row = SWCombatAnimation.From2DA({
    __index: 0, __rowlabel: 276, hits: '1', hit1: '500', hit2: '****', hit3: '****', parry0: '278', dodge0: '278',
  } as any);

  it('comes from its own column of the table', () => {
    expect([0, 1, 2, 3].map((swing) => row.getImpactTime(swing))).toEqual([500, 0, 0, 278]);
  });

  it('is found by name when another animation of that name has no row', () => {
    state.SWRuleSet.combatAnimations = [row];
    state.SWRuleSet.animationIdMap = new Map([[276, { nameLower: 'g0a1' }], [379, { nameLower: 'g0a1' }]]);
    expect(CombatRound.getSwingImpactMs({ nameLower: 'g0a1' } as any, 0)).toBe(500);
    expect(CombatRound.getSwingImpactMs({ nameLower: 'c2a6' } as any, 0)).toBe(0);
  });
});

describe('reacting to a blow', () => {
  it('is beyond a helpless creature', () => {
    const held: any = { isDebilitated: () => true, getDebilitatedState: () => 4 };
    const fine: any = { isDebilitated: () => false };
    for(const game of [GameEngineType.KOTOR, GameEngineType.TSL]){
      state.GameKey = game;
      expect([held, fine].map((c) => CombatRound.isTooHelplessToReact(c))).toEqual([true, false]);
    }
  });
});

describe('what a hit shows', () => {
  const shown = (attackResult: AttackResult, plot = false) => {
    const apply = jest.spyOn(CombatRound as any, 'applyInstantVisualEffect').mockImplementation(() => undefined);
    CombatRound.resolveOnHitVisuals({ attackResult, reactObject: { plot }, damageList: [], rangedAttack: true } as any, {} as any);
    const count = apply.mock.calls.length;
    apply.mockRestore();
    return count;
  };

  it('is a flash only for a bolt that is sent back, and nothing on a plot target', () => {
    expect([AttackResult.PARRIED, AttackResult.DEFLECTED, AttackResult.REFLECTED].map((r) => shown(r))).toEqual([0, 1, 0]);
    expect(shown(AttackResult.DEFLECTED, true)).toBe(0);
  });

  it('includes the ground where a bolt fired for show comes down', () => {
    const round = new CombatRound({} as any);
    round.launchBolt = () => {};
    const shot = (attackResult: AttackResult): any => ({
      travelMs: 300, rangedTargetX: 1, rangedTargetY: 2, rangedTargetZ: 3, attackResult,
    });
    round.spawnDischargeVisualProjectile(shot(AttackResult.MISS));
    round.spawnDischargeVisualProjectile(shot(AttackResult.PARRIED));
    round.processPendingDamage(200);
    expect(spawnWorldImpactVfx).not.toHaveBeenCalled();
    round.processPendingDamage(200);
    expect((spawnWorldImpactVfx as jest.Mock).mock.calls.map((call) => call[1])).toEqual([new Vector3(1, 2, 3)]);
  });
});

describe('lightsaber forms in TSL', () => {
  const saber: any = { isLightsaber: () => true, hasKeen: () => false, baseItem: { criticalThreat: 2 } };
  const sword: any = { ...saber, isLightsaber: () => false };
  const jedi = (form: number, hands: Record<string, unknown>): any => ({ equipment: hands, getCurrentForm: () => form });
  const round = new CombatRound({} as any);

  it('make a critical threat harder with Soresu and easier with Ataru', () => {
    const required = (form: number, hands: Record<string, unknown> = { RIGHTHAND: saber }) =>
      round.getCriticalThreatRoll(saber, undefined, jedi(form, hands));
    expect(required(LightsaberForm.ATARU)).toBe(19);
    state.GameKey = GameEngineType.TSL;
    expect([LightsaberForm.SORESU, LightsaberForm.ATARU, 0].map((form) => required(form))).toEqual([20, 18, 19]);
    expect(required(LightsaberForm.ATARU, { RIGHTHAND: sword, LEFTHAND: saber })).toBe(19);
  });

  it('turn bolts only with a lightsaber in the main hand', () => {
    expect(round.getLightsaberFormDeflectionBonus(jedi(LightsaberForm.SORESU, { RIGHTHAND: saber }))).toBe(4);
    expect(round.getLightsaberFormDeflectionBonus(jedi(LightsaberForm.SORESU, { RIGHTHAND: sword, LEFTHAND: saber }))).toBe(0);
  });
});
