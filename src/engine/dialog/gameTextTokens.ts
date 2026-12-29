import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { namedInTalk } from "@engine/multiplayer/hero/storyParty";
import { GameState } from "@engine/runtime/GameState";

/**
 * The words in angle brackets in game text ("<FullName>", "<he/she>",
 * "<abutton>"), looked up in stringtokens.2da.
 *
 * @file gameTextTokens.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** What a line shows for a word in brackets that means nothing. */
export const UNRECOGNIZED_TOKEN = '<UNRECOGNIZED TOKEN>';

/** ACTIONCODE column of stringtokens.2da. */
enum TokenKind {
  Gender = 1,
  FullName = 2,
  FirstName = 3,
  LastName = 4,
  StartAction = 19,
  StartCheck = 20,
  StartHighlight = 21,
  EndHighlight = 22,
  PlayerName = 23,
  Symbol = 24,
  BountyValue = 27,
}

/** The names, for when the table is not loaded. */
const NAME_KINDS: Record<string, TokenKind> = {
  FullName: TokenKind.FullName, FirstName: TokenKind.FirstName, LastName: TokenKind.LastName, PlayerName: TokenKind.PlayerName,
};

/** Credits a point of the bounty global is worth. */
const BOUNTY_CREDITS = 500;

type TokenRow = Record<string, unknown>;
const tokenRows = new WeakMap<object, Map<string, TokenRow>>();

function findRow(token: string): TokenRow | undefined {
  const table = GameState.TwoDAManager?.datatables?.get('stringtokens');
  if(!table?.rows) return undefined;
  let rows = tokenRows.get(table);
  if(!rows){
    rows = new Map();
    for(const row of Object.values(table.rows) as TokenRow[]) rows.set(String(row.token), row);
    tokenRows.set(table, rows);
  }
  return rows.get(token);
}

/** In multiplayer each player reads about their own hero. */
const playerField = (label: string) => (
  namedInTalk()?.template?.RootNode?.getFieldByLabel(label) ?? GameState.PartyManager?.ActualPlayerTemplate?.getFieldByLabel(label)
)?.getValue();

/** The player's whole name, also while a companion is played. */
const playerName = () => namedInTalk()?.getName() ?? [playerField('FirstName'), playerField('LastName')].filter(Boolean).join(' ');

/**
 * TSL keeps the name as one text: the first name is what comes before the
 * first space, the last name what follows it. A name without a space is both.
 */
function tslNamePart(last: boolean): string {
  const name = playerName();
  const space = name.indexOf(' ');
  if(space < 0) return name;
  return last ? name.slice(space + 1) || name : name.slice(0, space);
}

function tokenValue(token: string): string | undefined {
  const custom = /^CUSTOM(\d+)$/.exec(token);
  if(custom) return GameState.module?.getCustomToken(parseInt(custom[1])) ?? UNRECOGNIZED_TOKEN;

  const row = findRow(token);
  const kind = row ? Number(row.actioncode) : NAME_KINDS[token];
  switch(kind){
    case TokenKind.Gender: {
      const strRef = Number(playerField('Gender') === 1 ? row.strref2 : row.strref1);
      return (strRef > 0 && GameState.TLKManager?.GetStringById(strRef)?.Value) || '';
    }
    case TokenKind.FullName:
    case TokenKind.PlayerName:
      return playerName();
    case TokenKind.FirstName:
      if(GameState.GameKey === GameEngineType.TSL) return tslNamePart(false);
      return String(playerField('FirstName') ?? '');
    case TokenKind.LastName:
      if(GameState.GameKey === GameEngineType.TSL) return tslNamePart(true);
      return String(playerField('LastName') ?? '');
    case TokenKind.StartAction:
    case TokenKind.StartCheck:
    case TokenKind.StartHighlight:
    case TokenKind.EndHighlight:
      return '';
    case TokenKind.Symbol: return String.fromCharCode(Number(row.default));
    case TokenKind.BountyValue:
      if(GameState.GameKey !== GameEngineType.TSL) return undefined;
      return String((GameState.GlobalVariableManager?.GetGlobalNumber('300NAR_Bounty') || 0) * BOUNTY_CREDITS);
  }
  // Known, but filled in elsewhere (key names) or not at all.
  return row ? `<${token}>` : undefined;
}

/**
 * TSL's writers left notes in braces ("Door{Korriban Door 1}"), which are never
 * shown; "{{" is a plain brace. KotOR shows braces as they are.
 */
export function stripTextNotes(text: string): string {
  if(GameState.GameKey !== GameEngineType.TSL) return text;
  return text.replace(/\{\{|\{[^}]*(?:\}|$)/g, (match) => (match === '{{' ? '{' : ''));
}

/**
 * Fill in the bracketed words of a text. A word that is in no table is left as
 * it is, or shown as unrecognized with `markUnknown`. "<<" is a plain "<".
 */
export function expandGameTokens(text: string, markUnknown: boolean = false): string {
  return text.replace(/<<|<([^<>]*)>/g, (match, token) => (
    match === '<<' ? '<' : match === UNRECOGNIZED_TOKEN ? match : tokenValue(token) ?? (markUnknown ? UNRECOGNIZED_TOKEN : match)
  ));
}
