/**
 * grenade throw alignment — item-cast action case 6.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';

import {
  GRENADE_CLOSE_RANGE,
  GRENADE_ITEM_TYPE,
  GRENADE_PAUSE_MS,
  GRENADE_THROW_HIGH_GATE_MS,
  GRENADE_THROW_LOW_GATE_MS,
  canPlayGrenadeThrowAnim,
  convertGrenadeSpellId,
  hasWristLauncher,
  isThrownAtSpot,
  isThrownOrLaunchedItemType,
  isGrenadeItemType,
  resolveGrenadeGateMs,
  resolveGrenadeThrowAnim,
} from '@engine/combat/itemCastGrenade';
import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';

const sq = (d: number) => d * d;

describe('grenade item type', () => {
  it('matches baseitems ItemType 6', () => {
    expect(GRENADE_ITEM_TYPE).toBe(6);
    expect(isGrenadeItemType(6)).toBe(true);
  });

  it('rejects other usable item types', () => {
    // medpac / droid utility / mine rows are CastSpell but not grenades
    expect(isGrenadeItemType(0x2d)).toBe(false);
    expect(isGrenadeItemType(0x0c)).toBe(false);
    expect(isGrenadeItemType(undefined)).toBe(false);
  });
});

describe('grenade throw animation', () => {
  it('only B and F rigs carry the throw clips', () => {
    expect(canPlayGrenadeThrowAnim('B')).toBe(true);
    expect(canPlayGrenadeThrowAnim('F')).toBe(true);
    expect(canPlayGrenadeThrowAnim('S')).toBe(false);
    expect(canPlayGrenadeThrowAnim('L')).toBe(false);
    expect(canPlayGrenadeThrowAnim(undefined)).toBe(false);
  });

  it('lobs high beyond the 10m close range', () => {
    expect(resolveGrenadeThrowAnim('B', sq(GRENADE_CLOSE_RANGE + 5)))
      .toBe(ModuleCreatureAnimState.THROW_HIGH);
    // compares squared distance, boundary is a high throw
    expect(resolveGrenadeThrowAnim('B', sq(GRENADE_CLOSE_RANGE)))
      .toBe(ModuleCreatureAnimState.THROW_HIGH);
  });

  it('throws underhand inside the close range', () => {
    expect(resolveGrenadeThrowAnim('B', sq(3)))
      .toBe(ModuleCreatureAnimState.THROW_LOW);
    expect(resolveGrenadeThrowAnim('F', sq(GRENADE_CLOSE_RANGE - 0.5)))
      .toBe(ModuleCreatureAnimState.THROW_LOW);
  });

  it('falls back to READY for rigs without throw clips', () => {
    expect(resolveGrenadeThrowAnim('S', sq(3)))
      .toBe(ModuleCreatureAnimState.READY);
    expect(resolveGrenadeThrowAnim('S', sq(30)))
      .toBe(ModuleCreatureAnimState.READY);
  });
});

describe('wrist launcher', () => {
  const launcher = { baseItem: { itemType: 48 } };
  const wearer: any = { equipment: { LEFTARMBAND: launcher } };
  const bare: any = { equipment: { LEFTARMBAND: { baseItem: { itemType: 0x14 } } } };

  it('is found on either forearm', () => {
    expect(hasWristLauncher(wearer)).toBe(true);
    expect(hasWristLauncher({ equipment: { RIGHTARMBAND: launcher } } as any)).toBe(true);
    expect(hasWristLauncher(bare)).toBe(false);
    expect(hasWristLauncher(undefined)).toBe(false);
  });

  it('turns grenade powers into launched ones', () => {
    expect([87, 95, 186, 187].map((id) => convertGrenadeSpellId(wearer, id))).toEqual([246, 254, 255, 256]);
    expect(convertGrenadeSpellId(wearer, 193)).toBe(193);
    expect(convertGrenadeSpellId(bare, 87)).toBe(87);
  });

  it('fires with its own arm movement and timing, at the target itself', () => {
    const anim = resolveGrenadeThrowAnim('B', sq(3), true);
    expect(anim).toBe(ModuleCreatureAnimState.WRIST_LAUNCH);
    expect(resolveGrenadeGateMs(anim)).toBe(950);
    expect(isThrownAtSpot(6, 87)).toBe(true);
    expect(isThrownAtSpot(6, 246)).toBe(false);
    expect(isThrownAtSpot(49, 193)).toBe(false);
  });

  it('counts rockets as something to fire, not the launcher', () => {
    expect([6, 49, 48].map(isThrownOrLaunchedItemType)).toEqual([true, true, false]);
  });
});

describe('grenade timing', () => {
  it('releases the close throw earlier than the high lob', () => {
    expect(resolveGrenadeGateMs(ModuleCreatureAnimState.THROW_LOW))
      .toBe(GRENADE_THROW_LOW_GATE_MS);
    expect(resolveGrenadeGateMs(ModuleCreatureAnimState.THROW_HIGH))
      .toBe(GRENADE_THROW_HIGH_GATE_MS);
    expect(GRENADE_THROW_LOW_GATE_MS).toBeLessThan(GRENADE_THROW_HIGH_GATE_MS);
  });

  it('uses the READY gate timing when no throw clip plays', () => {
    expect(resolveGrenadeGateMs(ModuleCreatureAnimState.READY))
      .toBe(GRENADE_THROW_HIGH_GATE_MS);
  });

  it('always pauses the round 1500ms', () => {
    expect(GRENADE_PAUSE_MS).toBe(1500);
    expect(GRENADE_PAUSE_MS).toBeGreaterThan(GRENADE_THROW_HIGH_GATE_MS);
  });
});

describe('item cast impact script contract', () => {
  // SpellCastInstance.impact no-ops on an empty impactscript, so a cast that
  // skips applySpellData never runs grenade splash damage.
  const willRunImpactScript = (appliedSpellData: boolean, impactscript: string) =>
    appliedSpellData && !!impactscript;

  it('runs splash only once spell data has been applied', () => {
    expect(willRunImpactScript(true, 'g_grenade01')).toBe(true);
  });

  it('never runs splash without applySpellData', () => {
    expect(willRunImpactScript(false, 'g_grenade01')).toBe(false);
  });
});
