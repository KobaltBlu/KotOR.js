import type { ScriptDrafts } from "@apps/forge/combat-sim/ScriptDrafts";
import { constantsOf, likeConstants, parameterNames, readTokens, valuesAt, type SourceToken } from "@apps/forge/combat-sim/sourceValues";

/** A value of a script that can be changed, with where it is written. */
export interface TunedValue {
  label: string;
  file: string;
  token: SourceToken;
  /** The constant it is set through, and how many times the scripts use that. */
  name?: string;
  uses?: number;
  /** What it can be, when it is a name. */
  options?: string[];
  call?: string;
  argument?: number;
  whole: boolean;
}

/** What nwscript.nss declares. */
export interface GameNames {
  constants: string[];
  parameters: ReadonlyMap<string, string[]>;
}

export function readGameNames(nwscript: string): GameNames {
  return {
    constants: constantsOf(readTokens(nwscript)).map(({ name }) => name),
    parameters: parameterNames(nwscript),
  };
}

/** The values that can be changed in the statement on a line of a scenario's script. */
export function tunedValuesAt(drafts: ScriptDrafts, game: GameNames, file: string, line: number, name: string): TunedValue[] {
  const values: TunedValue[] = [];
  for (const { token, call, argument, whole } of valuesAt(drafts.tokens(file) ?? [], line, name)) {
    const given = call === undefined ? undefined : (drafts.parameters(call) ?? game.parameters.get(call))?.[argument ?? 0];
    const place = { call, argument, whole, label: [call, given].filter(Boolean).join(' ') || `Line ${token.line}` };
    if (token.kind === 'number') {
      values.push({ ...place, file, token });
      continue;
    }
    const set = drafts.constant(token.text, file);
    if (set) {
      if (values.some((value) => value.name === token.text)) continue;
      values.push({ ...place, label: token.text, name: token.text, uses: drafts.uses(token.text), file: set.file, token: set.constant.token });
      continue;
    }
    const options = likeConstants(token.text, game.constants);
    if (options.length) values.push({ ...place, file, token, options });
  }
  return values;
}
