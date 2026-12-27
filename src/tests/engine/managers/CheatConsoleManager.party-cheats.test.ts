/**
 * What the original console cheats do to the party.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { CheatConsoleManager } from '@engine/managers/CheatConsoleManager';
import { GameState } from '@engine/runtime/GameState';
import { PartyManager } from '@engine/managers/PartyManager';
import { Creature } from '@engine/module/creature/Creature';
import { GameEffectFactory } from '@engine/effects/GameEffectFactory';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';

const giveXP = jest.fn();
let player: any;
let companion: any;

beforeEach(() => {
  giveXP.mockClear();
  player = { plot: false, classes: [{ label: 'Soldier' }], level: 3, getTotalClassLevel(){ return this.level; }, getXP: () => 5500 };
  companion = { plot: false };
  (GameState as any).PartyManager = { Player: player, party: [companion, player], GiveXP: giveXP, getCurrentPlayer: () => companion };
  (GameState as any).SWRuleSet = { expTable: { expList: Array.from({ length: 21 }, (_, level) => level * (level + 1) * 500) } };
});

describe('addexp and addlevel', () => {
  it('addexp is shared by the party', () => {
    CheatConsoleManager.addEXP(250);
    CheatConsoleManager.addEXP(-5);
    expect(giveXP.mock.calls).toEqual([[250]]);
  });

  it("addlevel gives the whole total of the player's next level", () => {
    CheatConsoleManager.addLevel();
    expect(giveXP.mock.calls).toEqual([[6000]]);
  });

  it('addlevel stops at 15 without a Jedi class, and at 20', () => {
    player.level = 15;
    CheatConsoleManager.addLevel();
    expect(giveXP).not.toHaveBeenCalled();
    player.classes.push({ label: 'JediGuardian' });
    CheatConsoleManager.addLevel();
    expect(giveXP).toHaveBeenCalledTimes(1);
    player.level = 20;
    CheatConsoleManager.addLevel();
    expect(giveXP).toHaveBeenCalledTimes(1);
  });
});

it('heal gets the controlled character up first, then heals it in full', () => {
  const applied: any[] = [];
  (GameState as any).GameEffectFactory = GameEffectFactory;
  Object.assign(companion, { getMaxHP: () => 48, getMaxFP: () => 30, setFP: jest.fn(), addEffect: (effect: any, type: number) => applied.push([effect.type, type, effect.getInt(0) ?? 0]) });
  CheatConsoleManager.heal();
  expect(applied).toEqual([
    [GameEffectType.EffectResurrection, GameEffectDurationType.INSTANT, 0],
    [GameEffectType.EffectHeal, GameEffectDurationType.INSTANT, 48],
  ]);
  expect(companion.setFP).toHaveBeenCalledWith(30);
});

describe('invulnerability', () => {
  it("sets everyone's plot flag to the opposite of the player's", () => {
    companion.plot = true;
    CheatConsoleManager.invulnerability();
    expect([player.plot, companion.plot]).toEqual([true, true]);
    CheatConsoleManager.invulnerability();
    expect([player.plot, companion.plot]).toEqual([false, false]);
  });
});

it('the give-item cheats hand out nothing for a negative count', () => {
  const give = jest.spyOn(CheatConsoleManager, 'giveItem').mockReturnValue(undefined);
  const amount = (raw?: string) => {
    CheatConsoleManager.giveMedPacks(CheatConsoleManager.clampGiveItemCount(raw));
    return give.mock.calls[give.mock.calls.length - 1][1];
  };
  expect([amount('5'), amount('0'), amount(), amount('200')]).toEqual([5, 99, 99, 99]);
  expect(amount('-5')).toBe(-5);
  give.mockRestore();
  expect(CheatConsoleManager.giveItem('g_i_medeqpmnt02', -5)).toBeUndefined();
});

describe('credits and alignment', () => {
  const icon = jest.fn();
  beforeEach(() => {
    icon.mockClear();
    (GameState as any).UINotificationManager = { EnableUINotificationIconType: icon };
  });

  it('credits come without the icon, up to 999,999,999', () => {
    (GameState as any).PartyManager = PartyManager;
    PartyManager.Gold = 0;
    CheatConsoleManager.giveCredits(50);
    expect(PartyManager.Gold).toBe(99);
    CheatConsoleManager.giveCredits(2000000000);
    expect(PartyManager.Gold).toBe(999999999);
    expect(icon).not.toHaveBeenCalled();
    PartyManager.AddGold(-10);
    expect([PartyManager.Gold, icon.mock.calls.length]).toEqual([999999989, 1]);
    PartyManager.Gold = 0;
  });

  it('light side points come without the icon a script would show', () => {
    const jedi: any = Object.create(Creature.prototype);
    Object.assign(jedi, { goodEvil: 50, isPartyMember: () => true, isPlayerCharacter: () => true, setGoodEvilQuiet(v: number){ this.goodEvil = v; } });
    (GameState as any).PartyManager.getCurrentPlayer = () => jedi;
    CheatConsoleManager.addLightSide(20);
    expect(jedi.goodEvil).toBe(70);
    expect(icon).not.toHaveBeenCalled();
    jedi.adjustAlignment(5, 3);
    expect(jedi.goodEvil).toBe(65);
    expect(icon).toHaveBeenCalledTimes(1);
  });
});
