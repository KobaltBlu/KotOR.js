import type { Token, SourceSpan } from "@core/nwscript/compiler/NWScriptToken";

const KEYWORDS = new Map<string, string>([
  ["switch", "SWITCH"],
  ["case", "CASE"],
  ["default", "DEFAULT"],
  ["if", "IF"],
  ["else", "ELSE"],
  ["while", "WHILE"],
  ["do", "DO"],
  ["for", "FOR"],
  ["continue", "CONTINUE"],
  ["const", "CONST"],
  ["void", "VOID"],
  ["int", "INT"],
  ["string", "STRING"],
  ["float", "FLOAT"],
  ["vector", "VECTOR"],
  ["struct", "STRUCT"],
  ["action", "ACTION"],
  ["object", "OBJECT"],
  // object_id is accepted as a type alias by the AST builder when it appears as a name.

  ["return", "RETURN"],
  ["break", "BREAK"],

  ["#include", "INCLUDE"],
  ["#define", "DEFINE"],

  ["true", "TRUE"],
  ["false", "FALSE"],
  ["null", "NULL"],

  ["OBJECT_SELF", "OBJECT_SELF"],
  ["OBJECT_INVALID", "OBJECT_INVALID"],
]);

const TWO_CHAR_OPS = new Set([
  "==", "!=", "<=", ">=", "+=", "-=", "*=", "/=", "%=",
  "||", "&&",
  "<<", ">>",
  "|=", "&=", "^=",
  "++", "--",
]);

const THREE_CHAR_OPS = new Set([
  ">>>",
  "<<=",
  ">>=",
]);

const FOUR_CHAR_OPS = new Set([
  ">>>=",
]);

const SINGLE_CHARS = new Set([
  "{", "}", "(", ")", "[", "]",
  ",", ":", ";", "?", ".",
  "=", "<", ">", "+", "-", "*", "/", "%", "!",
  "|", "&", "^", "~",
]);

function span(line: number, col: number, line2: number, col2: number): SourceSpan {
  return {
    first_line: line,
    first_column: col,
    last_line: line2,
    last_column: col2,
  };
}

/** Lexer behaviour that differs between compile targets (see NWScriptCompilerQuirks). */
export interface NWScriptLexerOptions {
  /** Only `\n` is an escape; any other backslash is dropped. */
  onlyNewlineEscape?: boolean;
  /** Characters that start no token are skipped instead of being an error. */
  skipUnknownCharacters?: boolean;
  /** Any five-letter name starting with `brea` is the `break` keyword. */
  breakMatchesPrefix?: boolean;
  /** `const`, `true`, `false` and `null` are plain names. */
  retailKeywordsOnly?: boolean;
}

const EXTENSION_KEYWORDS = new Set(["CONST", "TRUE", "FALSE", "NULL"]);

export class NWScriptLexerError extends Error {
  type: "parse" = "parse";
  offender: any;
  statement: any;
  constructor(message: string, offender: any) {
    super(message);
    this.name = "NWScriptLexerError";
    this.offender = offender;
    this.statement = offender;
  }
}

export class NWScriptLexer {
  private src: string;
  private i = 0;

  private line = 0; // zero-based for compatibility with editor diagnostics
  private col = 0;
  private opts: NWScriptLexerOptions;

  constructor(source: string, opts: NWScriptLexerOptions = {}) {
    this.src = source ?? "";
    this.opts = opts;
  }

  peekChar(offset = 0): string {
    const idx = this.i + offset;
    return idx >= 0 && idx < this.src.length ? this.src[idx] : "\0";
  }

  nextChar(): string {
    const ch = this.peekChar(0);
    if (ch === "\0") return ch;

    this.i++;

    if (ch === "\n") {
      this.line++;
      this.col = 0;
    } else {
      this.col++;
    }
    return ch;
  }

  private makeToken(type: Token["type"], value: string, startLine: number, startCol: number, endLine: number, endCol: number): Token {
    return { type, value, source: span(startLine, startCol, endLine, endCol) };
  }

  private skipWhitespace(): void {
    while (true) {
      const ch = this.peekChar(0);

      // whitespace
      if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
        this.nextChar();
        continue;
      }

      break;
    }
  }

  /**
   * Next non-whitespace character without consuming. Used to tell the `vector` type keyword
   * from the engine constructor `Vector(...)` — the only type/function name collision in
   * nwscript.nss.
   */
  private peekNonWhitespaceChar(): string {
    let offset = 0;
    while (true) {
      const idx = this.i + offset;
      if (idx < 0 || idx >= this.src.length) return "\0";
      const ch = this.src[idx];
      if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
        offset++;
        continue;
      }
      return ch;
    }
  }

  next(): Token {
    this.skipWhitespace();

    const startLine = this.line;
    const startCol = this.col;

    // Check for // comment
    if (this.peekChar(0) === "/" && this.peekChar(1) === "/") {
      this.nextChar(); // consume first /
      this.nextChar(); // consume second /
      let comment = "";
      while (this.peekChar(0) !== "\n" && this.peekChar(0) !== "\0") {
        comment += this.nextChar();
      }
      return this.makeToken("comment", "//" + comment, startLine, startCol, this.line, this.col);
    }

    // Check for /* comment */
    if (this.peekChar(0) === "/" && this.peekChar(1) === "*") {
      this.nextChar(); // consume /
      this.nextChar(); // consume *
      let comment = "";
      while (true) {
        if (this.peekChar(0) === "\0") {
          // Unterminated comment
          return this.makeToken("comment", "/*" + comment, startLine, startCol, this.line, this.col);
        }
        if (this.peekChar(0) === "*" && this.peekChar(1) === "/") {
          this.nextChar(); // consume *
          this.nextChar(); // consume /
          break;
        }
        comment += this.nextChar();
      }
      return this.makeToken("comment", "/*" + comment + "*/", startLine, startCol, this.line, this.col);
    }

    const ch = this.peekChar(0);
    if (ch === "\0") {
      return this.makeToken("eof", "eof", startLine, startCol, this.line, this.col);
    }

    // string literal: "..."
    if (ch === "\"") {
      this.nextChar(); // opening quote
      let out = "";
      while (true) {
        const c = this.peekChar(0);
        if (c === "\0") break;
        if (c === "\n") {
          throw new NWScriptLexerError(
            `Parse error: string literal runs past the end of the line @ ${startLine}:${startCol}`,
            this.makeToken("string", out, startLine, startCol, this.line, this.col),
          );
        }
        if (c === "\"") {
          this.nextChar();
          break;
        }
        if (c === "\\") {
          this.nextChar();
          const e = this.peekChar(0);
          if (e === "n") { this.nextChar(); out += "\n"; continue; }
          if (!this.opts.onlyNewlineEscape) {
            if (e === "t") { this.nextChar(); out += "\t"; continue; }
            if (e === "r") { this.nextChar(); out += "\r"; continue; }
            if (e === "\\" || e === "\"") { this.nextChar(); out += e; continue; }
          }
          // The backslash is dropped and the next character is read as normal.
          continue;
        }
        out += this.nextChar();
      }
      return this.makeToken("string", out, startLine, startCol, this.line, this.col);
    }

    // else if (single keyword)
    if (this.src.slice(this.i).match(/^else\s+if\b/)) {
      // consume "else", whitespace, "if"
      this.nextChar(); this.nextChar(); this.nextChar(); this.nextChar(); // else
      while (this.peekChar(0) === " " || this.peekChar(0) === "\t" || this.peekChar(0) === "\r" || this.peekChar(0) === "\n") this.nextChar();
      this.nextChar(); this.nextChar(); // if
      return this.makeToken("keyword", "ELSEIF", startLine, startCol, this.line, this.col);
    }

    // hex literal
    if (ch === "0" && (this.peekChar(1) === "x" || this.peekChar(1) === "X")) {
      this.nextChar(); this.nextChar();
      let hexDigits = "";
      while (/[0-9a-fA-F]/.test(this.peekChar(0))) {
        hexDigits += this.nextChar();
      }
      return this.makeToken("hex", "0x" + hexDigits, startLine, startCol, this.line, this.col);
    }

    // number: digits, optionally `.` and more digits (`5.` is a float), then an optional `f` on
    // floats. There is no exponent.
    if (/[0-9]/.test(ch)) {
      let s = "";
      while (/[0-9]/.test(this.peekChar(0))) s += this.nextChar();

      if (this.peekChar(0) === ".") {
        s += this.nextChar(); // .
        while (/[0-9]/.test(this.peekChar(0))) s += this.nextChar();
        if (this.peekChar(0) === "f" || this.peekChar(0) === "F") this.nextChar();
        return this.makeToken("float", s, startLine, startCol, this.line, this.col);
      }

      return this.makeToken("int", s, startLine, startCol, this.line, this.col);
    }

    // identifier or keyword (also handles #include/#define)
    if (/[A-Za-z_#]/.test(ch)) {
      let s = "";
      while (/[A-Za-z0-9_#]/.test(this.peekChar(0))) s += this.nextChar();

      // NWScript keywords are case-sensitive (vector vs engine action Vector).
      // Matching toLowerCase incorrectly keywordizes Vector/Object/etc.
      let kw = KEYWORDS.get(s);
      if (kw && this.opts.retailKeywordsOnly && EXTENSION_KEYWORDS.has(kw)) kw = undefined;
      if (!kw && this.opts.breakMatchesPrefix && s.length === 5 && s.startsWith("brea")) kw = "BREAK";
      // `vector Vector(float x, float y, float z)` is both the type and the constructor.
      // Keep the identifier when a call follows so expression parsing can treat it as a name.
      if (kw === "VECTOR" && this.peekNonWhitespaceChar() === "(") {
        return this.makeToken("name", s, startLine, startCol, this.line, this.col);
      }
      if (kw) return this.makeToken("keyword", kw, startLine, startCol, this.line, this.col);

      return this.makeToken("name", s, startLine, startCol, this.line, this.col);
    }

    // operators (longest first)
    const four = this.src.slice(this.i, this.i + 4);
    if (FOUR_CHAR_OPS.has(four)) {
      for (let k = 0; k < 4; k++) this.nextChar();
      return this.makeToken("op", four, startLine, startCol, this.line, this.col);
    }
    const three = this.src.slice(this.i, this.i + 3);
    if (THREE_CHAR_OPS.has(three)) {
      for (let k = 0; k < 3; k++) this.nextChar();
      return this.makeToken("op", three, startLine, startCol, this.line, this.col);
    }
    const two = this.src.slice(this.i, this.i + 2);
    if (TWO_CHAR_OPS.has(two)) {
      this.nextChar(); this.nextChar();
      return this.makeToken("op", two, startLine, startCol, this.line, this.col);
    }

    // single char punct/op
    if (SINGLE_CHARS.has(ch)) {
      this.nextChar();
      const t = (ch === "{" || ch === "}" || ch === "(" || ch === ")" || ch === "[" || ch === "]" ||
                 ch === "," || ch === ":" || ch === ";" || ch === "?" || ch === ".")
        ? "punct"
        : "op";
      return this.makeToken(t, ch, startLine, startCol, this.line, this.col);
    }

    // A character that starts no token.
    this.nextChar();
    if (this.opts.skipUnknownCharacters) return this.next();
    throw new NWScriptLexerError(
      `Parse error: unexpected character '${ch}' @ ${startLine}:${startCol}`,
      this.makeToken("op", ch, startLine, startCol, this.line, this.col),
    );
  }
}