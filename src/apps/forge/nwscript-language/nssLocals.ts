/**
 * The parameters and variables declared inside a script's functions, where
 * each can be seen, and which uses of a name belong to it.
 *
 * @file nssLocals.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { containingBlockEnd, identifierOffsets, maskNonCode, matchingBrace } from "./nssScan";

export interface NSSLocal {
  name: string;
  /** "int", "object", "struct Pair"... */
  type: string;
  kind: "parameter" | "variable";
  /** Where its name starts. */
  offset: number;
  /** Where the function or block that holds it ends. */
  scopeEnd: number;
}

/** Words that can come before a name without declaring it, and can't be names themselves. */
const STATEMENT_WORDS = new Set([
  "return", "else", "case", "default", "do", "while", "for", "if", "switch", "break", "continue", "goto", "const", "struct", "void",
]);

/** Words of the language that nothing can be named. */
export const NSS_RESERVED_WORDS: ReadonlySet<string> = new Set([
  ...STATEMENT_WORDS, "int", "float", "string", "object", "vector", "action", "effect", "event", "location", "talent",
  "itemproperty", "OBJECT_SELF", "OBJECT_INVALID",
]);

interface Token {
  text: string;
  start: number;
}

function tokenize(masked: string, from: number, to: number): Token[] {
  const pattern = /[A-Za-z_]\w*|\d[\w.]*|\S/g;
  pattern.lastIndex = from;
  const tokens: Token[] = [];
  for (let match = pattern.exec(masked); match && match.index < to; match = pattern.exec(masked)) {
    tokens.push({ text: match[0], start: match.index });
  }
  return tokens;
}

const isName = (token?: Token): boolean => !!token && /^[A-Za-z_]/.test(token.text) && !STATEMENT_WORDS.has(token.text);

/** The first of `stops` from token `index` on that isn't inside brackets; the end of the list when there is none. */
function skipTo(tokens: Token[], index: number, stops: string): number {
  let depth = 0;
  for (let i = index; i < tokens.length; i += 1) {
    const { text } = tokens[i];
    if (depth === 0 && text.length === 1 && stops.includes(text)) return i;
    if (text === "(" || text === "[") depth += 1;
    else if (text === ")" || text === "]") depth -= 1;
    if (depth < 0 || text === "{" || text === "}") return i;
  }
  return tokens.length;
}

/** The type at token `index`, and the token after it. */
function readType(tokens: Token[], index: number): { type: string; next: number } | undefined {
  if (tokens[index]?.text === "struct" && isName(tokens[index + 1])) {
    return { type: `struct ${tokens[index + 1].text}`, next: index + 2 };
  }
  return isName(tokens[index]) ? { type: tokens[index].text, next: index + 1 } : undefined;
}

/** Every parameter and variable of the functions in `text`, in the order they are declared. */
export function collectLocals(text: string): NSSLocal[] {
  const masked = maskNonCode(text);
  const locals: NSSLocal[] = [];
  const header = /\b[A-Za-z_]\w*\s+[A-Za-z_]\w*\s*\(([^;{}]*)\)\s*\{/g;
  for (let match = header.exec(masked); match; match = header.exec(masked)) {
    const openBrace = match.index + match[0].length - 1;
    let end = matchingBrace(masked, openBrace);
    if (end < 0) {
      // Still being typed: it runs to the next function that starts a line.
      const next = /\n[A-Za-z_][\w ]*\([^;{}]*\)\s*\{/g;
      next.lastIndex = openBrace;
      end = next.exec(masked)?.index ?? masked.length;
    }

    const parameters = tokenize(masked, match.index + match[0].indexOf("(") + 1, match.index + match[0].lastIndexOf(")"));
    for (let i = 0; i < parameters.length; i = skipTo(parameters, i, ",") + 1) {
      if (parameters[i].text === "const") i += 1;
      const type = readType(parameters, i);
      const name = type && parameters[type.next];
      if (type && name && isName(name)) {
        locals.push({ name: name.text, type: type.type, kind: "parameter", offset: name.start, scopeEnd: end });
      }
    }

    const body = tokenize(masked, openBrace + 1, end);
    for (let i = 0; i < body.length; i += 1) {
      if (body[i - 1]?.text === ".") continue;
      const type = readType(body, i);
      if (!type || !isName(body[type.next]) || !["=", ";", ","].includes(body[type.next + 1]?.text)) continue;
      let at = type.next;
      while (isName(body[at])) {
        const blockEnd = containingBlockEnd(masked, openBrace, body[at].start);
        locals.push({
          name: body[at].text,
          type: type.type,
          kind: "variable",
          offset: body[at].start,
          scopeEnd: blockEnd < 0 ? end : Math.min(blockEnd, end),
        });
        const stop = skipTo(body, at + 1, ",;");
        if (body[stop]?.text !== ",") break;
        at = stop + 1;
      }
      i = type.next;
    }
    header.lastIndex = Math.max(end, openBrace + 1);
  }
  return locals;
}

/** The local called `name` that a use at `offset` means: the innermost, latest one. */
export function localAt(locals: readonly NSSLocal[], name: string, offset: number): NSSLocal | undefined {
  let found: NSSLocal | undefined;
  for (const local of locals) {
    if (local.name === name && local.offset <= offset && offset <= local.scopeEnd && (!found || local.offset > found.offset)) {
      found = local;
    }
  }
  return found;
}

/** The locals that can be used at `offset`, one for each name. */
export function localsVisibleAt(locals: readonly NSSLocal[], offset: number): NSSLocal[] {
  return locals.filter((local) => localAt(locals, local.name, offset) === local);
}

/** Whether the name at `offset` is a struct's member: used after a dot, or declared in a struct. */
export function isMemberName(masked: string, offset: number): boolean {
  if (/\.\s*$/.test(masked.slice(Math.max(0, offset - 40), offset))) return true;
  return structBodies(masked).some((body) => offset > body.open && offset < body.close);
}

function structBodies(masked: string): Array<{ name: string; open: number; close: number }> {
  const bodies: Array<{ name: string; open: number; close: number }> = [];
  for (const match of masked.matchAll(/\bstruct\s+([A-Za-z_]\w*)\s*\{/g)) {
    const open = match.index + match[0].length - 1;
    const close = matchingBrace(masked, open);
    bodies.push({ name: match[1], open, close: close < 0 ? masked.length : close });
  }
  return bodies;
}

/** The members of `type` ("struct Pair" or "vector") as the scripts declare them. */
export function membersOfType(type: string, sources: readonly string[]): Array<{ name: string; type: string }> {
  if (type === "vector") return ["x", "y", "z"].map((name) => ({ name, type: "float" }));
  const struct = type.replace(/^struct\s+/, "");
  if (struct === type) return [];
  for (const source of sources) {
    const masked = maskNonCode(source);
    const body = structBodies(masked).find((item) => item.name === struct);
    if (!body) continue;
    const members: Array<{ name: string; type: string }> = [];
    const tokens = tokenize(masked, body.open + 1, body.close);
    for (let i = 0; i < tokens.length; i = skipTo(tokens, i, ";") + 1) {
      const read = readType(tokens, i);
      for (let at = read?.next ?? tokens.length; read && isName(tokens[at]); at += 2) {
        members.push({ name: tokens[at].text, type: read.type });
        if (tokens[at + 1]?.text !== ",") break;
      }
    }
    return members;
  }
  return [];
}

/** Every use of `local`, its declaration included. */
export function usesOfLocal(text: string, local: NSSLocal): Array<{ start: number; end: number }> {
  const masked = maskNonCode(text);
  const locals = collectLocals(text);
  return identifierOffsets(text, local.name).filter(({ start }) =>
    !isMemberName(masked, start) && localAt(locals, local.name, start)?.offset === local.offset);
}

/** Every use of a function or global called `name`: not a struct's member, nor a local that hides it. */
export function usesOfGlobal(text: string, name: string): Array<{ start: number; end: number }> {
  const masked = maskNonCode(text);
  const locals = collectLocals(text);
  return identifierOffsets(text, name).filter(({ start }) =>
    !isMemberName(masked, start) && !localAt(locals, name, start));
}

/**
 * What can follow the dot before `offset`: the members of the variable or
 * call it is on, or undefined when there is no dot.
 */
export function membersAtDot(
  text: string,
  offset: number,
  typeOf: (name: string, isCall: boolean) => string | undefined,
  includes: readonly string[],
): Array<{ name: string; type: string }> | undefined {
  const before = maskNonCode(text.slice(0, offset)).slice(-400);
  if (!/\.\s*\w*$/.test(before)) return undefined;
  const chain = /((?:[A-Za-z_]\w*\s*(?:\([^()]*\)\s*)?\.\s*)+)\w*$/.exec(before);
  if (!chain) return [];
  const sources = [text, ...includes];
  const [first, ...rest] = chain[1].split(".").map((part) => part.trim()).filter(Boolean);
  const name = first.replace(/\s*\([\s\S]*$/, "");
  let type = first === name
    ? localAt(collectLocals(text), name, offset)?.type ?? typeOf(name, false)
    : typeOf(name, true);
  for (const member of rest) {
    type = type && membersOfType(type, sources).find((item) => item.name === member)?.type;
  }
  return type ? membersOfType(type, sources) : [];
}
