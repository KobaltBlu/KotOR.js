import { constantsOf, parameterNames, readTokens, type SourceConstant, type SourceToken } from "@apps/forge/combat-sim/sourceValues";

/** A value changed for trying out, and not in the script's file. */
export interface ScriptEdit {
  /** The script, without its extension. */
  file: string;
  /** Where it is in the file as saved. */
  line: number;
  index: number;
  /** That line, as saved. */
  text: string;
  /** The constant it sets, if it does. */
  name?: string;
  from: string;
  to: string;
}

interface DraftFile {
  saved: string;
  text: string;
  tokens: SourceToken[];
  constants: SourceConstant[];
  parameters: Map<string, string[]>;
}

/** Sources that were read before, split into words. */
const readBefore = new WeakMap<readonly string[], SourceToken[]>();

const lineOf = (source: string, line: number): string | undefined => source.split('\n')[line - 1]?.replace(/\r$/, '');

/** Where an edit goes in a source that may have changed since: its own line, or the nearest that reads the same. */
function placeOf(lines: readonly string[], { line, text }: ScriptEdit): number | undefined {
  const same = lines.flatMap((each, i) => (each.replace(/\r$/, '') === text ? [i + 1] : []));
  return same.sort((a, b) => Math.abs(a - line) - Math.abs(b - line))[0];
}

/** Put edits into a source as it is saved now. The ones whose line is gone are `lost`. */
export function applyEdits(source: string, edits: readonly ScriptEdit[]): { text: string; placed: ScriptEdit[]; lost: ScriptEdit[] } {
  if (!edits.length) return { text: source, placed: [], lost: [] };
  const lines = source.split('\n');
  const tokens = readTokens(source);
  const placed: ScriptEdit[] = [];
  const lost: ScriptEdit[] = [];
  const changes: { token: SourceToken; to: string }[] = [];
  for (const edit of edits) {
    const line = placeOf(lines, edit);
    const token = line && tokens.find((each) => each.line === line && each.index === edit.index);
    if (!line || !token || token.text !== edit.from) {
      lost.push(edit);
      continue;
    }
    placed.push({ ...edit, line });
    changes.push({ token, to: edit.to });
  }
  // From the right, so that one does not move the next.
  for (const { token, to } of changes.sort((a, b) => b.token.column - a.token.column)) {
    const text = lines[token.line - 1];
    lines[token.line - 1] = text.slice(0, token.column) + to + text.slice(token.column + token.text.length);
  }
  return { text: lines.join('\n'), placed, lost };
}

/** A line with its values left out. */
const shapeOf = (tokens: readonly SourceToken[], line: number): string =>
  tokens.filter((token) => token.line === line).map((token) => (token.kind === 'number' ? '#' : token.kind === 'name' && /^[A-Z][A-Z\d_]*$/.test(token.text) ? 'X' : token.text)).join(' ');

/** A scenario's scripts with the values changed that are being tried out. */
export class ScriptDrafts {
  #files = new Map<string, DraftFile>();
  #edits: ScriptEdit[] = [];

  get edits(): readonly ScriptEdit[] { return this.#edits; }

  /** Take the scripts as they are saved now. Returns the edits that have no place in them any more. */
  update(saved: ReadonlyMap<string, string>): ScriptEdit[] {
    const lost = this.#edits.filter(({ file }) => !saved.has(file));
    this.#edits = this.#edits.filter(({ file }) => saved.has(file));
    for (const file of [...this.#files.keys()]) if (!saved.has(file)) this.#files.delete(file);
    for (const [file, source] of saved) {
      if (this.#files.get(file)?.saved === source) continue;
      lost.push(...this.#make(file, source));
    }
    return lost;
  }

  #make(file: string, saved: string): ScriptEdit[] {
    const { text, placed, lost } = applyEdits(saved, this.#edits.filter((edit) => edit.file === file));
    this.#edits = [...this.#edits.filter((edit) => edit.file !== file), ...placed];
    const tokens = readTokens(text);
    this.#files.set(file, { saved, text, tokens, constants: constantsOf(tokens), parameters: parameterNames(text) });
    return lost;
  }

  /** A script with its changed values. */
  text(file: string): string | undefined {
    return this.#files.get(file)?.text;
  }

  /** A script as it is in its file. */
  saved(file: string): string | undefined {
    return this.#files.get(file)?.saved;
  }

  tokens(file: string): SourceToken[] | undefined {
    return this.#files.get(file)?.tokens;
  }

  /** Whether a line of a source read earlier is still the same place, whatever its values are by now. */
  isSamePlace(file: string, source: readonly string[], line: number): boolean {
    const tokens = this.tokens(file);
    if (!tokens) return false;
    const then = readBefore.get(source) ?? readTokens(source.join('\n'));
    readBefore.set(source, then);
    const same = (...lines: number[]) => lines.every((each) => shapeOf(then, each) === shapeOf(tokens, each));
    // On one side there may be a main function that a cast has put its own call in.
    return same(line) && (same(line - 1, line - 2) || same(line + 1, line + 2));
  }

  /** Every file that sets numbers outside its functions, with them. */
  constants(): { file: string; constants: SourceConstant[] }[] {
    return [...this.#files].filter(([, { constants }]) => constants.length)
      .map(([file, { constants }]) => ({ file, constants })).sort((a, b) => (a.file < b.file ? -1 : 1));
  }

  /** The constant a name in a script means. None when more than one file could be meant. */
  constant(name: string, usedIn: string): { file: string; constant: SourceConstant } | undefined {
    const found = this.constants().flatMap(({ file, constants }) => constants.filter((each) => each.name === name).map((constant) => ({ file, constant })));
    return found.find(({ file }) => file === usedIn) ?? (found.length === 1 ? found[0] : undefined);
  }

  /** What a function of the scripts calls the things it is given. */
  parameters(name: string): string[] | undefined {
    for (const { parameters } of this.#files.values()) if (parameters.has(name)) return parameters.get(name);
    return undefined;
  }

  /** How many times the scripts use a name, not counting where it is set. */
  uses(name: string): number {
    let count = 0;
    for (const { tokens, constants } of this.#files.values()) {
      count += tokens.filter((token) => token.text === name).length - constants.filter((each) => each.name === name).length;
    }
    return count;
  }

  /** Change a value. Changing it back takes the edit away. */
  set(file: string, { line, index }: Pick<SourceToken, 'line' | 'index'>, to: string): boolean {
    const draft = this.#files.get(file);
    const token = draft && readTokens(draft.saved).find((each) => each.line === line && each.index === index);
    if (!draft || !token) return false;
    const others = this.#edits.filter((edit) => !(edit.file === file && edit.line === line && edit.index === index));
    this.#edits = others;
    if (token.text !== to) {
      const name = draft.constants.find((each) => each.token.line === line && each.token.index === index)?.name;
      this.#edits = [...others, { file, line, index, text: lineOf(draft.saved, line) ?? '', name, from: token.text, to }];
    }
    this.#make(file, draft.saved);
    return true;
  }

  undo(edit: ScriptEdit): void {
    this.set(edit.file, edit, edit.from);
  }

  /** The edits of a file are in it now, which reads `saved`. */
  written(file: string, saved: string): void {
    this.#edits = this.#edits.filter((edit) => edit.file !== file);
    this.#make(file, saved);
  }
}
