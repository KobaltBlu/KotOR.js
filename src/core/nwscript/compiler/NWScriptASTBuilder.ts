import { ArgumentNode, BlockNode, BreakNode, CaseNode, CommentNode, ContinueNode, DataTypeNode, DefaultNode, DefineNode, DoWhileNode, ElseIfNode, ElseNode, ExpressionNode, ForNode, FunctionNode, IfNode, IncludeNode, ProgramNode, ReturnNode, StatementNode, StructNode, SwitchNode, VariableListNode, VariableNode, VariableReferenceNode, WhileNode } from "@core/nwscript/compiler/ASTTypes";
import { NWScriptLexer, type NWScriptLexerOptions } from "@core/nwscript/compiler/NWScriptLexer";
import type { Token } from "@core/nwscript/compiler/NWScriptToken";

const NWEngineTypeUnaryTypeOffset = 0x10;
const NWCompileDataTypes: Record<string, number> = {
  void: 0x00,
  int: 0x03,
  float: 0x04,
  string: 0x05,
  object: 0x06,
  struct: 0x12,
  vector: 0x07,
  action: 0x0E,
};

// Error shape compatible with NWScriptParser error console consumption
export class NWScriptASTBuilderError extends Error {
  type: "parse" = "parse";
  statement: any;
  offender: any;
  constructor(message: string, offender: any = undefined) {
    super(message);
    this.name = "NWScriptASTBuilderError";
    this.offender = offender;
    this.statement = offender;
  }
}

function dt(value: string, unary: number, engine_type = false): DataTypeNode {
  return { type: "datatype", value, unary, engine_type: engine_type || undefined };
}

export interface ASTBuilderOptions {
  engineTypes?: Array<{ name: string; unary: number }>;
  ignoreComments?: boolean; // If true, comments are skipped as whitespace. If false, comments are parsed as statements.
  /** Target-specific lexing (see NWScriptCompilerQuirks). */
  lexer?: NWScriptLexerOptions;
}

/** Compound assignment operator to the binary node it stands for: `a op= b` is `a = a op b`. */
const COMPOUND_ASSIGN: Record<string, { type: string; operator: string }> = {
  "+=": { type: "add", operator: "+" },
  "-=": { type: "sub", operator: "-" },
  "*=": { type: "mul", operator: "*" },
  "/=": { type: "div", operator: "/" },
  "%=": { type: "mod", operator: "%" },
  "&=": { type: "booland", operator: "&" },
  "^=": { type: "xor", operator: "^" },
  "|=": { type: "incor", operator: "|" },
  "<<=": { type: "shift", operator: "<<" },
  ">>=": { type: "shift", operator: ">>" },
  ">>>=": { type: "shift", operator: ">>>" },
};

/** Deep copy of a plain AST subtree (the left side of a compound assignment is read and written). */
function cloneNode<T>(node: T): T {
  return JSON.parse(JSON.stringify(node));
}

export class NWScriptASTBuilder {
  private lex: NWScriptLexer;
  private tok: Token;

  private engineTypesByLower = new Map<string, number>();
  private ignoreComments: boolean;

  constructor(source: string, opts?: ASTBuilderOptions) {
    this.lex = new NWScriptLexer(source, opts?.lexer);
    this.ignoreComments = opts?.ignoreComments ?? true; // Default to ignoring comments
    this.tok = this.lex.next();
    if (this.ignoreComments) this.skipComments();

    for (const t of opts?.engineTypes ?? []) {
      this.engineTypesByLower.set(t.name.toLowerCase(), t.unary);
    }
  }

  /** Advances one token. When comments are ignored they are skipped here, so they may sit anywhere (e.g. between a signature and its body). */
  private next(): void {
    this.tok = this.lex.next();
    if (this.ignoreComments) {
      while (this.tok.type === "comment") this.tok = this.lex.next();
    }
  }

  private is(type: Token["type"], value?: string): boolean {
    if (this.tok.type !== type) return false;
    if (value !== undefined) return this.tok.value === value;
    return true;
  }

  private expect(type: Token["type"], value?: string): Token {
    if (!this.is(type, value)) {
      const got = `${this.tok.type}:${this.tok.value}`;
      const want = `${type}${value ? ":" + value : ""}`;
      throw new NWScriptASTBuilderError(
        `Parse error: expected ${want}, got ${got} @ ${this.tok.source.first_line}:${this.tok.source.first_column}`,
        this.tok
      );
    }
    const t = this.tok;
    this.next();
    return t;
  }

  /**
   * Accepts either a normal name token or a keyword token as an identifier.
   * Some legacy/decompiled scripts use keywords (e.g., TRUE) as identifiers in defines or vars.
   */
  private expectNameToken(): Token {
    if (this.tok.type === "name" || this.tok.type === "keyword") {
      const t = this.tok;
      this.next();
      return t;
    }
    const got = `${this.tok.type}:${this.tok.value}`;
    throw new NWScriptASTBuilderError(
      `Parse error: expected name, got ${got} @ ${this.tok.source.first_line}:${this.tok.source.first_column}`,
      this.tok
    );
  }

  parseAST(): ProgramNode {
    const statements: StatementNode[] = [];
    while (!this.is("eof")) {
      const st = this.parseTopLevelStatement();
      if (st) statements.push(st);
    }
    return { type: "program", statements };
  }

  private parseTopLevelStatement(): StatementNode | null {
    // Skip comments if ignoreComments is enabled
    if (this.ignoreComments) {
      this.skipComments();
    }

    // allow stray semicolons
    if (this.is("punct", ";")) {
      this.next();
      return null;
    }

    // Handle comments (only if not ignoring them)
    if (!this.ignoreComments && this.is("comment")) {
      return this.parseComment();
    }

    if (this.is("keyword", "DEFINE")) return this.parseDefine();
    if (this.is("keyword", "INCLUDE")) return this.parseInclude();
    if (this.is("keyword", "STRUCT")) return this.parseStructDeclOrVar();
    return this.parseDeclOrStatement();
  }

  private parseComment(): CommentNode {
    const tok = this.tok;
    this.next();
    return {
      type: "comment",
      value: tok.value,
      source: tok.source,
    };
  }

  // Helper method to skip all consecutive comments
  private skipComments(): void {
    while (this.is("comment")) {
      this.next();
    }
  }

  private parseDeclOrStatement(): StatementNode {
    // Skip comments if ignoreComments is enabled
    if (this.ignoreComments) {
      this.skipComments();
    }

    // Handle comments (only if not ignoring them)
    if (!this.ignoreComments && this.is("comment")) {
      return this.parseComment();
    }

    // Empty statement (e.g. a stray `;;`): compiles to nothing. Callers drop the null.
    if (this.is("punct", ";")) {
      this.next();
      return null as unknown as StatementNode;
    }

    // const? datatype name...
    // or control-flow statements
    if (this.is("keyword", "IF")) return this.parseIf();
    if (this.is("keyword", "SWITCH")) return this.parseSwitch();
    if (this.is("keyword", "WHILE")) return this.parseWhile();
    if (this.is("keyword", "DO")) return this.parseDoWhile();
    if (this.is("keyword", "FOR")) return this.parseFor();
    if (this.is("keyword", "RETURN")) return this.parseReturn();
    if (this.is("keyword", "BREAK")) return this.parseBreak();
    if (this.is("keyword", "CONTINUE")) return this.parseContinue();
    if (this.is("punct", "{")) return this.parseBlock();

    // attempt declaration: [const] datatype name...
    const save = this.tok;

    const isConst = this.is("keyword", "CONST");
    if (isConst) this.next();

    // `struct Pt p` inside a block — file-level STRUCT only handled in parseStructDeclOrVar.
    if (this.is("keyword", "STRUCT")) {
      this.next();
      const typeNameTok = this.expectNameToken();
      if (this.is("punct", "{")) {
        throw new NWScriptASTBuilderError(
          "Parse error: struct definitions are not allowed inside a function body",
          this.tok,
        );
      }
      const structDatatype: DataTypeNode = {
        type: "datatype",
        value: typeNameTok.value,
        unary: NWCompileDataTypes.struct,
        struct: typeNameTok.value,
      };
      const varNameTok = this.expectNameToken();
      return this.finishVariableDecl(isConst, structDatatype, varNameTok.value, varNameTok);
    }

    const dataType = this.tryParseDataType();
    if (dataType) {
      // must be function or variable
      const nameTok = this.expectNameToken();
      const name = nameTok.value;

      // function?
      if (this.is("punct", "(")) {
        return this.finishFunctionDecl(isConst, dataType, name, nameTok);
      }

      // variable list
      return this.finishVariableDecl(isConst, dataType, name, nameTok);
    }

    // not a decl: reset not possible (we didn’t consume unless const/dataType matched)
    // expression statement: likely function call
    if (save !== this.tok) {
      // shouldn’t happen, but guard
    }

    const expr = this.parseExpression(0);
    this.expect("punct", ";");
    if (expr && (expr as VariableReferenceNode).type === "variable_reference") {
      (expr as VariableReferenceNode).terminated = true;
    }
    return expr;
  }

  private parseDefine(): DefineNode {
    this.expect("keyword", "DEFINE");
    const nameTok = this.expectNameToken();
    // value can be integer, name, datatype in your old grammar
    let value: DefineNode["value"];

    if (this.is("int")) {
      const t = this.expect("int");
      value = { type: "literal", datatype: dt("int", NWCompileDataTypes.int), value: parseInt(t.value, 10), source: t.source };
    } else if (this.is("keyword")) {
      // datatype define
      const d = this.tryParseDataType();
      if (!d) throw new Error("Invalid #define datatype");
      value = d;
    } else {
      const t = this.expect("name");
      value = { type: "name", value: t.value, source: t.source };
    }

    return { type: "define", name: { type: "name", value: nameTok.value, source: nameTok.source }, value };
  }

  private parseInclude(): IncludeNode {
    this.expect("keyword", "INCLUDE");
    // next token is typically a string, but some scripts use NAME; accept both
    let target: IncludeNode["value"];
    if (this.is("string")) {
      const t = this.expect("string");
      target = { type: "literal", datatype: dt("string", NWCompileDataTypes.string), value: t.value, source: t.source };
    } else {
      const t = this.expect("name");
      target = { type: "name", value: t.value, source: t.source };
    }
    return { type: "include", value: target };
  }

  private parseStructDeclOrVar(): StructNode | VariableNode | VariableListNode {
    const kw = this.expect("keyword", "STRUCT");
    const nameTok = this.expect("name");

    // Struct definition
    if (this.is("punct", "{")) {
      this.next(); // consume '{'

      const properties: any[] = [];
      while (!this.is("punct", "}")) {
        // datatype name;
        const propType = this.mustParseDataType();
        const propNameTok = this.expectNameToken();
        this.expect("punct", ";");
        properties.push({
          type: "property",
          datatype: propType,
          name: propNameTok.value,
          source: propNameTok.source,
        });
      }
      this.expect("punct", "}");
      // optional;
      if (this.is("punct", ";")) this.next();

      return {
        type: "struct",
        datatype: { type: "datatype", value: "struct", unary: NWCompileDataTypes.struct, struct: nameTok.value },
        name: nameTok.value,
        properties,
        source: kw.source,
      };
    }

    // Struct-typed variable declaration: struct Name var1, var2;
    const structDatatype: DataTypeNode = {
      type: "datatype",
      value: nameTok.value,
      unary: NWCompileDataTypes.struct,
      struct: nameTok.value,
    };
    const firstVarName = this.expectNameToken();
    // `struct Name F(...)`: a function returning the struct.
    if (this.is("punct", "(")) {
      return this.finishFunctionDecl(false, structDatatype, firstVarName.value, firstVarName) as any;
    }
    return this.finishVariableDecl(false, structDatatype, firstVarName.value, firstVarName);
  }

  private finishFunctionDecl(isConst: boolean, returntype: DataTypeNode, name: string, nameTok: Token): FunctionNode {
    // NOTE: NWScript doesn’t have const functions; keep flag ignored
    this.expect("punct", "(");

    const args: ArgumentNode[] = [];
    if (!this.is("punct", ")")) {
      while (true) {
        const argType = this.mustParseDataType();

        const argNameTok = this.expect("name");
        let defaultValue: any = undefined;

        if (this.is("op", "=")) {
          this.next();
          defaultValue = this.parseExpression(0);
        }

        args.push({
          type: "argument",
          datatype: argType,
          name: argNameTok.value,
          value: defaultValue,
          source: argNameTok.source,
        });

        if (this.is("punct", ",")) {
          this.next();
          continue;
        }
        break;
      }
    }

    this.expect("punct", ")");

    // header only?
    if (this.is("punct", ";")) {
      this.next();
      return {
        type: "function",
        header_only: true,
        name,
        returntype,
        arguments: args,
        statements: [],
        source: nameTok.source,
      };
    }

    const block = this.parseBlock();
    return {
      type: "function",
      header_only: false,
      name,
      returntype,
      arguments: args,
      statements: block.statements,
      source: nameTok.source,
    };
  }

  private finishVariableDecl(isConst: boolean, datatype: DataTypeNode, firstName: string, firstNameTok: Token): VariableNode | VariableListNode {
    // parse: name (, name)* (= expr)?;
    const names: VariableListNode["names"] = [{ name: firstName, source: firstNameTok.source }];

    while (this.is("punct", ",")) {
      this.next();
      const n = this.expect("name");
      names.push({ name: n.value, source: n.source });
    }

    let value: ExpressionNode | null = null;
    if (this.is("op", "=")) {
      this.next();
      value = this.parseExpression(0);
    }

    this.expect("punct", ";");

    if (names.length === 1) {
      return {
        type: "variable",
        is_const: isConst,
        declare: true,
        datatype,
        name: names[0].name,
        value: value ?? null,
        source: names[0].source,
      };
    }

    return {
      type: "variableList",
      is_const: isConst,
      declare: true,
      datatype,
      names,
      value: value ?? null,
    };
  }

  private parseBlock(): BlockNode {
    this.expect("punct", "{");
    const statements: StatementNode[] = [];
    while (true) {
      // Skip comments if ignoreComments is enabled
      if (this.ignoreComments) {
        this.skipComments();
      }
      
      // Stop if we encounter closing brace
      if (this.is("punct", "}")) break;
      
      const st = this.parseDeclOrStatement();
      if (st) statements.push(st);
    }
    this.expect("punct", "}");
    return { type: "block", statements };
  }

  private parseIf(): IfNode {
    const kw = this.expect("keyword", "IF");
    this.expect("punct", "(");
    const condition = this.parseExpression(0);
    this.expect("punct", ")");

    const thenBlock = this.is("punct", "{")
      ? this.parseBlock()
      : { type: "block", statements: [this.parseDeclOrStatement()].filter(Boolean) as StatementNode[] };

    const elseIfs: ElseIfNode[] = [];
    while (true) {
      // Skip comments if ignoreComments is enabled
      if (this.ignoreComments) {
        this.skipComments();
      }
      if (!this.is("keyword", "ELSEIF")) break;
      
      const e = this.expect("keyword", "ELSEIF");
      // Skip comments if ignoreComments is enabled (e.g., elseif//comment)
      if (this.ignoreComments) {
        this.skipComments();
      }
      this.expect("punct", "(");
      const c = this.parseExpression(0);
      // Skip comments if ignoreComments is enabled
      if (this.ignoreComments) {
        this.skipComments();
      }
      this.expect("punct", ")");

      const b = this.is("punct", "{")
        ? this.parseBlock()
        : { type: "block", statements: [this.parseDeclOrStatement()].filter(Boolean) as StatementNode[] };
      elseIfs.push({ type: "elseif", condition: c, statements: b.statements, source: e.source });
    }

    let elseBlock: ElseNode | null = null;
    // Skip comments if ignoreComments is enabled
    if (this.ignoreComments) {
      this.skipComments();
    }
    if (this.is("keyword", "ELSE")) {
      this.next();
      // Skip comments if ignoreComments is enabled (e.g., else//comment)
      if (this.ignoreComments) {
        this.skipComments();
      }
      const b = this.is("punct", "{")
        ? this.parseBlock()
        : { type: "block", statements: [this.parseDeclOrStatement()].filter(Boolean) as StatementNode[] };
      elseBlock = { type: "else", statements: b.statements };
    }

    return {
      type: "if",
      condition,
      statements: thenBlock.statements,
      elseIfs,
      else: elseBlock,
      source: kw.source,
    };
  }

  private parseWhile(): WhileNode {
    const kw = this.expect("keyword", "WHILE");
    this.expect("punct", "(");
    const condition = this.parseExpression(0);
    this.expect("punct", ")");
    const body = this.is("punct", "{")
      ? this.parseBlock()
      : { type: "block", statements: [this.parseDeclOrStatement()].filter(Boolean) as StatementNode[] };
    return { type: "while", condition, statements: body.statements, source: kw.source };
  }

  private parseDoWhile(): DoWhileNode {
    const kw = this.expect("keyword", "DO");
    const body = this.is("punct", "{")
      ? this.parseBlock()
      : { type: "block", statements: [this.parseDeclOrStatement()].filter(Boolean) as StatementNode[] };
    this.expect("keyword", "WHILE");
    this.expect("punct", "(");
    const condition = this.parseExpression(0);
    this.expect("punct", ")");
    this.expect("punct", ";");
    return { type: "do", condition, statements: body.statements, source: kw.source };
  }

  private parseFor(): ForNode {
    const kw = this.expect("keyword", "FOR");
    this.expect("punct", "(");

    // initializer can be decl or expression or empty
    let initializer: ForNode["initializer"] = null;
    if (!this.is("punct", ";")) {
      // try decl form
      const isConst = this.is("keyword", "CONST");
      if (isConst) this.next();
      const dtype = this.tryParseDataType();
      if (dtype) {
        const nameTok = this.expect("name");
        initializer = this.finishVariableDecl(isConst, dtype, nameTok.value, nameTok);
      } else {
        initializer = this.parseExpression(0);
        this.expect("punct", ";");
        if (initializer && (initializer as VariableReferenceNode).type === "variable_reference") {
          (initializer as VariableReferenceNode).terminated = true;
        }
      }
    } else {
      this.expect("punct", ";");
    }

    // condition
    let condition: ForNode["condition"] = null;
    if (!this.is("punct", ";")) condition = this.parseExpression(0);
    this.expect("punct", ";");

    // incrementor
    let incrementor: ForNode["incrementor"] = null;
    if (!this.is("punct", ")")) incrementor = this.parseExpression(0);
    this.expect("punct", ")");

    const body = this.is("punct", "{")
      ? this.parseBlock()
      : { type: "block", statements: [this.parseDeclOrStatement()].filter(Boolean) as StatementNode[] };
    return { type: "for", initializer, condition, incrementor, statements: body.statements, source: kw.source };
  }

  private parseSwitch(): SwitchNode {
    const kw = this.expect("keyword", "SWITCH");
    this.expect("punct", "(");
    const condition = this.parseExpression(0);
    // Skip comments if ignoreComments is enabled
    if (this.ignoreComments) {
      this.skipComments();
    }
    this.expect("punct", ")");
    this.expect("punct", "{");

    const cases: CaseNode[] = [];
    let def: DefaultNode | null = null;
    let defaultIndex: number | undefined;
    let extraDefaults = 0;

    while (!this.is("punct", "}")) {
      if (this.ignoreComments) {
        this.skipComments();
      }
      if (this.is("punct", "}")) {
        break;
      }

      if (this.is("keyword", "CASE")) {
        const ckw = this.expect("keyword", "CASE");
        const caseValue = this.parseExpression(0);
        this.expect("punct", ":");

        const statements: StatementNode[] = [];
        while (true) {
          if (this.ignoreComments) {
            this.skipComments();
          }
          if (this.is("keyword", "CASE") || this.is("keyword", "DEFAULT") || this.is("punct", "}")) {
            break;
          }
          const st = this.parseDeclOrStatement();
          if (st) statements.push(st);
        }

        cases.push({ type: "case", value: caseValue, statements, source: ckw.source });
        continue;
      }

      if (this.is("keyword", "DEFAULT")) {
        const dkw = this.expect("keyword", "DEFAULT");
        this.expect("punct", ":");

        const statements: StatementNode[] = [];
        while (true) {
          if (this.ignoreComments) {
            this.skipComments();
          }
          if (this.is("keyword", "CASE") || this.is("punct", "}")) {
            break;
          }
          const st = this.parseDeclOrStatement();
          if (st) statements.push(st);
        }
        if (def) extraDefaults++;
        def = { type: "default", statements, source: dkw.source };
        defaultIndex = cases.length;
        continue;
      }

      // If we get here, recover by consuming one token.
      this.next();
    }

    this.expect("punct", "}");
    return { type: "switch", condition, cases, default: def, defaultIndex, source: kw.source, ...(extraDefaults ? { extraDefaults } : {}) } as SwitchNode;
  }

  private parseReturn(): ReturnNode {
    const kw = this.expect("keyword", "RETURN");
    if (this.is("punct", ";")) {
      this.next();
      return { type: "return", value: null, source: kw.source };
    }
    const value = this.parseExpression(0);
    this.expect("punct", ";");
    return { type: "return", value, source: kw.source };
  }

  private parseBreak(): BreakNode {
    const kw = this.expect("keyword", "BREAK");
    this.expect("punct", ";");
    return { type: "break", source: kw.source };
  }

  private parseContinue(): ContinueNode {
    const kw = this.expect("keyword", "CONTINUE");
    this.expect("punct", ";");
    return { type: "continue", source: kw.source };
  }

  // -------------------------
  // Data type parsing
  // -------------------------
  private tryParseDataType(): DataTypeNode | null {
    // Type keywords are accepted case-insensitively (K1 nwscript.nss uses INT, OBJECT_ID).
    // Identifiers like Vector (engine action) must remain names — see lexer exact keyword match.
    const typeFromKeyword = (kw: string, value: string, unary: number): DataTypeNode | null => {
      if (this.is("keyword", kw)) {
        this.next();
        return dt(value, unary);
      }
      return null;
    };

    // `struct Name` as a parameter or return type.
    if (this.is("keyword", "STRUCT")) {
      this.next();
      const nameTok = this.expectNameToken();
      return { type: "datatype", value: nameTok.value, unary: NWCompileDataTypes.struct, struct: nameTok.value };
    }

    const fromKw =
      typeFromKeyword("VOID", "void", NWCompileDataTypes.void) ||
      typeFromKeyword("INT", "int", NWCompileDataTypes.int) ||
      typeFromKeyword("FLOAT", "float", NWCompileDataTypes.float) ||
      typeFromKeyword("STRING", "string", NWCompileDataTypes.string) ||
      typeFromKeyword("OBJECT", "object", NWCompileDataTypes.object) ||
      typeFromKeyword("VECTOR", "vector", NWCompileDataTypes.vector) ||
      typeFromKeyword("ACTION", "action", NWCompileDataTypes.action);
    if (fromKw) return fromKw;

    if (this.is("name")) {
      const lower = this.tok.value.toLowerCase();
      switch (lower) {
        case "void": this.next(); return dt("void", NWCompileDataTypes.void);
        case "int": this.next(); return dt("int", NWCompileDataTypes.int);
        case "float": this.next(); return dt("float", NWCompileDataTypes.float);
        case "string": this.next(); return dt("string", NWCompileDataTypes.string);
        case "object":
        case "object_id": this.next(); return dt("object", NWCompileDataTypes.object);
        case "vector": this.next(); return dt("vector", NWCompileDataTypes.vector);
        case "action": this.next(); return dt("action", NWCompileDataTypes.action);
        default: {
          const unary = this.engineTypesByLower.get(lower);
          if (unary !== undefined) {
            const v = this.tok.value;
            this.next();
            return { type: "datatype", value: v.toLowerCase(), unary, engine_type: true };
          }
        }
      }
    }

    return null;
  }

  private mustParseDataType(): DataTypeNode {
    const d = this.tryParseDataType();
    if (!d) {
      throw new NWScriptASTBuilderError(
        `Parse error: expected datatype @ ${this.tok.source.first_line}:${this.tok.source.first_column}`,
        this.tok
      );
    }
    return d;
  }

  // -------------------------
  // Expression parsing (Pratt)
  // -------------------------
  private lbp(op: string): number {
    switch (op) {
      case "=":
      case "+=":
      case "-=":
      case "*=":
      case "/=":
      case "%=":
      case "|=":
      case "&=":
      case "^=":
      case "<<=":
      case ">>=":
      case ">>>=":
        return 10;

      case "?": return 15;

      case "||": return 20;
      case "&&": return 30;

      case "|": return 40;
      case "^": return 50;
      case "&": return 60;

      case "==":
      case "!=": return 70;

      case "<":
      case ">":
      case "<=":
      case ">=": return 80;

      case "<<":
      case ">>":
      case ">>>": return 90;

      case "+":
      case "-": return 100;

      case "*":
      case "/":
      case "%": return 110;

      case "++":
      case "--": return 120;

      case ".": return 140;

      default: return 0;
    }
  }

  private parseExpression(rbp: number): ExpressionNode {
    // Skip comments if ignoreComments is enabled before starting expression parsing
    if (this.ignoreComments) {
      this.skipComments();
    }
    
    let left = this.nud();

    while (true) {
      // Skip comments if ignoreComments is enabled
      if (this.ignoreComments) {
        this.skipComments();
      }
      
      // postfix call / index handled in led as well
      if (this.is("punct", "(") || this.is("punct", "[")) {
        left = this.ledPostfix(left);
        continue;
      }

      if (!this.is("op") && !this.is("punct", ".") && !this.is("punct", "?")) break;

      const op = this.is("punct", ".") ? "." : this.is("punct", "?") ? "?" : this.tok.value;
      const lbp = this.lbp(op);
      if (lbp <= rbp) break;

      // consume operator
      const opTok = this.tok;
      this.next();
      
      // Skip comments if ignoreComments is enabled (comments can appear after operators)
      if (this.ignoreComments) {
        this.skipComments();
      }

      left = this.led(left, op, opTok);
    }

    return left;
  }

  private nud(): ExpressionNode {
    // Skip comments if ignoreComments is enabled (safety check)
    if (this.ignoreComments) {
      this.skipComments();
    }
    
    // prefix ops
    if (this.is("op", "++")) {
      const t = this.tok; this.next();
      const v = this.parseExpression(120);
      return { type: "inc", value: v, postfix: false, source: t.source };
    }
    if (this.is("op", "--")) {
      const t = this.tok; this.next();
      const v = this.parseExpression(120);
      return { type: "dec", value: v, postfix: false, source: t.source };
    }
    if (this.is("op", "!")) {
      const t = this.tok; this.next();
      const v = this.parseExpression(120);
      return { type: "not", value: v, source: t.source };
    }
    if (this.is("op", "~")) {
      const t = this.tok; this.next();
      const v = this.parseExpression(120);
      return { type: "comp", value: v, source: t.source };
    }
    if (this.is("op", "-")) {
      const t = this.tok; this.next();
      const v = this.parseExpression(120);
      return { type: "neg", value: v, source: t.source };
    }

    // literals
    if (this.is("int")) {
      const t = this.expect("int");
      return { type: "literal", datatype: dt("int", NWCompileDataTypes.int), value: parseInt(t.value, 10), source: t.source };
    }
    if (this.is("float")) {
      const t = this.expect("float");
      return { type: "literal", datatype: dt("float", NWCompileDataTypes.float), value: parseFloat(t.value), text: t.value, source: t.source };
    }
    if (this.is("hex")) {
      const t = this.expect("hex");
      return { type: "literal", datatype: dt("int", NWCompileDataTypes.int), value: parseInt(t.value, 16), source: t.source };
    }
    if (this.is("string")) {
      const t = this.expect("string");
      return { type: "literal", datatype: dt("string", NWCompileDataTypes.string), value: t.value, source: t.source };
    }
    if (this.is("keyword", "TRUE")) {
      const t = this.tok; this.next();
      return { type: "literal", datatype: dt("int", NWCompileDataTypes.int), value: 1, source: t.source, originalText: "TRUE" };
    }
    if (this.is("keyword", "FALSE")) {
      const t = this.tok; this.next();
      return { type: "literal", datatype: dt("int", NWCompileDataTypes.int), value: 0, source: t.source, originalText: "FALSE" };
    }
    if (this.is("keyword", "NULL")) {
      const t = this.tok; this.next();
      return { type: "literal", datatype: dt("object", NWCompileDataTypes.object), value: 0, source: t.source, originalText: "NULL" };
    }
    if (this.is("keyword", "OBJECT_SELF")) {
      const t = this.tok; this.next();
      return { type: "literal", datatype: dt("object", NWCompileDataTypes.object), value: 0, source: t.source, originalText: "OBJECT_SELF" };
    }
    if (this.is("keyword", "OBJECT_INVALID")) {
      const t = this.tok; this.next();
      return { type: "literal", datatype: dt("object", NWCompileDataTypes.object), value: 1, source: t.source, originalText: "OBJECT_INVALID" };
    }

    // parens
    if (this.is("punct", "(")) {
      this.next();
      const e = this.parseExpression(0);
      // Skip comments if ignoreComments is enabled
      if (this.ignoreComments) {
        this.skipComments();
      }
      this.expect("punct", ")");
      return e;
    }

    // array literal (non-standard NWScript, but tolerate for decompiled/legacy input): [a, b, c]
    if (this.is("punct", "[")) {
      const openTok = this.tok;
      this.next(); // consume '['
      const elements: any[] = [];
      if (!this.is("punct", "]")) {
        while (true) {
          elements.push(this.parseExpression(0));
          if (this.is("punct", ",")) { this.next(); continue; }
          break;
        }
      }
      this.expect("punct", "]");
      return { type: "array_literal", elements, source: openTok.source };
    }

    // name: variable ref or function call (postfix handles call)
    if (this.is("name")) {
      const t = this.expect("name");
      return { type: "variable_reference", name: t.value, source: t.source };
    }

    // BioWare `Vector(x, y, z)`: the constructor shares a name with the `vector` type keyword.
    // The lexer already emits a name token when `(` follows immediately, but comments between
    // the identifier and `(` still arrive here as keyword VECTOR.
    if (this.is("keyword", "VECTOR")) {
      const t = this.tok;
      this.next();
      return { type: "variable_reference", name: "Vector", source: t.source };
    }

    // If we encounter a comment and ignoreComments is enabled, this shouldn't happen
    // (comments should be skipped before nud is called), but handle it gracefully
    if (this.ignoreComments && this.is("comment")) {
      throw new NWScriptASTBuilderError(
        `Parse error: comment encountered in expression (should have been skipped) @ ${this.tok.source.first_line}:${this.tok.source.first_column}`,
        this.tok
      );
    }

    throw new NWScriptASTBuilderError(
      `Parse error: unexpected token ${this.tok.type}:${this.tok.value} @ ${this.tok.source.first_line}:${this.tok.source.first_column}`,
      this.tok
    );
  }

  private ledPostfix(left: ExpressionNode): ExpressionNode {
    // function call: <name>(args)
    if (this.is("punct", "(")) {
      this.expect("punct", "(");
      const args: any[] = [];
      if (!this.is("punct", ")")) {
        while (true) {
          args.push(this.parseExpression(0));
          // Skip comments if ignoreComments is enabled
          if (this.ignoreComments) {
            this.skipComments();
          }
          if (this.is("punct", ",")) { this.next(); continue; }
          break;
        }
      }
      // Skip comments if ignoreComments is enabled
      if (this.ignoreComments) {
        this.skipComments();
      }
      this.expect("punct", ")");

      // If left is a variable_reference, treat it as function_call by name.
      if (left?.type === "variable_reference") {
        return {
          type: "function_call",
          name: left.name,
          arguments: args,
          source: left.source,
        };
      }

      // otherwise: call expression (not really used in NWScript, but keep a node)
      return { type: "call", callee: left, arguments: args, source: left.source };
    }

    // index: left[expr] (rare in NWScript, but keep)
    if (this.is("punct", "[")) {
      this.expect("punct", "[");
      const idx = this.parseExpression(0);
      // Skip comments if ignoreComments is enabled
      if (this.ignoreComments) {
        this.skipComments();
      }
      this.expect("punct", "]");
      return { type: "index", left, index: idx, source: left.source };
    }

    return left;
  }

  private led(left: ExpressionNode, op: string, opTok: Token): ExpressionNode {
    // member: left.name
    if (op === ".") {
      const propTok = this.expect("name");
      return { type: "property", left, name: propTok.value, source: opTok.source };
    }

    // `condition ? whenTrue : whenFalse` (right associative, binds looser than `||`)
    if (op === "?") {
      const whenTrue = this.parseExpression(0);
      if (this.ignoreComments) this.skipComments();
      this.expect("punct", ":");
      const whenFalse = this.parseExpression(this.lbp(op) - 1);
      return { type: "conditional", condition: left, whenTrue, whenFalse, source: opTok.source };
    }

    // assignment (right associative). `a op= b` becomes `a = a op b`, which is how it compiles.
    if (op.endsWith("=") && op !== "==" && op !== "!=" && op !== "<=" && op !== ">=") {
      const right = this.parseExpression(this.lbp(op) - 1);
      const compound = COMPOUND_ASSIGN[op];
      if (compound) {
        const value = { type: compound.type, left: cloneNode(left), right, operator: { type: "operator", value: compound.operator }, source: opTok.source } as ExpressionNode;
        return { type: "assign", left, right: value, operator: { type: "operator", value: "=" }, compound: op, source: opTok.source };
      }
      return { type: "assign", left, right, operator: { type: "operator", value: op }, source: opTok.source };
    }

    // postfix inc/dec
    if (op === "++") {
      return { type: "inc", value: left, postfix: true, source: opTok.source };
    }
    if (op === "--") {
      return { type: "dec", value: left, postfix: true, source: opTok.source };
    }

    // comparisons + logical
    if (op === "==" || op === "!=" || op === "<" || op === ">" || op === "<=" || op === ">=" || op === "&&" || op === "||") {
      const right = this.parseExpression(this.lbp(op));
      return {
        type: "compare",
        datatype: dt("int", NWCompileDataTypes.int),
        left,
        right,
        operator: { type: "operator", value: op },
        source: opTok.source,
      };
    }

    // arithmetic
    if (op === "+" || op === "-" || op === "*" || op === "/" || op === "%") {
      const right = this.parseExpression(this.lbp(op));
      const type = op === "+" ? "add" : op === "-" ? "sub" : op === "*" ? "mul" : op === "/" ? "div" : "mod";
      return { type, left, right, operator: { type: "operator", value: op }, source: opTok.source };
    }

    if (op === "|") {
      const right = this.parseExpression(this.lbp(op));
      return { type: "incor", left, right, operator: { type: "operator", value: op }, source: opTok.source };
    }
    if (op === "^") {
      const right = this.parseExpression(this.lbp(op));
      return { type: "xor", left, right, operator: { type: "operator", value: op }, source: opTok.source };
    }
    if (op === "&") {
      const right = this.parseExpression(this.lbp(op));
      return { type: "booland", left, right, operator: { type: "operator", value: op }, source: opTok.source };
    }

    // shifts are not wired into your compiler yet; still emit a node so the AST is faithful
    if (op === "<<" || op === ">>" || op === ">>>") {
      const right = this.parseExpression(this.lbp(op));
      return { type: "shift", left, right, operator: { type: "operator", value: op }, source: opTok.source };
    }

    // fallback
    const right = this.parseExpression(this.lbp(op));
    return { type: "binary", left, right, operator: { type: "operator", value: op }, source: opTok.source };
  }
}