import { masked } from "@apps/forge/combat-sim/scriptCall";

/** A statement of a function. Places count characters from the start of the source. */
export interface Statement {
  start: number;
  /** Just past its last character. */
  end: number;
  kind: 'plain' | 'group' | 'leave' | 'label';
  /** The statements in each pair of braces it has. */
  blocks: Statement[][];
}

/** Something a script declares outside its functions. */
export interface ScriptPart {
  kind: 'function' | 'prototype' | 'global';
  names: string[];
  start: number;
  end: number;
  /** For a function: what it is given, and what is between its braces. */
  parameters: { type: string; name: string }[];
  /** Just inside the opening brace. */
  body: number;
  statements: Statement[];
}

/** Just past the bracket that closes the one at `open`. */
function closing(code: string, open: number): number {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === '(') depth++;
    else if (code[i] === ')' && --depth === 0) return i + 1;
  }
  return code.length;
}

const skipSpace = (code: string, from: number): number => from + /^\s*/.exec(code.slice(from))![0].length;

function endOfPlain(code: string, from: number): number {
  let depth = 0;
  for (let i = from; i < code.length; i++) {
    if (code[i] === '(') depth++;
    else if (code[i] === ')') depth--;
    else if (code[i] === ';' && depth <= 0) return i + 1;
    // Something is missing here; don't run on into the rest.
    else if (code[i] === '}') return i;
  }
  return code.length;
}

function readBlock(code: string, open: number): { statements: Statement[]; end: number } {
  const statements: Statement[] = [];
  let at = skipSpace(code, open + 1);
  while (at < code.length && code[at] !== '}') {
    const next = readStatement(code, at);
    statements.push(next);
    at = skipSpace(code, Math.max(next.end, at + 1));
  }
  return { statements, end: Math.min(at + 1, code.length) };
}

function readStatement(code: string, start: number): Statement {
  if (code[start] === '{') {
    const { statements, end } = readBlock(code, start);
    return { start, end, kind: 'group', blocks: [statements] };
  }
  const [word] = /^\w*/.exec(code.slice(start, start + 32))!;
  if (word === 'case' || word === 'default') {
    const colon = code.indexOf(':', start);
    return { start, end: colon < 0 ? code.length : colon + 1, kind: 'label', blocks: [] };
  }
  if (word === 'do') {
    const inner = readStatement(code, skipSpace(code, start + 2));
    return { start, end: endOfPlain(code, inner.end), kind: 'group', blocks: inner.blocks };
  }
  if (['if', 'while', 'for', 'switch'].includes(word)) {
    const inner = readStatement(code, skipSpace(code, closing(code, start + word.length)));
    const after = skipSpace(code, inner.end);
    if (word !== 'if' || !/^else\b/.test(code.slice(after, after + 5))) return { start, end: inner.end, kind: 'group', blocks: inner.blocks };
    const other = readStatement(code, skipSpace(code, after + 4));
    return { start, end: other.end, kind: 'group', blocks: [...inner.blocks, ...other.blocks] };
  }
  const leaves = ['return', 'break', 'continue'].includes(word);
  return { start, end: endOfPlain(code, start), kind: leaves ? 'leave' : 'plain', blocks: [] };
}

/** Where the breaks are that leave something around this code, and not a loop or choice in it. */
export function outerBreaks(text: string): number[] {
  const code = masked(text);
  const inner = [...code.matchAll(/\b(?:while|for|do|switch)\b/g)].map(({ index }) => [index!, readStatement(code, index!).end]);
  return [...code.matchAll(/\bbreak\b/g)].map(({ index }) => index!).filter((at) => !inner.some(([start, end]) => start < at && at < end));
}

/** What a script declares, in the order it is written. */
export function scriptParts(source: string): ScriptPart[] {
  const code = masked(source).replace(/^[ \t]*#[^\n]*/gm, (line) => ' '.repeat(line.length));
  const parts: ScriptPart[] = [];
  for (let at = skipSpace(code, 0); at < code.length;) {
    const given = /^(\w+)\s+(\w+)\s*\(([^)]*)\)\s*([{;])/.exec(code.slice(at));
    if (given) {
      const [all, , name, list, opens] = given;
      const open = at + all.length - 1;
      const { statements, end } = opens === '{' ? readBlock(code, open) : { statements: [], end: open + 1 };
      parts.push({
        kind: opens === '{' ? 'function' : 'prototype',
        names: [name], start: at, end, body: open + 1, statements,
        parameters: list.split(',').map((each) => each.replace(/=[\s\S]*/, '').trim().split(/\s+/)).filter(([type, called]) => type && called)
          .map(([type, called]) => ({ type, name: called })),
      });
      at = skipSpace(code, end);
      continue;
    }
    const semicolon = code.indexOf(';', at);
    const end = semicolon < 0 ? code.length : semicolon + 1;
    const names = declared(code.slice(at, end));
    parts.push({ kind: 'global', names, start: at, end, body: end, statements: [], parameters: [] });
    at = skipSpace(code, end);
  }
  return parts;
}

/** The names a declaration such as `int a = 1, b;` makes. */
export function declared(text: string, type = '\\w+'): string[] {
  const list = new RegExp(`^\\s*(?:const\\s+)?${type}\\s+(\\w[\\s\\S]*?);?\\s*$`).exec(text)?.[1];
  if (!list || /^\w+\s*\(/.test(list)) return [];
  const names: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i <= list.length; i++) {
    if (list[i] === '(') depth++;
    else if (list[i] === ')') depth--;
    else if ((list[i] === ',' && !depth) || i === list.length) {
      const [, name] = /^\s*(\w+)\s*(?:=|$)/.exec(list.slice(start, i)) ?? [];
      if (name) names.push(name);
      start = i + 1;
    }
  }
  return names;
}

/** Where something can be added to a function. */
export interface StepPlace {
  /** The function it is in. */
  function: string;
  at: number;
  indent: string;
  /** Objects that have a name there. */
  objects: string[];
}

const lineOfPlace = (source: string, at: number): number => source.slice(0, at).split('\n').length;

/**
 * The place after the statement on a line, or without a line at the end of a
 * function. It is always between two whole statements that will be run.
 */
export function placeForStep(source: string, where: { line: number } | { function: string }): StepPlace | undefined {
  const functions = scriptParts(source).filter((part) => part.kind === 'function');
  const line = 'line' in where ? where.line : undefined;
  const owner = functions.find((part) => ('function' in where
    ? part.names[0] === where.function
    : lineOfPlace(source, part.start) <= where.line && lineOfPlace(source, part.end) >= where.line));
  if (!owner) return undefined;

  const code = masked(source);
  const objects = new Set(owner.parameters.filter(({ type }) => type === 'object').map(({ name }) => name));
  const nameIn = (statements: readonly Statement[]) => {
    for (const each of statements) {
      const text = code.slice(each.start, each.end);
      if (each.kind === 'plain') declared(text, 'object').forEach((name) => objects.add(name));
      // A loop that goes on for as long as there is someone leaves no one behind.
      const spent = /^while\s*\([^;{]*?(?<!!\s*)\bGetIsObjectValid\s*\(\s*(\w+)\s*\)/.exec(text)?.[1];
      if (spent) objects.delete(spent);
    }
  };
  const covers = (each: Statement) => line !== undefined && lineOfPlace(source, each.start) <= line && lineOfPlace(source, each.end) >= line;

  let list = owner.statements;
  let found = line === undefined ? list[list.length - 1] : list.find(covers);
  while (found) {
    const inner = found.blocks.find((block) => block.some(covers));
    if (!inner) break;
    nameIn(list.slice(0, list.indexOf(found)));
    list = inner;
    found = list.find(covers);
  }
  // Nothing after a return or a break is ever run.
  const leaves = found?.kind === 'leave';
  const before = found && (leaves ? list[list.indexOf(found) - 1] : found);
  if (found) nameIn(list.slice(0, list.indexOf(found) + (leaves ? 0 : 1)));
  const near = found ?? list[0];
  const lineStart = near ? source.lastIndexOf('\n', near.start - 1) + 1 : 0;
  const indent = near ? /^[ \t]*/.exec(source.slice(lineStart))![0] : '    ';
  return { function: owner.names[0], at: before?.end ?? (leaves ? found!.start : owner.body), indent, objects: [...objects] };
}

/** Put lines in at a place, and a helper function above the function it is in when that is not there yet. */
export function insertStep(source: string, place: StepPlace, lines: readonly string[], helper?: { name: string; text: string }): string {
  const ending = source.includes('\r\n') ? '\r\n' : '\n';
  const code = masked(source);
  const restOfLine = /^[^\r\n]*/.exec(code.slice(place.at))![0];
  const added = lines.map((line) => `${place.indent}${line}`).join(ending);
  let text: string;
  if (restOfLine.trim()) {
    text = `${source.slice(0, place.at)}${ending}${added}${ending}${place.indent}${source.slice(place.at).replace(/^[ \t]+/, '')}`;
  } else {
    // A comment behind the statement stays with it.
    const at = place.at + restOfLine.length;
    text = `${source.slice(0, at)}${ending}${added}${source.slice(at)}`;
  }
  const parts = scriptParts(source);
  const owner = parts.find((part) => part.kind === 'function' && part.names[0] === place.function);
  if (!helper || !owner || parts.some((part) => part.kind !== 'global' && part.names[0] === helper.name)) return text;
  const at = withComment(source, owner.start);
  return `${text.slice(0, at)}${helper.text.trim().split('\n').join(ending)}${ending}${ending}${text.slice(at)}`;
}

/** Where the comment directly above a declaration begins, or the declaration when it has none. */
export function withComment(source: string, start: number): number {
  const code = masked(source);
  let at = source.lastIndexOf('\n', start - 1) + 1;
  while (at > 0) {
    const above = source.lastIndexOf('\n', at - 2) + 1;
    if (code.slice(above, at).trim() || !source.slice(above, at).trim()) break;
    at = above;
  }
  return at;
}
