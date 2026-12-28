/**
 * @jest-environment node
 */
import { describe, expect, it, beforeEach } from '@jest/globals';
import {
  PAZAAK_TUT_CONTINUE_HIGH,
  PAZAAK_TUT_DRAWN_CARD,
  PAZAAK_TUT_GAME_START,
  PAZAAK_TUT_HAND_HELP,
  PAZAAK_TUT_SETUP,
  PAZAAK_TUT_STAND_HELP,
  PAZAAK_TUT_STAND_LOW,
  PAZAAK_TUT_TWENTY,
  PazaakTutorialAction,
  PazaakTutorialDriver,
} from '@engine/minigames/PazaakTutorial';

describe('PazaakTutorialDriver (tutorial UI)', () => {
  let tut: PazaakTutorialDriver;

  beforeEach(() => {
    tut = new PazaakTutorialDriver();
    tut.setEnabled(true);
  });

  it('shows nothing when disabled', () => {
    tut.setEnabled(false);
    expect([
      tut.beginSetup(), tut.beginGameIfNeeded(), tut.beginDrawnCardHelpIfNeeded(), tut.beginEnemyTurnHelpIfNeeded(),
      tut.beginPlayerTotalHelp(25), tut.beginNextSetHelp(), tut.beginMatchOverHelp(),
    ]).toEqual(new Array(7).fill(undefined));
  });

  it('shows the setup and game start pages, the latter once', () => {
    const setup = tut.beginSetup()!;
    expect(setup.pages).toEqual(PAZAAK_TUT_SETUP);
    expect(tut.onHelpClosed(setup, true)).toEqual({ action: PazaakTutorialAction.NONE });
    expect(tut.beginGameIfNeeded()!.pages).toEqual(PAZAAK_TUT_GAME_START);
    expect(tut.beginGameIfNeeded()).toBeUndefined();
  });

  it('follows the first draw with the hand help, then the stand help', () => {
    const drawn = tut.beginDrawnCardHelpIfNeeded()!;
    expect(drawn.pages).toEqual([PAZAAK_TUT_DRAWN_CARD]);
    const hand = tut.onHelpClosed(drawn, true).next!;
    expect(hand.pages).toEqual(PAZAAK_TUT_HAND_HELP);
    const stand = tut.onHelpClosed(hand, true).next!;
    expect(stand.pages).toEqual(PAZAAK_TUT_STAND_HELP);
    expect(tut.onHelpClosed(stand, true).next).toBeUndefined();
  });

  it('asks before a risky move and drops it on cancel', () => {
    const stand = tut.beginStandLowWarn()!, end = tut.beginContinueHighWarn()!, play = tut.beginPlaySideLowWarn(2)!;
    expect([stand.pages, end.pages]).toEqual([[PAZAAK_TUT_STAND_LOW], [PAZAAK_TUT_CONTINUE_HIGH]]);
    expect([stand, end, play].map((help) => help.okText)).toEqual([32333, 32332, 32330]);
    expect([stand, end, play].map((help) => help.cancelText)).toEqual([38626, 38626, 38626]);
    expect([stand, end, play].map((help) => tut.onHelpClosed(help, true).action)).toEqual([
      PazaakTutorialAction.STAND, PazaakTutorialAction.END_TURN, PazaakTutorialAction.PLAY_SIDE,
    ]);
    expect([stand, end, play].map((help) => tut.onHelpClosed(help, false).action)).toEqual(new Array(3).fill(PazaakTutorialAction.NONE));
  });

  it('offers a way out between sets', () => {
    const help = tut.beginNextSetHelp()!;
    expect(help.cancelText).toBe(38625);
    expect(tut.onHelpClosed(help, true).action).toBe(PazaakTutorialAction.NONE);
    expect(tut.onHelpClosed(help, false).action).toBe(PazaakTutorialAction.END_GAME);
  });

  it('explains 20 once a set, whoever reaches it', () => {
    expect(tut.beginTwentyHelp(20)!.pages).toEqual([PAZAAK_TUT_TWENTY]);
    expect(tut.beginPlayerTotalHelp(20)).toBeUndefined();
    tut.beginSet();
    expect(tut.beginPlayerTotalHelp(20)!.pages).toEqual([PAZAAK_TUT_TWENTY]);
  });

  it('reset clears session bits', () => {
    tut.beginGameIfNeeded();
    tut.beginDrawnCardHelpIfNeeded();
    tut.reset();
    expect(tut.gameStartShown).toBe(false);
    expect(tut.drawnCardHelpShown).toBe(false);
  });
});
