/**
 * What the Messages screen says about a fight.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const TLK: Record<number, string> = {
  0: 'Bad StrRef', 0x289: 'Other', 0x144: 'Demolitions', 0x149: 'Security', 0x14a: 'Treat Injury',
  0x55a: 'Impossible', 0x5ef: 'Skill Too Low', 0x5f9: 'Disable Mine', 0x5fa: 'Set Mine', 0x7e28: 'Journal Updated:',
  0x55f: 'Fortitude Save', 0x570: 'success', 0x571: 'failure',
  0x57a: '<CUSTOM0> damaged: <CUSTOM2>', 0x57b: '<CUSTOM0> damages <CUSTOM1> for <CUSTOM2> damage',
  0x57e: '<CUSTOM0> <CUSTOM1>. <CUSTOM2>! <CUSTOM3> (roll <CUSTOM4><CUSTOM5>) vs. DC <CUSTOM6>',
  0x57f: '<CUSTOM0> killed <CUSTOM1>: <CUSTOM2> XP',
  0x580: '<CUSTOM0> <CUSTOM1> <CUSTOM2>: <CUSTOM3> (roll <CUSTOM4> <CUSTOM5> <CUSTOM6> <CUSTOM7>) vs. DC <CUSTOM8>',
  0x58f: 'physical <CUSTOM0>', 0x5a4: 'fire <CUSTOM0>', 0x5a8: 'energy <CUSTOM0>',
  0x5b1: '<CUSTOM0> : Damage Reduction absorbs <CUSTOM1> damage : <CUSTOM2> points remaining',
  0x5c1: 'You cannot damage your target', 0x5c8: '<CUSTOM0> is immune to critical hits',
  0x7e24: '<CUSTOM0> uses <CUSTOM1>.', 0xa416: 'Force Points spent:', 0xa418: 'alignment adjustment', 0x20: 'Stun',
  0xa42e: '<CUSTOM0> <CUSTOM1>', 0xa430: 'is stunned', 0xa459: 'is not stunned',
  0xa43a: '<CUSTOM0> <CUSTOM1> with attack on <CUSTOM2>', 0xa43b: 'succeeds', 0xa43c: 'fails',
  0xa487: '<CUSTOM0> with <CUSTOM1> vs. Defense <CUSTOM2> for damage <CUSTOM3>. ', 0xa495: 'Hit', 0xa496: 'Miss',
  0x9487: '<CUSTOM0> successfully detects <CUSTOM1>: awareness <CUSTOM2> vs. stealth <CUSTOM3>',
  0xa48a: '<CUSTOM0> Stealth Breakdown: <CUSTOM1> = roll <CUSTOM2> + stealth skill rank <CUSTOM3>',
  0xa48b: '<CUSTOM0> Awareness Breakdown: <CUSTOM1> = roll <CUSTOM2> + awareness skill rank <CUSTOM3>',
  0xa48d: 'standing still modifier <CUSTOM0>', 0xa48e: 'distance modifier <CUSTOM0>',
  0xa48f: 'rear arc modifier <CUSTOM0>', 0xa491: 'combat modifier <CUSTOM0>',
  0x96c6: '<CUSTOM0> Force Resisted!', 0xa423: '<CUSTOM0> (roll <CUSTOM1> + level <CUSTOM2> vs. <CUSTOM3> Force Resistance <CUSTOM4>',
  0xa494: '<CUSTOM0> successfully detects <CUSTOM1>: awareness <CUSTOM2> vs. DC <CUSTOM3>',
  0xa4a2: 'Attack Breakdown: <CUSTOM0> <CUSTOM1> =',
  0xa4a4: 'Threat Breakdown: Roll <CUSTOM0> vs. required <CUSTOM1> - 20, threat <CUSTOM2> with Attack <CUSTOM3> vs. Defense <CUSTOM4>.',
  0xa4a5: 'Defense Breakdown: <CUSTOM0> = base 10', 0xa4a6: 'Damage Breakdown: <CUSTOM0> = <CUSTOM1>',
  0xa4aa: ' + strength mod <CUSTOM0>', 0xa4ab: 'bonus damage <CUSTOM0>', 0xa4ac: 'sneak attack damage <CUSTOM0>',
  0xa54a: 'Mainhand', 0xa54b: 'Offhand', 0xa54c: ' roll <CUSTOM0>', 0xa562: ' + armor <CUSTOM0>', 0xa563: ' + dex mod <CUSTOM0>',
  0xa592: 'Critical x<CUSTOM0> for ', 0xa593: ' + base <CUSTOM0>', 0xa594: ' + mod <CUSTOM0>',
  0xa596: 'Automatic Hit!', 0xa597: 'Automatic Miss!', 0xa598: ' + base <CUSTOM0>',
};

const combatList: { msg: string; color: number; type: number }[] = [];
const state: any = {
  GameKey: 'KOTOR',
  TLKManager: { GetStringById: (id: number) => ({ Value: TLK[id] ?? `#${id}` }) },
  PartyManager: {
    party: [],
    getCurrentPlayer: () => state.PartyManager.party[0],
    AddCombatMessage: (msg: string, color: number, type: number) => combatList.push({ msg, color, type }),
  },
};
jest.mock('@engine/runtime/GameState', () => ({ GameState: state }));
jest.mock('@engine/render/TextSprite3D', () => ({ TextSprite3D: { CreateOnObject: jest.fn() } }));

import { Vector3 } from '@math';
import { AttackResult } from '@core/enums/combat/AttackResult';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import {
  AttackPart, DefensePart, createAttackLog, duringAttack, logAttack, logDamage, logForceResisted, logKill, logMineSpotted, logPowerUsed,
  logSavingThrow, logStealthSpotted,
  sendFeedbackTo, sendFeedbackToBoth,
} from '@engine/combat/combatLog';
import { formatAttackSummaryFeedback } from '@engine/combat/attackSummaryFeedback';
import { applyDamageReduction, reportAbsorptionTo, wouldHurt } from '@engine/combat/damageMitigation';
import { FeedbackMessageManager } from '@engine/managers/FeedbackMessageManager';
import { TextSprite3D } from '@engine/render/TextSprite3D';

const area = {};
const creature = (name: string, x = 0): any => ({ getName: () => name, area, position: new Vector3(x, 0, 0), effects: [] });
const lines = () => FeedbackMessageManager.Entries.map((entry) => entry.message);

let revan: any;
let bastila: any;
let sith: any;

beforeEach(() => {
  state.GameKey = GameEngineType.KOTOR;
  state.FeedbackMessageManager = FeedbackMessageManager;
  FeedbackMessageManager.ClearEntries();
  combatList.length = 0;
  [revan, bastila, sith] = [creature('Revan'), creature('Bastila', 10), creature('Sith', 5)];
  state.PartyManager.party = [revan, bastila];
});

describe('a resisted power', () => {
  it('names the one who resisted, then the roll, to the player as caster or target only', () => {
    const check = { roll: 7, level: 5, resistance: 15 };
    logForceResisted(sith, revan, check);
    expect(lines()).toEqual(['Sith Force Resisted!', 'Revan (roll 7 + level 5 vs. Sith Force Resistance 15']);
    logForceResisted(revan, sith, check);
    expect(lines()).toHaveLength(4);
    logForceResisted(sith, bastila, check);
    expect(lines()).toHaveLength(4);
  });
});

describe('spotting things', () => {
  const check = {
    roll: 15, awareness: 4, standingStill: 5, distance: -1, behind: 0, combat: -10,
    hideRoll: 3, stealth: 6, targetStandingStill: 5,
  };

  it('tells of a mine any companion in the area finds, however far off', () => {
    const mine = creature('Frag Mine');
    logMineSpotted(creature('Stranger'), mine, { roll: 12, skill: 9, dc: 20 });
    expect(lines()).toEqual([]);
    bastila.position.x = 500;
    logMineSpotted(bastila, mine, { roll: 12, skill: 9, dc: 20 });
    expect(lines()).toEqual([
      'Bastila successfully detects Frag Mine: awareness 21 vs. DC 20',
      'Bastila Awareness Breakdown: 21 = roll 12 + awareness skill rank 9',
    ]);
  });

  it('shows both sides of seeing someone in stealth', () => {
    logStealthSpotted(sith, revan, { ...check, awareness: 14 });
    expect(lines()).toEqual([
      'Sith successfully detects Revan: awareness 23 vs. stealth 14',
      'Sith Awareness Breakdown: 23 = roll 15 + awareness skill rank 14 + standing still modifier 5'
        + ' + distance modifier -1 + combat modifier -10',
      'Revan Stealth Breakdown: 14 = roll 3 + stealth skill rank 6 + standing still modifier 5',
    ]);
  });

  it('says nothing when only a companion is seen, or in TSL', () => {
    logStealthSpotted(sith, bastila, check);
    state.GameKey = GameEngineType.TSL;
    logStealthSpotted(sith, revan, check);
    expect(lines()).toEqual([]);
  });
});

const swing = (log = createAttackLog(), attacker = revan, defender = sith, damage = 14) => logAttack({
  attacker, defender, defenderIsCreature: true, log, result: AttackResult.HIT_SUCCESSFUL,
  attackTotal: 21, defense: 15, damage, summary: () => 'summary',
});

describe('attack breakdowns', () => {
  const rolled = () => {
    const log = createAttackLog();
    log.roll = 14;
    log.modifier = 7;
    log.attackParts = [[AttackPart.BASE, 5], [AttackPart.TWO_WEAPONS, 0], [AttackPart.STRENGTH, 2]];
    log.defenseParts = [[DefensePart.ARMOR, 5], [DefensePart.DEXTERITY, 0]];
    log.damage = {
      critMultiplier: 0, dice: 0, channels: [0, 0, 7, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0],
      strength: 2, specialization: 0, bonus: 2, misc: 0, sneak: 0,
    };
    return log;
  };

  it('follow the summary, in order, without the parts that are nothing', () => {
    swing(rolled());
    expect(lines()).toEqual([
      'summary',
      'Attack Breakdown: Mainhand 21 = roll 14 + base 5 + strength mod 2',
      'Defense Breakdown: 15 = base 10 + armor 5',
      'Damage Breakdown: 14 = physical 7 + fire 3  + strength mod 2 + bonus damage 2',
    ]);
    expect(FeedbackMessageManager.Entries.map((entry) => entry.color)).toEqual([1, 0, 0, 0]);
    expect(FeedbackMessageManager.Entries.every((entry) => entry.type === 128)).toBe(true);
  });

  it('put physical and energy damage first', () => {
    const log = rolled();
    log.damage.channels[12] = 9;
    swing(log);
    expect(lines()[3]).toContain('= energy 9 + physical 7 + fire 3');
  });

  it('show a threat and a critical', () => {
    const log = rolled();
    log.roll = 20;
    log.natural20 = true;
    log.threat = { required: 19, total: 18, confirmed: true };
    log.damage.critMultiplier = 2;
    swing(log);
    expect(lines()[1]).toContain('roll 20 Automatic Hit! + base 5');
    expect(lines()[2]).toBe(
      'Threat Breakdown: Roll 20 vs. required 19 - 20, threat success with Attack 18 vs. Defense 15.'
    );
    expect(lines()[4]).toContain('Damage Breakdown: Critical x2 for 14 =');
  });

  it('are left out when a foe attacks', () => {
    swing(rolled(), sith, revan);
    expect(lines()).toEqual(['summary']);
  });

  it('reach the player from 30 m, not from further or another area', () => {
    bastila.position.x = 30;
    swing(rolled(), bastila);
    expect(lines()).toHaveLength(4);
    FeedbackMessageManager.ClearEntries();
    bastila.position.x = 30.5;
    swing(rolled(), bastila);
    bastila.position.x = 1;
    bastila.area = {};
    swing(rolled(), bastila);
    expect(lines()).toEqual([]);
  });

  it('go to the combat list in TSL', () => {
    state.GameKey = GameEngineType.TSL;
    swing(rolled());
    expect(lines()).toEqual([]);
    expect(combatList).toHaveLength(4);
    expect(combatList[0]).toEqual({ msg: 'summary', color: 1, type: 128 });
  });

  it('come before what the attack caused, which waits for it to land', () => {
    const log = createAttackLog();
    duringAttack(log, () => sendFeedbackTo(revan, 0x7e, [sith]));
    expect(lines()).toEqual([]);
    swing(log);
    expect(lines()[lines().length - 1]).toBe('Sith is immune to critical hits');
    expect(log.waiting).toEqual([]);
  });
});

describe('attack summary', () => {
  const input = {
    attacker: { getName: () => 'Revan' } as any, defender: { getName: () => 'Sith' } as any,
    toHitTotal: 21, targetDefense: 15, damage: 9,
  };

  it('is highlighted for a miss as for a hit', () => {
    expect(formatAttackSummaryFeedback({ ...input, attackResult: AttackResult.MISS }).color).toBe(1);
    expect(formatAttackSummaryFeedback({ ...input, attackResult: AttackResult.HIT_SUCCESSFUL }).color).toBe(1);
  });

  it('ends with the state the hit puts the victim in', () => {
    const hit = { ...input, attackResult: AttackResult.HIT_SUCCESSFUL, stateType: 4 };
    expect(formatAttackSummaryFeedback(hit).message)
      .toBe('Revan succeeds with attack on Sith. Hit with 21 vs. Defense 15 for damage 9. Sith is stunned');
    expect(formatAttackSummaryFeedback({ ...hit, stateImmune: true }).message).toMatch(/Sith is not stunned$/);
  });
});

describe('single lines', () => {
  it('damage names every kind that took part, even at zero', () => {
    const channels = new Array(15).fill(-1);
    channels[2] = 0;
    channels[8] = 4;
    logDamage(sith, revan, channels, 4, true);
    logDamage(revan, undefined, channels, 4, true);
    expect(lines()).toEqual(['Revan damages Sith for 4 damage (physical 0 fire 4)', 'Revan damaged: 4 (physical 0 fire 4)']);
  });

  it('strangers hurting each other go unmentioned', () => {
    logDamage(sith, creature('Rakghoul'), [1], 1, true);
    expect(lines()).toEqual([]);
  });

  it('a kill rounds its experience down', () => {
    logKill(sith, bastila, 43.9);
    logKill(sith, creature('Rakghoul'), 10);
    expect(lines()).toEqual(['Bastila killed Sith: 43 XP']);
  });

  it('a saving throw shows when the player makes it or is what it is made against', () => {
    const save = { kind: 1, roll: 12, base: 3, modifier: 0, dc: 16 };
    logSavingThrow(sith, revan, save);
    logSavingThrow(revan, undefined, { ...save, modifier: 1 });
    logSavingThrow(bastila, sith, save);
    expect(lines()).toEqual([
      'Sith Fortitude Save. failure! 15 (roll 12 + base 3) vs. DC 16',
      'Revan Fortitude Save. success! 16 (roll 12 + base 3 + mod 1) vs. DC 16',
    ]);
  });

  it('a power shows its cost and what alignment changed', () => {
    logPowerUsed(sith, { name: 0x20 }, { baseCost: 20, cost: 15 });
    logPowerUsed(sith, {}, { itemName: 'Frag Grenade' });
    expect(lines()).toEqual([
      'Sith uses Stun. Force Points spent: 15 (20 - 5 alignment adjustment)', 'Sith uses Frag Grenade.',
    ]);
    expect(FeedbackMessageManager.Entries[0].color).toBe(1);
  });

  it('absorbed damage is told to the player on either side, and only once', () => {
    const shield = { type: GameEffectType.EffectDamageReduction, ints: [5, 3, 20], getInt(i: number){ return this.ints[i]; }, setInt(i: number, v: number){ this.ints[i] = v; } };
    sith.effects = [shield];
    expect(applyDamageReduction(sith, 9, 0, reportAbsorptionTo(sith, revan))).toBe(4);
    applyDamageReduction(sith, 9, 0, reportAbsorptionTo(sith, bastila));
    expect(lines()).toEqual(['Sith : Damage Reduction absorbs 5 damage : 15 points remaining']);
    sendFeedbackToBoth(revan, revan, 0x75);
    expect(lines()).toHaveLength(2);
  });

  it('asking whether a hit would hurt uses nothing up', () => {
    const shield = { type: GameEffectType.EffectDamageReduction, getInt: (i: number) => [5, 3, 20][i], setInt: jest.fn() };
    sith.effects = [shield];
    expect(wouldHurt(sith, 5, 1, 0)).toBe(false);
    expect(wouldHurt(sith, 6, 1, 0)).toBe(true);
    expect(wouldHurt(sith, 1, 1, 3)).toBe(true);
    expect(shield.setInt).not.toHaveBeenCalled();
  });
});

describe('message list', () => {
  it('keeps the newest 64 lines and ignores empty ones', () => {
    for(let i = 0; i < 70; i++) FeedbackMessageManager.AddMessage(`line ${i}`);
    FeedbackMessageManager.AddMessage('');
    expect(lines()).toHaveLength(64);
    expect(lines()[0]).toBe('line 6');
  });

  it('is filled with status summaries switched off', () => {
    FeedbackMessageManager.FeedbackOptions.StatusSummary = false;
    FeedbackMessageManager.AddMessage('kept');
    FeedbackMessageManager.FeedbackOptions.StatusSummary = true;
    expect(lines()).toEqual(['kept']);
  });

  it('reads numbered messages from the talk table, string 0 when they have none', () => {
    FeedbackMessageManager.SendFeedbackMessage(0x75);
    FeedbackMessageManager.SendFeedbackMessage(0x37);
    // Not a message of either game, and one that only TSL has.
    FeedbackMessageManager.SendFeedbackMessage(0x200);
    FeedbackMessageManager.SendFeedbackMessage(0xe5);
    expect(lines()).toEqual(['You cannot damage your target', 'Bad StrRef']);
  });

  it('TSL sorts numbered messages into its two lists', () => {
    state.GameKey = GameEngineType.TSL;
    FeedbackMessageManager.SendFeedbackMessage(0x75);
    FeedbackMessageManager.SendFeedbackMessage(0x7e, ['Sith']);
    expect(lines()).toEqual(['You cannot damage your target']);
    expect(combatList.map((entry) => entry.msg)).toEqual(['Sith is immune to critical hits']);
  });

  it('shows a skill check by the player only', () => {
    const check = { skillBroadcastId: 0x14a, roll: 14, rank: 6, dc: 15, autoFlag: 0, result: 1 };
    FeedbackMessageManager.BroadcastSkillData({ ...check, creature: revan });
    FeedbackMessageManager.BroadcastSkillData({ ...check, creature: bastila });
    expect(lines()).toEqual(['Revan success Treat Injury: 20 (roll 14 + Treat Injury 6) vs. DC 15']);
  });

  it('shows the outcome of a check on a lock or a mine in place of its name', () => {
    const lock: any = {};
    const check = { creature: revan, target: lock, roll: 20, rank: 1, dc: 30, autoFlag: 1 };
    const floated = (skillBroadcastId: number, result: number) => {
      FeedbackMessageManager.targetTexts.clear();
      FeedbackMessageManager.BroadcastSkillData({ ...check, skillBroadcastId, rankName: 0x144, result });
      return [...FeedbackMessageManager.targetTexts.values()].map((entry) => entry.text);
    };
    expect(floated(0x149, 0)).toEqual(['Security *failure*']);
    expect(floated(0x149, 1)).toEqual([]);
    expect(floated(0x149, 3)).toEqual(['*Skill Too Low*']);
    expect(floated(0x5f9, 1)).toEqual(['*success*']);
    expect(floated(0x5fa, 3)).toEqual([]);
    expect(lines()).toHaveLength(5);
    expect(lines()[3]).toBe('Revan success Disable Mine: 21 (roll 20 + Demolitions 1) vs. DC 30');
    // Nothing was rolled, so there is nothing to log.
    expect(floated(0x149, 5)).toEqual(['*Impossible*']);
    expect(lines()).toHaveLength(5);
    state.GameKey = GameEngineType.TSL;
    expect(floated(0x5fa, 3)).toEqual(['*Skill Too Low*']);
  });

  it('a journal update names the quest', () => {
    FeedbackMessageManager.SendFeedbackMessage(0xb8, ['The Hidden Bek Base']);
    expect(lines()).toEqual(['Journal Updated: The Hidden Bek Base']);
  });

  it('a feedback text takes the place of the name for five seconds, whatever the floating number setting', () => {
    state.TwoDAManager = { datatables: new Map([['feedbacktext', { rows: [{ strref: '32' }, { strref: '0' }] }]]) };
    FeedbackMessageManager.FeedbackOptions.FloatingNumbers = false;
    FeedbackMessageManager.DisplayFeedBackText(sith, 0);
    expect(FeedbackMessageManager.getTargetText(sith)).toBe('Stun');
    FeedbackMessageManager.DisplayFeedBackText(sith, 1);
    FeedbackMessageManager.FeedbackOptions.FloatingNumbers = true;
    FeedbackMessageManager.updateTargetTexts(4.9);
    expect(FeedbackMessageManager.getTargetText(sith)).toBe('BAD STRREF');
    FeedbackMessageManager.updateTargetTexts(0.2);
    expect(FeedbackMessageManager.getTargetText(sith)).toBeUndefined();
    expect(TextSprite3D.CreateOnObject).not.toHaveBeenCalled();
    expect(lines()).toEqual([]);
  });
});
