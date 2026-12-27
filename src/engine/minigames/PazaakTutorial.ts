/**
 * Pazaak tutorial help sequences for PlayPazaak(bShowTutorial=1).
 *
 * Both games use the same TLK string ids.
 *
 * Pure state machine — no GameState / renderer imports (Jest-safe).
 */

/** Help shown when the side deck setup screen opens. */
export const PAZAAK_TUT_SETUP = [0x96e3, 0x96e4, 0x96e5] as const;
/** Help shown once when the first game starts. */
export const PAZAAK_TUT_GAME_START = [0x96e7, 0x96e8] as const;
/** Help shown after the player's first draw. */
export const PAZAAK_TUT_DRAWN_CARD = 0x96e9;
/** After closing 0x96e9 — hand / flip help. */
export const PAZAAK_TUT_HAND_HELP = [0x96ea, 0x96eb, 0x96ec, 0x96f3, 0x96f4] as const;
/** After the hand help — stand / end turn help. */
export const PAZAAK_TUT_STAND_HELP = [0x96ed, 0x96ee, 0x96ef] as const;
/** Help shown at the start of the first enemy turn. */
export const PAZAAK_TUT_ENEMY_TURN = 0x96f5;
/** Perfect 20. */
export const PAZAAK_TUT_TWENTY = 0x96f6;
/** Bust. */
export const PAZAAK_TUT_BUST = 0x96f7;
/** Between sets. */
export const PAZAAK_TUT_NEXT_SET = 0x96f8;
/** Match over. */
export const PAZAAK_TUT_MATCH_OVER = 0x96f9;
/** Stand with low total warning. */
export const PAZAAK_TUT_STAND_LOW = 0x96f0;
/** Continue with high total warning. */
export const PAZAAK_TUT_CONTINUE_HIGH = 0x96f1;
/** Play side with low total warning. */
export const PAZAAK_TUT_PLAY_SIDE_LOW = 0x96f2;

/** Button texts. */
export const TLK_PAZAAK_CONTINUE = 0x96df;
export const TLK_PAZAAK_END_TUTORIAL = 0x96e1;
export const TLK_PAZAAK_CANCEL = 0x96e2;
export const TLK_PAZAAK_PLAY_HAND_CARD = 0x7e4a;
export const TLK_PAZAAK_END_TURN = 0x7e4c;
export const TLK_PAZAAK_STAND = 0x7e4d;

export enum PazaakTutorialAction {
  NONE = 0,
  /** The player ends the turn without standing. */
  END_TURN = 1,
  /** The player stands. */
  STAND = 2,
  /** Play the pending hand card. */
  PLAY_SIDE = 3,
  /** End the match; the side that is ahead wins it. */
  END_GAME = 4,
}

/** Where a help box goes: beside a control of the Pazaak table. */
export interface PazaakHelpPlace {
  side: 'above' | 'right';
  control: string;
}

/** The help that points at something on the table, by first page. */
const HELP_PLACES: Readonly<Record<number, PazaakHelpPlace>> = {
  [PAZAAK_TUT_DRAWN_CARD]: { side: 'right', control: 'BTN_PLR0' },
  [PAZAAK_TUT_HAND_HELP[0]]: { side: 'above', control: 'BTN_PLRSIDE0' },
  [PAZAAK_TUT_STAND_HELP[0]]: { side: 'above', control: 'BTN_XTEXT' },
};

/** One help box: its pages in order, and its buttons when it asks a question. */
export interface PazaakHelp {
  pages: readonly number[];
  /** Text of the accept button; Continue when unset. */
  okText?: number;
  /** Text of the cancel button; the box has none when unset. */
  cancelText?: number;
  /** The middle of the screen when unset. */
  place?: PazaakHelpPlace;
}

export interface PazaakTutorialCloseResult {
  action: PazaakTutorialAction;
  /** Help to show next, if any. */
  next?: PazaakHelp;
}

/**
 * Decides which help the tutorial shows and what closing it does. Callers pass
 * `enabled` from PazaakManager.ShowTutorial.
 */
export class PazaakTutorialDriver {
  enabled = false;
  /** Game start intro already shown. */
  gameStartShown = false;
  /** First draw help already shown. */
  drawnCardHelpShown = false;
  /** Enemy turn help already shown. */
  enemyTurnHelpShown = false;
  /** Twenty help already shown this set. */
  twentyHelpShown = false;
  /** Hand index waiting for the play-side warning to be accepted. */
  pendingHandIndex = -1;

  reset(){
    this.gameStartShown = false;
    this.drawnCardHelpShown = false;
    this.enemyTurnHelpShown = false;
    this.twentyHelpShown = false;
    this.pendingHandIndex = -1;
  }

  setEnabled(enabled: boolean){
    this.enabled = !!enabled;
  }

  /** A new set starts: the help for a total of 20 may show again. */
  beginSet(){
    this.twentyHelpShown = false;
  }

  /** Setup screen opened. */
  beginSetup(): PazaakHelp | undefined {
    return this.help(PAZAAK_TUT_SETUP);
  }

  /** Match started, once. */
  beginGameIfNeeded(): PazaakHelp | undefined {
    if(!this.enabled || this.gameStartShown){ return undefined; }
    this.gameStartShown = true;
    return this.help(PAZAAK_TUT_GAME_START);
  }

  /** First player draw, once. */
  beginDrawnCardHelpIfNeeded(): PazaakHelp | undefined {
    if(!this.enabled || this.drawnCardHelpShown){ return undefined; }
    this.drawnCardHelpShown = true;
    return this.help([PAZAAK_TUT_DRAWN_CARD]);
  }

  /** First enemy turn, once. */
  beginEnemyTurnHelpIfNeeded(): PazaakHelp | undefined {
    if(!this.enabled || this.enemyTurnHelpShown){ return undefined; }
    this.enemyTurnHelpShown = true;
    return this.help([PAZAAK_TUT_ENEMY_TURN]);
  }

  /** The player's turn ended on `total`: bust, or 20 (once a set). */
  beginPlayerTotalHelp(total: number): PazaakHelp | undefined {
    if(total > 20){
      return this.help([PAZAAK_TUT_BUST]);
    }
    return this.beginTwentyHelp(total);
  }

  /** Either side reached 20, once a set. */
  beginTwentyHelp(total: number): PazaakHelp | undefined {
    if(!this.enabled || total !== 20 || this.twentyHelpShown){ return undefined; }
    this.twentyHelpShown = true;
    return this.help([PAZAAK_TUT_TWENTY]);
  }

  /** Stand with total < 14. */
  beginStandLowWarn(): PazaakHelp | undefined {
    return this.help([PAZAAK_TUT_STAND_LOW], TLK_PAZAAK_STAND, TLK_PAZAAK_CANCEL);
  }

  /** End the turn with total > 15. */
  beginContinueHighWarn(): PazaakHelp | undefined {
    return this.help([PAZAAK_TUT_CONTINUE_HIGH], TLK_PAZAAK_END_TURN, TLK_PAZAAK_CANCEL);
  }

  /** Play a hand card with total < 13. */
  beginPlaySideLowWarn(handIndex: number): PazaakHelp | undefined {
    if(!this.enabled){ return undefined; }
    this.pendingHandIndex = handIndex;
    return this.help([PAZAAK_TUT_PLAY_SIDE_LOW], TLK_PAZAAK_PLAY_HAND_CARD, TLK_PAZAAK_CANCEL);
  }

  /** Between sets, with a way out of the match. */
  beginNextSetHelp(): PazaakHelp | undefined {
    return this.help([PAZAAK_TUT_NEXT_SET], TLK_PAZAAK_CONTINUE, TLK_PAZAAK_END_TUTORIAL);
  }

  beginMatchOverHelp(): PazaakHelp | undefined {
    return this.help([PAZAAK_TUT_MATCH_OVER]);
  }

  /**
   * A help box was closed from its last page.
   * @param accepted - false when the player pressed its cancel button
   */
  onHelpClosed(help: PazaakHelp, accepted: boolean): PazaakTutorialCloseResult {
    const last = help.pages[help.pages.length - 1];
    if(!accepted){
      return { action: last === PAZAAK_TUT_NEXT_SET ? PazaakTutorialAction.END_GAME : PazaakTutorialAction.NONE };
    }
    switch(last){
      case PAZAAK_TUT_DRAWN_CARD:
        return { action: PazaakTutorialAction.NONE, next: this.help(PAZAAK_TUT_HAND_HELP) };
      case PAZAAK_TUT_HAND_HELP[PAZAAK_TUT_HAND_HELP.length - 1]:
        return { action: PazaakTutorialAction.NONE, next: this.help(PAZAAK_TUT_STAND_HELP) };
      case PAZAAK_TUT_STAND_LOW:
        return { action: PazaakTutorialAction.STAND };
      case PAZAAK_TUT_CONTINUE_HIGH:
        return { action: PazaakTutorialAction.END_TURN };
      case PAZAAK_TUT_PLAY_SIDE_LOW:
        return { action: PazaakTutorialAction.PLAY_SIDE };
      case PAZAAK_TUT_MATCH_OVER:
        return { action: PazaakTutorialAction.END_GAME };
      default:
        return { action: PazaakTutorialAction.NONE };
    }
  }

  private help(pages: readonly number[], okText?: number, cancelText?: number): PazaakHelp | undefined {
    return this.enabled ? { pages, okText, cancelText, place: HELP_PLACES[pages[0]] } : undefined;
  }
}

/** Shared singleton used by menus / manager. */
export const PazaakTutorial = new PazaakTutorialDriver();
