/**
 * What TSL adds to attack rolls and damage for feats, the party and Fury.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { GameKey: 'TSL', PartyManager: { party: [] as any[], Player: undefined as any } },
}));

import { CombatFeatType } from '@core/enums/combat/CombatFeatType';
import { WeaponWield } from '@core/enums/combat/WeaponWield';
import { Dice } from '@core/utility/Dice';
import {
  countFuryKill,
  getCrushOppositionBonus,
  getDualStrikeBonus,
  getFeatDamageBonus,
  getInspireFollowersBonus,
  getPlayerCharismaBonus,
  getStrengthDamage,
} from '@engine/combat/tslAttackBonuses';
import { GameState } from '@engine/runtime/GameState';

const make = (o: any = {}): any => ({
  equipment: { RIGHTHAND: o.wield && { getWeaponWield: () => o.wield }, LEFTHAND: o.left },
  combatData: { lastAttemptedAttackTarget: o.after },
  getHasFeat: (id: number) => (o.feats ?? []).includes(id),
  getHasSpell: (id: number) => (o.spells ?? []).includes(id),
  getGoodEvil: () => o.alignment ?? 50,
  getCHA: () => o.cha ?? 10,
  getCurrentForm: () => o.form ?? 0,
  furyKills: o.kills,
});
const party = (player: any, ...others: any[]) => {
  (GameState as any).PartyManager = { Player: player, party: [player, ...others] };
};

describe('TSL attack bonuses', () => {
  beforeEach(() => {
    (GameState as any).GameKey = 'TSL';
    party(undefined);
    (GameState as any).PartyManager.party = [];
  });

  it('gives Dual Strike +2 a rank when an ally is after the same target', () => {
    const foe = make();
    const attacker = make({ feats: [CombatFeatType.DUAL_STRIKE, CombatFeatType.IMPROVED_DUAL_STRIKE] });
    const ally = make();
    party(attacker, ally);
    expect(getDualStrikeBonus(attacker, foe)).toBe(0);
    ally.combatData.lastAttemptedAttackTarget = foe;
    expect(getDualStrikeBonus(attacker, foe)).toBe(4);
    (GameState as any).GameKey = 'KOTOR';
    expect(getDualStrikeBonus(attacker, foe)).toBe(0);
  });

  it('makes a dark party with Crush Opposition harder to hit', () => {
    const dark = make({ spells: [146], alignment: 40 });
    const player = make({ spells: [146, 149], alignment: 10 });
    party(player, dark);
    expect(getCrushOppositionBonus(player)).toEqual({ power: 149, amount: -2 });
    // The player's own power does nothing for the companions.
    expect(getCrushOppositionBonus(dark)).toEqual({ power: 146, amount: -1 });
    dark.getGoodEvil = () => 41;
    expect(getCrushOppositionBonus(dark).amount).toBe(0);
    expect(getCrushOppositionBonus(make({ spells: [149], alignment: 0 })).amount).toBe(0);
  });

  it('helps a party with a light Inspire Followers', () => {
    const light = make({ spells: [169, 172], alignment: 60 });
    const player = make();
    party(player, light);
    expect(getInspireFollowersBonus(player)).toEqual({ power: 172, amount: 2 });
    light.getGoodEvil = () => 59;
    expect(getInspireFollowersBonus(player).amount).toBe(0);
  });

  it('adds the player\'s Charisma for companions only, good or bad', () => {
    const player = make({ cha: 16 });
    const companion = make();
    party(player, companion);
    expect(getPlayerCharismaBonus(player)).toBe(0);
    expect(getPlayerCharismaBonus(companion)).toBe(3);
    player.getCHA = () => 7;
    expect(getPlayerCharismaBonus(companion)).toBe(-2);
    expect(getPlayerCharismaBonus(make())).toBe(0);
  });
});

describe('TSL damage bonuses', () => {
  beforeEach(() => { (GameState as any).GameKey = 'TSL'; });

  it('halves Strength for the off hand and adds half for a weapon used alone', () => {
    const alone = make({ wield: WeaponWield.ONE_HANDED_SWORD });
    expect(getStrengthDamage(alone, 3, false, false)).toBe(4);
    expect(getStrengthDamage(alone, -2, false, false)).toBe(-2);
    expect(getStrengthDamage(alone, 3, false, true)).toBe(1);
    expect(getStrengthDamage(alone, -2, false, true)).toBe(-2);
    expect(getStrengthDamage(make({ wield: WeaponWield.STUN_BATON }), 3, false, false)).toBe(3);
    expect(getStrengthDamage(make({ wield: WeaponWield.ONE_HANDED_SWORD, left: {} }), 3, false, false)).toBe(3);
    expect(getStrengthDamage(make(), 3, false, false)).toBe(3);
    expect(getStrengthDamage(alone, 3, true, false)).toBe(0);
    expect(getStrengthDamage(alone, 3, true, true)).toBe(1);
  });

  it('adds the full Strength to every melee hit in K1', () => {
    (GameState as any).GameKey = 'KOTOR';
    expect(getStrengthDamage(make({ wield: WeaponWield.ONE_HANDED_SWORD }), 3, false, false)).toBe(3);
    expect(getStrengthDamage(make(), 3, false, true)).toBe(3);
    expect(getStrengthDamage(make(), 3, true, true)).toBe(0);
    expect(getFeatDamageBonus(make({ feats: [CombatFeatType.INCREASE_COMBAT_DAMAGE_I] }), 1, false, false)).toBe(0);
  });

  it('counts the best damage feat, melee ones for melee only, and Precise Shot for ranged', () => {
    const both = make({ feats: [CombatFeatType.INCREASE_COMBAT_DAMAGE_I, CombatFeatType.INCREASE_MELEE_DAMAGE_III] });
    expect(getFeatDamageBonus(both, 1, false, false)).toBe(6);
    expect(getFeatDamageBonus(both, 1, true, false)).toBe(2);
    const shot = make({ feats: [CombatFeatType.PRECISE_SHOT_I, CombatFeatType.PRECISE_SHOT_II, CombatFeatType.PRECISE_SHOT_III] });
    expect(getFeatDamageBonus(shot, 1, true, false)).toBe(4);
    expect(getFeatDamageBonus(shot, 1, false, false)).toBe(0);
  });

  it('adds Makashi with a lightsaber and dice for trained bare hands', () => {
    expect(getFeatDamageBonus(make({ form: 259 }), 1, false, true)).toBe(3);
    expect(getFeatDamageBonus(make({ form: 259 }), 1, false, false)).toBe(0);
    const roll = jest.spyOn(Dice, 'roll').mockImplementation(((count: number) => count * 4) as any);
    const trained = make({ feats: [CombatFeatType.ECHANI_STRIKE_II, CombatFeatType.UNARMED_SPECIALIST_VIII] });
    expect(getFeatDamageBonus(trained, 7, false, false)).toBe(8 + 32);
    expect(getFeatDamageBonus(trained, 1, false, false)).toBe(0);
    roll.mockRestore();
  });

  it('counts kills during a Fury up to six', () => {
    const calm = make();
    countFuryKill(calm, { getHP: () => 5 }, 9);
    expect(calm.furyKills).toBeUndefined();
    const angry = make({ kills: 0 });
    countFuryKill(angry, { getHP: () => 10 }, 9);
    expect(angry.furyKills).toBe(0);
    for(let i = 0; i < 8; i++) countFuryKill(angry, { getHP: () => 9 }, 9);
    expect(angry.furyKills).toBe(6);
    expect(getFeatDamageBonus(angry, 1, true, false)).toBe(6);
  });
});
