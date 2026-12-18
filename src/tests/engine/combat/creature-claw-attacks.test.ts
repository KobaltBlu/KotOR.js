/**
 * Creatures with claws attack like everyone else: the round's attack count,
 * all made with the first claw when both hands are empty, and a weapon in
 * hand (ranged included) wins over the claws.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    TwoDAManager: { datatables: new Map() },
    FeedbackMessageManager: { AddMessage: jest.fn(), GetFeedbackTypeEnabled: () => false },
    SWRuleSet: { animationIdMap: new Map() },
    TLKManager: { GetStringById: () => ({ Value: '', getDisplayText: () => '' }) },
    PartyManager: { party: [] as any[], getCurrentPlayer: (): any => undefined },
    GameKey: 0,
  },
}));

jest.mock('@engine/odyssey', () => ({
  OdysseyModelAnimation: {
    GetAnimation2DA: (name: string) =>
      name ? { name, __rowlabel: name, __index: name } : undefined,
  },
}));

jest.mock('@engine/effects', () => ({
  EffectDamage: class {
    ints: number[] = [];
    setCreator() {}
    setInt(i: number, v: number){ this.ints[i] = v; }
    getInt(i: number){ return this.ints[i] ?? -1; }
  },
}));

jest.mock('@engine/effects/EffectDamage', () => ({
  EffectDamage: class {
    ints: number[] = [];
    setCreator() {}
    setInt(i: number, v: number){ this.ints[i] = v; }
    getInt(i: number){ return this.ints[i] ?? -1; }
  },
}));

jest.mock('@engine/effects/effect-bonuses', () => ({
  getAttackEffectBonus: () => 0,
  getDamageIncreaseBonusesByChannel: (): any[] => [],
}));

jest.mock('@engine/render/TextSprite3D', () => ({
  TextSprite3D: { CreateOnObject: jest.fn() },
}));

jest.mock('@engine/combat/combat-projectile', () => ({
  getProjectileImpactPosition: () => ({ x: 1, y: 2, z: 3, clone: () => ({ x: 1, y: 2, z: 3 }) }),
  spawnCombatProjectile: jest.fn(),
}));

jest.mock('@engine/pathfinding/visual-los', () => ({
  hasVisualLos: () => true,
}));

jest.mock('@engine/combat/ranged-impact-vfx', () => ({
  signalRangedImpactVfx: jest.fn(),
  spawnWorldImpactVfx: jest.fn(),
}));

jest.mock('@engine/combat/attack-summary-feedback', () => ({
  formatAttackSummaryFeedback: () => ({ message: '', color: 0 }),
  AttackSummaryStrRef: {},
}));

jest.mock('@engine/combat/duel-debug', () => ({
  duelLog: () => {},
  duelWho: () => '',
}));

jest.mock('@engine/combat/combat-round-pause', () => ({
  shouldEndRoundOnPauseExpiry: () => false,
  shouldSnapCombatReady: () => false,
}));

jest.mock('@engine/combat/queue-attack-actions', () => ({
  queueAttackActions: () => {},
}));

jest.mock('@engine/combat/damage-mitigation', () => ({
  damageFlagsFromChannels: () => 0,
  mitigateDamageAmount: jest.fn((n: number) => n),
  scaleDamageChannels: (c: unknown) => c,
}));


import { CombatRound } from '@engine/combat/CombatRound';
import { CombatRoundAction } from '@engine/combat/CombatRoundAction';
import { CombatAttackData } from '@engine/combat/CombatAttackData';
import { ModuleCreatureArmorSlot } from '@core/enums/module/ModuleCreatureArmorSlot';

const claw = (name: string) => ({ name, isRangedWeapon: () => false });

function swings(equipment: Record<string, any>, onHand = 1, offHand = 0){
  const creature = { equipment } as any;
  const round = new CombatRound(creature);
  round.attackList = [0, 1, 2, 3, 4].map(() => new CombatAttackData());
  round.currentAttack = 0;
  round.onHandAttacks = onHand;
  round.offHandAttacks = offHand;
  const made: Array<[string | undefined, number]> = [];
  jest.spyOn(round, 'calculateWeaponAttack').mockImplementation(((_c: any, weapon: any, slot: number) => {
    made.push([weapon?.name, slot]);
    round.currentAttack++;
  }) as any);
  round.resolveMeleeAttack(creature, new CombatRoundAction(creature));
  return made;
}

describe('creature claw attacks', () => {
  it('a creature with two claws gets one attack a round, not one per claw', () => {
    expect(swings({ CLAW1: claw('left'), CLAW2: claw('right') })).toEqual([
      ['left', ModuleCreatureArmorSlot.CLAW1],
    ]);
  });

  it('extra attacks from effects are made with the first claw too', () => {
    expect(swings({ CLAW1: claw('left'), CLAW2: claw('right'), CLAW3: claw('bite') }, 2)).toEqual([
      ['left', ModuleCreatureArmorSlot.CLAW1],
      ['left', ModuleCreatureArmorSlot.CLAW1],
    ]);
  });

  it('a creature with only a bite attacks unarmed', () => {
    expect(swings({ CLAW3: claw('bite') })).toEqual([[undefined, ModuleCreatureArmorSlot.CLAW1]]);
  });

  it('a weapon in hand is used instead of the claws', () => {
    expect(swings({ RIGHTHAND: claw('blade'), CLAW1: claw('left'), CLAW2: claw('right') })).toEqual([
      ['blade', ModuleCreatureArmorSlot.RIGHTHAND],
    ]);
  });

  it('usesCreatureWeapons needs empty hands and a natural weapon', () => {
    expect(CombatRound.usesCreatureWeapons({ equipment: { CLAW1: {} } } as any)).toBe(true);
    expect(CombatRound.usesCreatureWeapons({ equipment: { CLAW2: {}, LEFTHAND: {} } } as any)).toBe(false);
    expect(CombatRound.usesCreatureWeapons({ equipment: {} } as any)).toBe(false);
  });

  it('attack resolution has no separate per-claw path, so a held ranged weapon is fired', () => {
    const src = fs.readFileSync(srcPath('engine', 'combat', 'CombatRound.ts'), 'utf8');
    const body = src.match(/\n  resolveAttack\(creature[\s\S]*?\r?\n  \}\r?\n/)?.[0] ?? '';
    expect(body).toMatch(/isRangedWeapon/);
    expect(body).not.toMatch(/isSimpleCreature/);
    expect(src).not.toMatch(/resolveSimpleCreatureAttacks/);
  });
});
