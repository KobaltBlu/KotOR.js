/** A word of a script. Comments are left out. */
export interface SourceToken {
  kind: 'number' | 'name' | 'other';
  text: string;
  /** Counts from 1. */
  line: number;
  /** Counts from 0. */
  column: number;
  /** Which number or name of its line it is. It stays the same when one of them is changed for another. */
  index: number;
}

/** A value written in a script: a number, or the name of a constant. */
export interface SourceValue {
  token: SourceToken;
  /** The call it is given to, and as which argument, counted from 0. */
  call?: string;
  argument?: number;
  /** It is all there is to that argument. */
  whole: boolean;
}

/** `float NAME = 4.0;` outside every function. */
export interface SourceConstant {
  name: string;
  type: 'int' | 'float';
  token: SourceToken;
}

const WORDS = /\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"?|0[xX][\da-fA-F]+|(?:\d+\.\d*|\.\d+|\d+)[fF]?|[A-Za-z_]\w*|[=!<>]=|&&|\|\||\s+|[\s\S]/g;
const COMPARISONS = ['==', '!=', '<', '>', '<=', '>='];

/** Split a script into words. A minus that belongs to a number is part of it. */
export function readTokens(source: string): SourceToken[] {
  const tokens: SourceToken[] = [];
  let line = 1;
  let lineStart = 0;
  let index = 0;
  for (const match of source.matchAll(WORDS)) {
    const [text] = match;
    const at = match.index!;
    if (/^\s|^\/[/*]/.test(text)) {
      for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) {
        line++;
        lineStart = at + i + 1;
        index = 0;
      }
      continue;
    }
    const kind = /^\.?\d/.test(text) ? 'number' : /^[A-Za-z_]/.test(text) ? 'name' : 'other';
    const token: SourceToken = { kind, text, line, column: at - lineStart, index: kind === 'other' ? -1 : index++ };
    const minus = tokens[tokens.length - 1];
    const before = tokens[tokens.length - 2];
    const signs = kind === 'number' && minus?.text === '-' && minus.line === line && minus.column === token.column - 1
      && (!before || before.text === 'return' || (before.kind === 'other' && before.text !== ')' && before.text !== ']'));
    if (signs) {
      tokens.pop();
      token.text = `-${text}`;
      token.column--;
    }
    tokens.push(token);
  }
  return tokens;
}

/** The words of the statement on a line. With several there, the one that has `name` in it. */
function statementAt(tokens: readonly SourceToken[], line: number, name: string): SourceToken[] {
  const statements: SourceToken[][] = [[]];
  let depth = 0;
  for (const token of tokens) {
    if (token.text === '(') depth++;
    else if (token.text === ')') depth--;
    const ends = token.text === '{' || token.text === '}' || (token.text === ';' && depth <= 0);
    if (ends) {
      statements.push([]);
      depth = 0;
    } else statements[statements.length - 1].push(token);
  }
  const there = statements.filter((words) => words.length && words[0].line <= line && words[words.length - 1].line >= line);
  return there.find((words) => words.some((token) => token.text === name)) ?? there[0] ?? [];
}

/** The numbers and names given in the statement on a line, in the order they are written. */
export function valuesAt(tokens: readonly SourceToken[], line: number, name: string): SourceValue[] {
  const words = statementAt(tokens, line, name);
  const values: SourceValue[] = [];
  const open: { call?: string; argument: number }[] = [];
  words.forEach((token, i) => {
    const before = words[i - 1];
    const after = words[i + 1];
    if (token.text === '(') open.push({ call: before?.kind === 'name' && !/^(if|while|for|switch|return)$/.test(before.text) ? before.text : undefined, argument: 0 });
    else if (token.text === ')') open.pop();
    else if (token.text === ',' && open.length) open[open.length - 1].argument++;
    if (token.kind === 'other' || before?.text === 'case') return;
    if (token.kind === 'name' && after?.text === '(') return;
    // "Is it nothing" is a question, not a value to change.
    if (/^0(\.0*)?f?$/i.test(token.text) && (COMPARISONS.includes(before?.text) || COMPARISONS.includes(after?.text))) return;
    const inside = open[open.length - 1];
    values.push({
      token,
      call: inside?.call,
      argument: inside?.call ? inside.argument : undefined,
      whole: !!inside?.call && ['(', ','].includes(before?.text) && [')', ','].includes(after?.text),
    });
  });
  return values;
}

/** The plain numbers a script sets outside its functions. */
export function constantsOf(tokens: readonly SourceToken[]): SourceConstant[] {
  const constants: SourceConstant[] = [];
  let depth = 0;
  tokens.forEach((token, i) => {
    if (token.text === '{') depth++;
    else if (token.text === '}') depth--;
    if (depth || (token.text !== 'int' && token.text !== 'float')) return;
    const [name, equals, value, end] = tokens.slice(i + 1, i + 5);
    if (name?.kind === 'name' && equals?.text === '=' && value?.kind === 'number' && end?.text === ';') {
      constants.push({ name: name.text, type: token.text, token: value });
    }
  });
  return constants;
}

export const isFloat = (text: string): boolean => /\.|^-?\d+f$/i.test(text) && !/^0x/i.test(text);

export const numberIn = (text: string): number => Number(text.replace(/^(-?(?:\d|\.).*)f$/i, (all, digits) => (/^-?0x/i.test(all) ? all : digits)));

/** A number as the script would have it, in place of `written`. */
export function writeNumber(value: number, written: string): string {
  if (!isFloat(written)) return String(Math.round(value));
  const digits = String(Number(value.toFixed(4)));
  return `${digits}${digits.includes('.') ? '' : '.0'}${/f$/i.test(written) ? written.slice(-1) : ''}`;
}

/** The names of what each function is given, by the function's name. */
export function parameterNames(source: string): Map<string, string[]> {
  const functions = new Map<string, string[]>();
  for (const [, name, given] of source.matchAll(/^[ \t]*[A-Za-z_]\w*[ \t]+([A-Za-z_]\w*)[ \t]*\(([^()]*)\)\s*[;{]/gm)) {
    if (functions.has(name)) continue;
    functions.set(name, given.split(',').map((each) => each.replace(/=.*/s, '').trim().split(/\s+/).pop() ?? ''));
  }
  return functions;
}

/** Constants that can stand in for one: those that begin as it does. */
export function likeConstants(name: string, all: readonly string[]): string[] {
  if (name === 'TRUE' || name === 'FALSE') return ['TRUE', 'FALSE'];
  if (!all.includes(name) || name.startsWith('DURATION_TYPE_')) return [];
  const parts = name.split('_');
  for (const kept of [2, 1]) {
    if (parts.length <= kept) continue;
    const start = `${parts.slice(0, kept).join('_')}_`;
    const like = all.filter((each) => each.startsWith(start));
    if (like.length > 1) return like.sort();
  }
  return [];
}
