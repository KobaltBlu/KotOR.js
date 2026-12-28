/**
 * The combat status line: which message it shows, how long one is held, and
 * the wording and colour each game gives it.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import {
  CombatMessage, combatMessageLine, getCombatMessageColor, getCombatMessageOpacity, getCombatMessageStrRef,
  getMemberCombatMessage, noteCombatApproach, noteCombatPathBlocked, releaseCombatMessage, resetCombatMessages,
  setMemberCombatMessage, startCombatMessage, updateCombatMessage,
} from '@engine/combat/combatMessages';

const gs = GameState as any;
const member = () => ({
  clientCombatMode: true,
  position: { x: 0, y: 0, z: 0 },
  playerControl: { axisForward: 0, axisRight: 0 },
  debilitated: false,
  isDebilitated(){ return this.debilitated; },
  isDead: () => false,
  canLevelUp: () => false,
});

describe('combat status line', () => {
  let leader: ReturnType<typeof member>;
  let companion: ReturnType<typeof member>;

  beforeEach(() => {
    leader = member();
    companion = member();
    gs.GameKey = GameEngineType.KOTOR;
    gs.AutoPauseManager = { AutoPaused: false };
    gs.PartyManager = { party: [leader], getCurrentPlayer: () => gs.PartyManager.party[0] };
    resetCombatMessages();
  });

  it('says engaged until something else happens', () => {
    updateCombatMessage(0.1);
    expect(combatMessageLine.message).toBe(CombatMessage.Engaged);
  });

  it('says moving while movement is held and engaged once it stops', () => {
    leader.playerControl.axisForward = 1;
    updateCombatMessage(0.1);
    expect(combatMessageLine.message).toBe(CombatMessage.Moving);
    leader.playerControl.axisForward = 0.2;
    updateCombatMessage(0.1);
    expect(combatMessageLine.message).toBe(CombatMessage.Engaged);
  });

  it('says nothing about movement outside combat mode', () => {
    leader.clientCombatMode = false;
    leader.playerControl.axisRight = -1;
    updateCombatMessage(0.1);
    expect(combatMessageLine.message).toBe(CombatMessage.Engaged);
  });

  it('announces an approach longer than half a metre', () => {
    noteCombatApproach(leader, { x: 0.5, y: 0, z: 0 });
    expect(combatMessageLine.message).toBe(CombatMessage.Engaged);
    noteCombatApproach(leader, { x: 5, y: 0, z: 0 });
    updateCombatMessage(0.1);
    expect(combatMessageLine.message).toBe(CombatMessage.Closing);
    setMemberCombatMessage(leader, CombatMessage.Engaged);
    expect(combatMessageLine.message).toBe(CombatMessage.Engaged);
  });

  it("keeps a companion's message until that companion is controlled", () => {
    gs.PartyManager.party = [leader, companion];
    noteCombatApproach(companion, { x: 5, y: 0, z: 0 });
    updateCombatMessage(0.1);
    expect(combatMessageLine.message).toBe(CombatMessage.Engaged);
    gs.PartyManager.party = [companion, leader];
    updateCombatMessage(0.1);
    expect(combatMessageLine.message).toBe(CombatMessage.Closing);
  });

  it('ignores creatures outside the party', () => {
    const enemy = member();
    setMemberCombatMessage(enemy, CombatMessage.Closing);
    noteCombatPathBlocked(enemy);
    expect(getMemberCombatMessage(enemy)).toBe(CombatMessage.Engaged);
    expect(combatMessageLine.message).toBe(CombatMessage.Engaged);
  });

  it('holds "path blocked" for 2.5 seconds, fading over the second half', () => {
    noteCombatPathBlocked(leader);
    setMemberCombatMessage(leader, CombatMessage.Closing);
    expect(combatMessageLine.message).toBe(CombatMessage.Blocked);
    updateCombatMessage(1);
    expect(getCombatMessageOpacity()).toBe(1);
    updateCombatMessage(0.875);
    expect(combatMessageLine.message).toBe(CombatMessage.Blocked);
    expect(getCombatMessageOpacity()).toBeCloseTo(0.5);
    updateCombatMessage(1);
    expect(combatMessageLine.message).toBe(CombatMessage.Engaged);
    expect(getMemberCombatMessage(leader)).toBe(CombatMessage.Engaged);
    expect(getCombatMessageOpacity()).toBe(1);
  });

  it('a new target action or closing the display ends the hold', () => {
    noteCombatPathBlocked(leader);
    startCombatMessage();
    expect(combatMessageLine.message).toBe(CombatMessage.Engaged);
    noteCombatPathBlocked(leader);
    releaseCombatMessage();
    setMemberCombatMessage(leader, CombatMessage.Closing);
    expect(combatMessageLine.message).toBe(CombatMessage.Closing);
  });

  it('skips movement messages while auto-paused', () => {
    gs.AutoPauseManager.AutoPaused = true;
    noteCombatApproach(leader, { x: 5, y: 0, z: 0 });
    noteCombatPathBlocked(leader);
    expect(combatMessageLine.message).toBe(CombatMessage.Engaged);
    gs.AutoPauseManager.AutoPaused = false;
    updateCombatMessage(0.1);
    expect(combatMessageLine.message).toBe(CombatMessage.Closing);
  });

  it('reports the leader debilitated, but a healthy companion takes the line back', () => {
    leader.debilitated = true;
    updateCombatMessage(0.1);
    expect(combatMessageLine.message).toBe(CombatMessage.Debilitated);
    leader.debilitated = false;
    updateCombatMessage(0.1);
    expect(combatMessageLine.message).toBe(CombatMessage.Engaged);

    leader.debilitated = true;
    gs.PartyManager.party = [leader, companion];
    updateCombatMessage(0.1);
    expect(combatMessageLine.message).toBe(CombatMessage.Engaged);
  });

  it('uses the wording and colours of each game', () => {
    expect(getCombatMessageStrRef(CombatMessage.Engaged)).toBe(48208);
    expect(getCombatMessageStrRef(CombatMessage.Blocked)).toBe(47859);
    expect(getCombatMessageColor(CombatMessage.Engaged)).toEqual([0.74, 0.11, 0]);
    expect(getCombatMessageColor(CombatMessage.Closing)).toEqual([0, 0.66, 0.98]);
    gs.GameKey = GameEngineType.TSL;
    expect(getCombatMessageStrRef(CombatMessage.Engaged)).toBe(111303);
    expect(getCombatMessageStrRef(CombatMessage.Blocked)).toBe(47859);
    expect(getCombatMessageColor(CombatMessage.Engaged)).toEqual(getCombatMessageColor(CombatMessage.Closing));
  });
});
