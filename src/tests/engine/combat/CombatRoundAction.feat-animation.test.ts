/**
 * Which clip a melee attack plays, by game, weapon and feat.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    TwoDAManager: { datatables: { get: (): undefined => undefined } },
  },
}));

jest.mock('@engine/odyssey', () => ({
  OdysseyModelAnimation: {
    GetAnimation2DA: (name: string) => ({ name }),
  },
}));

jest.mock('@core/utility/BitWise', () => ({
  BitWise: {
    InstanceOfObject: (obj: unknown) => !!obj,
    InstanceOf: () => true,
  },
}));

import { CombatRoundAction, rangedAttackClipName } from '@engine/combat/CombatRoundAction';
import { pickMeleeAttackClip } from '@engine/combat/meleeAttackClip';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { CombatFeatType } from '@core/enums/combat/CombatFeatType';

function makeAction(featId?: number, wield = 1) {
  const owner = {
    getCombatAnimationAttackType: () => 'm',
    getCombatAnimationWeaponType: () => wield,
    isDuelingObject: () => false,
  };
  const action = new CombatRoundAction(owner as any);
  action.target = { id: 2 } as any;
  if(featId != null){
    action.setFeat({ id: featId, icon: 'ipowerattack' } as any);
  }
  return action;
}

const G = jest.requireMock('@engine/runtime/GameState') as any;

const nameFor = (featId?: number, wield = 2) => {
  const action = makeAction(featId, wield);
  action.calculateAttackAnimation();
  return action.animationName;
};

describe('CombatRoundAction.calculateAttackAnimation', () => {
  beforeEach(() => { G.GameState.GameKey = GameEngineType.KOTOR; });

  it.each([
    [CombatFeatType.CRITICAL_STRIKE, 'f2a1', 'g1a1'],
    [CombatFeatType.FLURRY, 'f2a2', 'g1a2'],
    [CombatFeatType.POWER_ATTACK, 'f2a3', 'g1a1'],
  ])('K1 feat %i has one clip per weapon, and the stun baton its plain swings', (featId, sword, baton) => {
    expect(nameFor(featId, 2)).toBe(sword);
    expect(nameFor(featId, 1)).toBe(baton);
  });

  it.each([
    [CombatFeatType.CRITICAL_STRIKE, 3, /^f3a1[abc]$/],
    [CombatFeatType.MASTER_FLURRY, 4, /^f4a2[abc]$/],
    [CombatFeatType.IMPROVED_POWER_ATTACK, 8, /^f10a3[abc]$/],
  ])('TSL feat %i with wield %i picks one of three clips', (featId, wield, pattern) => {
    G.GameState.GameKey = GameEngineType.TSL;
    expect(nameFor(featId, wield)).toMatch(pattern);
  });

  it('Shield Breaker punches in TSL', () => {
    G.GameState.GameKey = GameEngineType.TSL;
    expect(nameFor(CombatFeatType.SHIELD_BREAKER, 2)).toBe('powerpunch');
  });

  it('a plain attack outside a duel uses the generic swings', () => {
    expect(nameFor(undefined, 2)).toMatch(/^g2a[12]$/);
    expect(nameFor(undefined, 1)).toMatch(/^g1a[12]$/);
  });

  it.each([
    [CombatFeatType.FORCE_JUMP, 2, 'f2a4'],
    [CombatFeatType.FORCE_JUMP_ADVANCED, 3, 'f3a4'],
    [CombatFeatType.FORCE_JUMP_MASTERY, 4, 'f4a4'],
  ])('Force Jump feat %i with wield %i leaps with %s', (featId, wield, name) => {
    // The jump stamps only featId on the round action (no talent object).
    const action = makeAction(undefined, wield);
    action.featId = featId;
    action.calculateAttackAnimation();
    expect(action.animationName).toBe(name);
  });

  it('names a K1 heavy weapon Sniper Shot as its table does', () => {
    expect(rangedAttackClipName('b', 9, 3)).toBe('g9a3');
    expect(rangedAttackClipName('b', 9, 1)).toBe('b9a1');
    G.GameState.GameKey = GameEngineType.TSL;
    expect(rangedAttackClipName('b', 9, 3)).toBe('b9a3');
  });
});

describe('pickMeleeAttackClip', () => {
  const pick = (over: any = {}) => pickMeleeAttackClip({ tsl: true, weaponDigit: 2, featId: 0, dueling: false, ...over })!.name;
  const last = () => 0.999;

  it('never repeats a duel blow', () => {
    let lastSwing = -1;
    for(let i = 0; i < 200; i++){
      const clip = pickMeleeAttackClip({ tsl: false, weaponDigit: 2, featId: 0, dueling: true, lastSwing })!;
      expect(clip.name).toBe(`c2a${clip.swing + 1}`);
      expect(clip.swing).not.toBe(lastSwing);
      lastSwing = clip.swing;
    }
  });

  it('TSL has five plain swings, K1 two', () => {
    expect(pick({ random: last })).toBe('g2a5');
    expect(pick({ random: last, tsl: false })).toBe('g2a2');
  });

  it('a trained unarmed fighter learns more duel blows with levels', () => {
    const trained = { weaponDigit: 8, trainedUnarmed: true };
    expect(pick({ ...trained, random: last })).toBe('g10a5');
    const known = (level: number) => new Set(Array.from({ length: 300 }, () => pick({ ...trained, dueling: true, level }))).size;
    expect([3, 4, 7, 10].map(known)).toEqual([2, 3, 4, 5]);
    expect(pick({ weaponDigit: 8, random: last })).toBe('g8a2');
  });
});
