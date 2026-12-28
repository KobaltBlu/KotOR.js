/**
 * Lays out NWScript source. Only the space at the start and end of each line
 * changes: every comment, brace and word stays exactly where it was written,
 * so formatting can't change what a script does.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file nssFormat.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export interface NssFormatOptions {
  tabSize?: number;
  insertSpaces?: boolean;
}

export type NssFormatResult =
  | { ok: true; text: string }
  /** `line` counts from 1. */
  | { ok: false; line: number; reason: string };

interface Token {
  text: string;
  line: number;
  comment?: boolean;
}

interface Frame {
  kind: "block" | "switch" | "if" | "else" | "do" | "loop";
  /** Indent of the line that opened it. */
  outer: number;
  /** Indent of what is inside. */
  level: number;
  /** Line the opening ended on. */
  line: number;
  inCase?: boolean;
}

interface LineLayout {
  /** Indent level, or the line it keeps its distance from. */
  level?: number;
  follows?: number;
  /** Least distance from that line, in columns. */
  atLeast?: number;
}

class NssLayoutError extends Error {
  constructor(readonly line: number, message: string) {
    super(message);
  }
}

/** Words, brackets, semicolons and comments, with the line each starts on. */
function tokenize(source: string, insideComment: Map<number, number>): Token[] {
  const tokens: Token[] = [];
  const pattern = /\r?\n|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\\n])*"?|[A-Za-z_]\w*|[^\s]/g;
  let line = 0;
  for (const [text] of source.matchAll(pattern)) {
    if (text.endsWith("\n") && !text.startsWith("/*")) {
      line++;
      continue;
    }
    const comment = text.startsWith("//") || text.startsWith("/*");
    if (text.startsWith("/*") && (text.length < 4 || !text.endsWith("*/"))) {
      throw new NssLayoutError(line + 1, "a comment is never closed");
    }
    tokens.push({ text, line, comment });
    if (text.startsWith("/*")) {
      const first = line;
      for (const ch of text) if (ch === "\n") insideComment.set(++line, first);
    }
  }
  return tokens;
}

/** Where each line starts, worked out from the statements around it. */
function layOut(source: string): Map<number, LineLayout> {
  const lines = new Map<number, LineLayout>();
  const insideComment = new Map<number, number>();
  const tokens = tokenize(source, insideComment);
  for (const [line, first] of insideComment) lines.set(line, { follows: first, atLeast: 0 });

  const code = tokens.filter((token) => !token.comment);
  const stack: Frame[] = [];
  let parens = 0;
  let inStatement = false;
  let inLabel = false;
  let afterLabel = false;
  let directive = -1;
  /** Line of the statement a wrapped line belongs to. */
  let anchor = 0;
  /** The control word whose brackets are being read. */
  let header: Token | undefined;
  /** The next brace holds a switch's cases. */
  let opensSwitch = false;
  /** Indent of the `if` an `else` belongs to, or the `do` a `while` closes. */
  let partner: number | undefined;

  const top = () => stack[stack.length - 1];
  const current = () => {
    const frame = top();
    return frame ? frame.level + (frame.inCase ? 1 : 0) : 0;
  };
  const isControl = (frame?: Frame) => !!frame && frame.kind !== "block" && frame.kind !== "switch";
  const outerFor = (line: number) => {
    if (partner !== undefined) return partner;
    const frame = top();
    return isControl(frame) && frame.line === line ? frame.outer : current();
  };
  const openControl = (kind: Frame["kind"], opened: Token, line: number) => {
    const outer = outerFor(opened.line);
    stack.push({ kind, outer, level: outer + 1, line });
    partner = undefined;
    inStatement = false;
  };
  const endStatement = (next?: Token) => {
    inStatement = false;
    header = undefined;
    while (isControl(top())) {
      const frame = stack.pop()!;
      if ((frame.kind === "if" && next?.text === "else") || (frame.kind === "do" && next?.text === "while")) {
        partner = frame.outer;
        return;
      }
    }
  };
  const isLabel = (token: Token) =>
    top()?.kind === "switch" && !inStatement && (token.text === "case" || token.text === "default");
  const braceLevel = () => {
    const frame = top();
    if (isControl(frame)) return frame.outer;
    return afterLabel && frame?.kind === "switch" ? frame.level : current();
  };

  const place = (token: Token, next: Token | undefined) => {
    if (lines.has(token.line)) return;
    const wrapped = !!next && (parens > 0 || (inStatement && next.text !== "{"));
    if (token.text === "#") {
      lines.set(token.line, { level: 0 });
    } else if (wrapped) {
      lines.set(token.line, { follows: anchor, atLeast: token.text === ")" ? 0 : undefined });
      return;
    } else if (!next) {
      lines.set(token.line, { level: 0 });
    } else if (next.text === "}") {
      const frame = top();
      lines.set(token.line, { level: token.comment ? current() : frame?.outer ?? 0 });
    } else if (next.text === "{") {
      lines.set(token.line, { level: braceLevel() });
    } else if (partner !== undefined) {
      lines.set(token.line, { level: partner });
    } else {
      lines.set(token.line, { level: isLabel(next) ? top().level : current() });
    }
    if (!token.comment) anchor = token.line;
  };

  let index = 0;
  for (const token of tokens) {
    if (token.comment) {
      place(token, code[index]);
      continue;
    }
    const next = code[index + 1];
    index++;
    if (token.line === directive) continue;
    place(token, token);

    if (token.text === "#" && !inStatement) {
      directive = token.line;
      continue;
    }
    const labelStart = isLabel(token);
    const opensBrace = token.text === "{";
    const braceAt = opensBrace ? braceLevel() : 0;
    afterLabel = false;

    if (parens > 0) {
      if (token.text === "(") parens++;
      else if (token.text === ")" && --parens === 0 && header) {
        openControl(header.text === "if" ? "if" : "loop", header, token.line);
        opensSwitch = header.text === "switch";
        header = undefined;
      } else if (token.text === "{" || token.text === "}") {
        throw new NssLayoutError(token.line + 1, "a ( is never closed");
      }
      continue;
    }

    switch (token.text) {
      case "(":
        parens = 1;
        inStatement = true;
        break;
      case ")":
        throw new NssLayoutError(token.line + 1, "there is a ) with no ( before it");
      case "{":
        stack.push({
          kind: opensSwitch ? "switch" : "block",
          outer: braceAt,
          level: braceAt + 1,
          line: token.line,
        });
        inStatement = false;
        break;
      case "}": {
        if (!top() || isControl(top())) throw new NssLayoutError(token.line + 1, "there is a } with no { before it");
        stack.pop();
        endStatement(next);
        break;
      }
      case ";":
        endStatement(next);
        break;
      case ":":
        if (inLabel) {
          inLabel = false;
          inStatement = false;
          afterLabel = true;
        }
        break;
      case "else":
        openControl("else", token, token.line);
        break;
      case "do":
        openControl("do", token, token.line);
        break;
      default:
        if (labelStart) {
          top().inCase = true;
          inLabel = true;
        } else if (!inStatement && /^(if|for|while|switch)$/.test(token.text)) {
          // The `while` that ends a `do` has no body of its own.
          if (partner === undefined) header = token;
          partner = undefined;
        }
        inStatement = true;
    }
    opensSwitch = false;
  }

  if (parens > 0) throw new NssLayoutError(anchor + 1, "a ( is never closed");
  const open = stack.find((frame) => !isControl(frame));
  if (open) throw new NssLayoutError(open.line + 1, "a { is never closed");
  return lines;
}

function columns(text: string, tabSize: number): number {
  let width = 0;
  for (const ch of text) {
    if (ch === "\t") width += tabSize - (width % tabSize);
    else if (ch === " ") width++;
    else break;
  }
  return width;
}

export function formatNss(source: string, options: NssFormatOptions = {}): NssFormatResult {
  const tabSize = options.tabSize && options.tabSize > 0 ? options.tabSize : 2;
  const spaces = options.insertSpaces !== false;
  let layout: Map<number, LineLayout>;
  try {
    layout = layOut(source);
  } catch (e) {
    if (e instanceof NssLayoutError) return { ok: false, line: e.line, reason: e.message };
    throw e;
  }

  const starts: Array<{ before: number; after: number }> = [];
  const text = source.split("\n").map((raw, i) => {
    const ending = raw.endsWith("\r") ? "\r" : "";
    const line = raw.slice(0, raw.length - ending.length);
    const words = line.trim();
    const before = columns(line, tabSize);
    const place = layout.get(i);
    let after = 0;
    if (place?.follows !== undefined) {
      const from = starts[place.follows];
      after = from.after + Math.max(place.atLeast ?? 0, before - from.before);
      if (place.atLeast === undefined && before <= from.before) after = from.after + tabSize;
    } else {
      after = (place?.level ?? 0) * tabSize;
    }
    starts.push({ before, after });
    if (!words) return ending;
    const indent = spaces
      ? " ".repeat(after)
      : "\t".repeat(Math.floor(after / tabSize)) + " ".repeat(after % tabSize);
    return indent + words + ending;
  }).join("\n");
  return { ok: true, text };
}
