import { NWScriptDataType } from '@core/enums/nwscript/NWScriptDataType';
import type { INWScriptDefAction } from '@core/interface/nwscript/INWScriptDefAction';

export type NWScriptHeaderGame = 'k1' | 'k2';

/** How a game's nwscript.nss declares an action, where that differs from the engine definition. */
export type NWScriptHeaderDeclaration = Partial<Pick<INWScriptDefAction, 'type' | 'args' | 'defaults'>>;

/**
 * Actions each game's nwscript.nss declares differently from what the engine does with them. The
 * engine definitions describe run time (what the action pops and pushes); compiled scripts follow
 * the declaration, so the header written for compiling uses these instead.
 */
export const NWSCRIPT_HEADER_DECLARATIONS: Record<NWScriptHeaderGame, Record<number, NWScriptHeaderDeclaration>> = {
  k1: {
    /** GetLockKeyTag: declared int; the engine returns the key tag string. */
    538: { type: NWScriptDataType.INTEGER },
    /** SWMG_AdjustFollowerHitPoints: declared int; the engine returns nothing. */
    590: { type: NWScriptDataType.INTEGER },
  },
  k2: {
    538: { type: NWScriptDataType.INTEGER },
    590: { type: NWScriptDataType.INTEGER },
    /** BarkString: declared with nBarkX and nBarkY; the engine definition lists only nBarkX. */
    671: {
      args: [NWScriptDataType.OBJECT, NWScriptDataType.INTEGER, NWScriptDataType.INTEGER, NWScriptDataType.INTEGER],
      defaults: [null, null, -1, -1],
    },
    /** GetItemComponent, GetItemComponentPieceValue, GetChemicals, GetChemicalPieceValue: declared with no arguments; the engine pops an object. */
    771: { args: [], defaults: [] },
    772: { args: [], defaults: [] },
    774: { args: [], defaults: [] },
    775: { args: [], defaults: [] },
    /** GetBonusForcePoints: declared void; the engine returns the creature's bonus Force points. */
    803: { type: NWScriptDataType.VOID },
  },
};

/**
 * Constants the header declares before the actions. Only the ones scripts compiled without the
 * game's nwscript.nss need; each is written as the game's header writes it.
 */
export const NWSCRIPT_HEADER_CONSTANTS: readonly string[] = [
  'int TRUE = 1;',
  'int FALSE = 0;',
  'int PLAYER_CHAR_NOT_PC = FALSE;',
  'int PLAYER_CHAR_IS_PC = TRUE;',
];
