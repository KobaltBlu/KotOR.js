import { NWScriptASTBuilder } from "@core/nwscript/compiler/NWScriptASTBuilder";
import { ArgumentNode, ArrayLiteralNode, AssignNode, BinaryOpNode, BlockNode, BreakNode, CallNode, CaseNode, CompareNode, ContinueNode, DataTypeNode, DefaultNode, DoWhileNode, ElseIfNode, ElseNode, ExpressionNode, ForNode, FunctionCallNode, FunctionNode, IfNode, IncDecNode, IndexNode, LiteralNode, ProgramNode, ReturnNode, SourceInfo, StructNode, StructPropertyNode, SwitchNode, UnaryNode, VariableListNode, VariableNode, VariableReferenceNode, WhileNode } from "@core/nwscript/compiler/ASTTypes";
import {
  DEFAULT_NWSCRIPT_COMPILE_TARGET,
  getNWScriptCompilerQuirks,
  normalizeNWScriptCompileTarget,
  type NWScriptCompileTarget,
} from "@core/nwscript/compiler/NWScriptCompileTarget";
import { SemanticProgramNode, SemanticVariableNode, SemanticStructPropertyNode, SemanticStructNode, SemanticArgumentNode, SemanticFunctionNode, SemanticStatementNode, SemanticBlockNode, SemanticFunctionCallNode, SemanticExpressionNode, SemanticPropertyNode, SemanticVariableReferenceNode, SemanticVariableListNode, SemanticLiteralNode, SemanticArrayLiteralNode, SemanticReturnNode, SemanticIfNode, SemanticElseIfNode, SemanticElseNode, SemanticWhileNode, SemanticDoWhileNode, SemanticForNode, SemanticSwitchNode, SemanticCaseNode, SemanticDefaultNode, SemanticBreakNode, SemanticContinueNode, SemanticCompareNode, SemanticAssignNode, SemanticBinaryNode, SemanticUnaryNode, SemanticIncDecNode, SemanticDataType, EngineActionRef } from "@core/nwscript/compiler/ASTSemanticTypes";

const NWEngineTypeUnaryTypeOffset = 0x10;
const NWEngineTypeBinaryTypeOffset = 0x30;

/** `v.x`, `v.y`, `v.z` on a vector: a float at a fixed offset, addressed like a struct field. */
const VECTOR_COMPONENTS = ['x', 'y', 'z'];
function getVectorComponent(name: string): SemanticStructPropertyNode | undefined {
  const index = VECTOR_COMPONENTS.indexOf(name);
  if(index < 0) return undefined;
  return {
    type: 'property',
    name,
    datatype: { type: 'datatype', value: 'float', unary: 0x04 },
    offsetPointer: index * 4,
  } as unknown as SemanticStructPropertyNode;
}

const NWCompileDataTypes: any = {
  I: 0x03,
  F: 0x04,
  S: 0x05,
  O: 0x06,
  STRUCT: 0x12,

  II: 0x20,
  FF: 0x21,
  OO: 0x22,
  SS: 0x23,
  TT: 0x24,
  IF: 0x25,
  FI: 0x26,

  VV: 0x3A,
  VF: 0x3B,
  FV: 0x3C,
};

interface ParserError {
  type: 'compile' | 'parse';
  message: string;
  statement: any;
  offender: any;
}

export type EngineType = {
  index: number;
  datatype: DataTypeNode;
  is_engine_type: boolean;
  name: string;
  value: any;
};

export type EngineAction = {
  index: number;
  returntype: DataTypeNode;
  is_engine_action: boolean;
  name: string;
  arguments: ArgumentNode[];
  comment: string;
  source: SourceInfo;
  type: string;
};

/** What getVariableByName returns, seen through the optional fields the checks read. */
type NamedRef = NonNullable<ReturnType<NWScriptParser['getVariableByName']>> & {
  datatype?: SemanticDataType;
  struct_reference?: SemanticStructNode | SemanticVariableNode;
  is_global?: boolean;
};

export type EngineConstant = {
  index: number;
  datatype: DataTypeNode;
  is_const: boolean;
  is_engine_constant: boolean;
  name: string;
  value: ExpressionNode | null;
  source: SourceInfo;
  type: string;
};

export class NWScriptParser {
  regex_define = /#define[\s+]?([A-Za-z_][A-Za-z0-9_]+)\s+((?:[1-9](?:[0-9]+)?)|(?:[A-Za-z_][A-Za-z0-9_]+))/g;

  engine_types: EngineType[] = [];
  engine_constants: EngineConstant[] = [];
  engine_actions: EngineAction[] = [];

  errors: ParserError[] = [];
  script: string;

  nwscript_source: string;

  scopes: NWScriptScope[] = [];
  ast: ProgramNode;
  program: SemanticProgramNode;
  scope: NWScriptScope;

  callIndex = 0;

  /** Loops and switches around the statement being parsed, for `break` and `continue`. */
  private loopDepth = 0;
  private switchDepth = 0;

  /** Compile target this parser analyses for (see {@link NWScriptCompileTarget}). */
  private _target: NWScriptCompileTarget = DEFAULT_NWSCRIPT_COMPILE_TARGET;

  get target(): NWScriptCompileTarget {
    return this._target;
  }

  set target(value: NWScriptCompileTarget) {
    this._target = normalizeNWScriptCompileTarget(value);
  }

  constructor(nwscript?: string, script?: string) {
    if (nwscript) {
      this.nwscript_source = nwscript;
      this.initializeNWScript();
    }

    if (script) {
      this.script = script;
      this.parseScript();
    }
  }

  clone() {
    const _parser = new NWScriptParser();
    _parser.engine_types = this.engine_types;
    _parser.engine_constants = this.engine_constants;
    _parser.engine_actions = this.engine_actions;
    _parser.nwscript_source = this.nwscript_source;
    _parser.target = this.target;
    return _parser;
  }

  private buildEngineTypeTableFromNWScript(): void {
    this.engine_types = [];

    const define_matches = Array.from(this.nwscript_source.matchAll(this.regex_define));
    let engine_type_index = 0;

    for (const define of define_matches) {
      if (define[1].indexOf("ENGINE_STRUCTURE_") === 0) {
        const engine_type = define[2];
        const lower = engine_type.toLowerCase();
        const upper = engine_type.toUpperCase();

        NWCompileDataTypes[upper] = NWEngineTypeUnaryTypeOffset + engine_type_index;
        NWCompileDataTypes[upper + upper] = NWEngineTypeBinaryTypeOffset + engine_type_index;

        this.engine_types.push({
          index: this.engine_types.length,
          datatype: { type: "datatype", unary: NWCompileDataTypes[upper], value: lower },
          is_engine_type: true,
          name: lower,
          value: null,
        });

        engine_type_index++;
      }
    }
  }

  postProcessFunctionDefinition(statement: FunctionNode): FunctionNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'function'){
      this.throwError("Invalid function node", statement, statement);
    }
    for(let j = 0; j < statement.arguments.length; j++){
      const arg = statement.arguments[j];
      if(arg.type == 'argument' && arg.value?.type == 'neg'){
        const negNode = arg.value as UnaryNode;
        if(!negNode || negNode.type != 'neg') continue;

        const literalNode = negNode.value as LiteralNode;
        if(!literalNode || literalNode.type != 'literal' && typeof literalNode.value !== 'undefined') continue;

        //negate the value
        literalNode.value = -literalNode.value;
        statement.arguments[j].value = literalNode;
      }
    }
    return statement;
  }

  initializeNWScript() {
    if (!this.nwscript_source) return;

    this.buildEngineTypeTableFromNWScript();

    // Parse nwscript.nss itself using the handwritten parser
    const hp = new NWScriptASTBuilder(this.nwscript_source, {
      engineTypes: this.engine_types.map((t) => ({ name: t.name, unary: t.datatype.unary })),
    });

    const ast_nwscript = hp.parseAST();

    // Extract actions/constants the same way your old code did
    this.engine_actions = [];
    this.engine_constants = [];

    const statement_count = ast_nwscript.statements.length;
    for (let i = 0; i < statement_count; i++) {
      const statement = ast_nwscript.statements[i];

      if (statement.type === "function") {
        // Extract comment block preceding this function
        let comment = '';
        if (statement.source && statement.source.first_line > 1) {
          const lines = this.nwscript_source.split('\n');
          const funcLine = statement.source.first_line - 1; // Convert to 0-based index
          
          // Look backwards for comment blocks
          let commentLines: string[] = [];
          let inBlockComment = false;
          
          for (let i = funcLine - 1; i >= 0; i--) {
            const line = lines[i];
            const trimmed = line.trim();
            
            if (trimmed === '') {
              if (commentLines.length > 0 && !inBlockComment) {
                break; // Stop at blank line if we found comments (unless in block comment)
              }
              if (inBlockComment) {
                commentLines.unshift(''); // Preserve blank lines in block comments
              }
              continue;
            }
            
            // Check for block comment end */
            if (trimmed.includes('*/') && !trimmed.includes('/*')) {
              inBlockComment = true;
              const endMatch = trimmed.match(/\*\/(.*)/);
              if (endMatch && endMatch[1].trim()) {
                // Comment continues after */, stop here
                break;
              }
              // Continue collecting until we find /*
              continue;
            }
            
            // Check for block comment start /*
            if (trimmed.includes('/*')) {
              const startMatch = trimmed.match(/\/\*(.*?)(\*\/)?/);
              if (startMatch) {
                if (startMatch[2]) {
                  // Single line block comment /*... */
                  commentLines.unshift(startMatch[1].trim());
                  inBlockComment = false;
                } else {
                  // Multi-line block comment start
                  inBlockComment = false; // We found the start, so we're done
                  if (startMatch[1].trim()) {
                    commentLines.unshift(startMatch[1].trim());
                  }
                  break;
                }
              }
              continue;
            }
            
            // If we're in a block comment, collect the line
            if (inBlockComment) {
              commentLines.unshift(trimmed);
              continue;
            }
            
            // Handle single-line comments
            if (trimmed.startsWith('//')) {
              commentLines.unshift(trimmed.replace(/^\/\/\s*/, ''));
              continue;
            }
            
            // Stop at non-comment code
            break;
          }
          
          comment = commentLines.join('\n').trim();
        }
        
        this.engine_actions.push({
          index: this.engine_actions.length,
          returntype: statement.returntype,
          is_engine_action: true,
          name: statement.name,
          arguments: statement.arguments,
          comment: comment,
          source: statement.source,
          type: statement.type,
        });
        for(let i = 0; i < this.engine_actions.length; i++){
          // Engine actions are checked like function headers.
          this.postProcessFunctionDefinition(this.engine_actions[i] as unknown as FunctionNode);
        }
      } else if (statement.type === "variable" || statement.type === "variableList") {
        if (statement.type === "variableList") {
          this.engine_constants.push({
            index: this.engine_constants.length,
            datatype: statement.datatype,
            is_const: true,
            is_engine_constant: true,
            name: statement.names[0].name,
            value: statement.value,
            source: statement.names[0].source,
            type: statement.type,
          });
        } else {
          this.engine_constants.push({
            index: this.engine_constants.length,
            datatype: statement.datatype,
            is_const: true,
            is_engine_constant: true,
            name: statement.name,
            value: statement.value,
            source: statement.source,
            type: statement.type,
          });
        }
      }
    }

    // A constant defined as another constant (`int PLAYER_CHAR_NOT_PC = FALSE;`) takes that
    // constant's value, so it compiles to the same literal.
    for(const constant of this.engine_constants){
      let value: any = constant.value;
      for(let depth = 0; depth < 8 && value && typeof value == 'object' && value.type == 'variable_reference'; depth++){
        const name = typeof value.name == 'object' ? value.name?.value : value.name;
        value = this.engine_constants.find( c => c.name == name )?.value;
      }
      if(value !== undefined && value !== constant.value) constant.value = value;
    }

    console.log(` `);
    console.log(` `);
    console.log(` `);
    console.log(`Found (${this.engine_constants.length}) Engine Constants`);
    console.log(`Found (${this.engine_actions.length}) Engine Actions`);
  }

  parseAST(script: string): ProgramNode | undefined {
    try{
      const quirks = getNWScriptCompilerQuirks(this.target);
      const hp = new NWScriptASTBuilder(script, {
        engineTypes: this.engine_types.map((t) => ({ name: t.name, unary: t.datatype.unary })),
        lexer: {
          onlyNewlineEscape: quirks.onlyNewlineEscape,
          skipUnknownCharacters: quirks.skipUnknownCharacters,
          breakMatchesPrefix: quirks.breakMatchesPrefix,
          retailKeywordsOnly: quirks.retailKeywordsOnly,
        },
      });
      return hp.parseAST();
    }catch(e: any){
      console.log(e);
      // Normalize hand-parser errors into parser error objects for the editor console
      this.errors.push({
        type: (e && e.type) ? e.type : 'parse',
        message: e?.message || 'Parse error',
        statement: e?.statement,
        offender: e?.offender,
      });
    }
    return undefined;
  }

  semanticAnalysisPass(program: ProgramNode): SemanticProgramNode {
    try {
      this.program = this.parseProgramNode(program) as SemanticProgramNode;
      return this.program;
    } catch (e: any) {
      console.error('Semantic analysis failed:', e);
      // Create a minimal program structure to prevent null reference errors
      if (!this.program) {
        this.program = {
          functions: [],
          structs: [],
          scope: { variables: [], functions: [], structs: [] } as any,
          parsed: false
        } as any;
      }
      return this.program;
    }
  }

  parseScript(script?: string) {
    //reset the parser
    this.errors = [];

    try {
      const ast = this.parseAST(script || '');
      if(!ast){
        console.error('Lexer/Parser Failed to parse script');
        this.logParseErrors();
        // Ensure program exists even on parse failure
        if (!this.program) {
          this.program = {
            functions: [],
            structs: [],
            scope: { variables: [], functions: [], structs: [] } as any,
            parsed: false
          } as any;
        }
        return;
      }

      this.ast = ast;

      this.semanticAnalysisPass(ast);
      this.logParseErrors();
    } catch (e: any) {
      console.error('Parse script error:', e);
      // Ensure program exists even on exception
      if (!this.program) {
        this.program = {
          functions: [],
          structs: [],
          scope: { variables: [], functions: [], structs: [] } as any,
          parsed: false
        } as any;
      }
      // Add error to errors array
      this.errors.push({
        type: 'parse',
        message: e?.message || 'Parse error',
        statement: e?.statement,
        offender: e?.offender,
      });
    }
    if (this.program) {
      this.program.compileTarget = this.target;
    }
  }

  logParseErrors(){
    if (!this.program) {
      // Ensure program exists before accessing it
      this.program = {
        functions: [],
        structs: [],
        scope: { variables: [], functions: [], structs: [] } as any,
        parsed: false
      } as any;
    }
    if (!this.errors.length) {
      this.program.parsed = true;
      console.log(`Script parsed without errors`);
    } else {
      this.program.parsed = false;
      console.log(`Script parsed with errors (${this.errors.length})`);
      for (let i = 0; i < this.errors.length; i++) {
        console.log("Error", this.errors[i]);
      }
    }
  }

  isDataType( dataType?: any, value = '' ){
    return (dataType && typeof dataType == 'object' && dataType.value == value);
  }

  getActionByName( name = '' ){
    return this.engine_actions.find( a => a.name == name );
  }

  getFunctionByName( name = '' ){
    return this.program.functions.find( (a:any) => a.name == name );
  }

  getStructByName( name = '' ){
    return this.program.structs.find( (a:any) => a.name == name );
  }

  getVariableByName( name: any = '' ): SemanticVariableNode | SemanticStructPropertyNode | SemanticStructNode | SemanticArgumentNode | undefined {
    if(name && typeof name == 'object' && typeof name.value == 'string') name = name.value;
    if(!name || (typeof name === 'object')) return undefined;

    // Engine constants are always global.
    const engineConst = this.engine_constants.find( v => v.name == name);
    if(engineConst) return engineConst as any;

    // Limit lookup to the global scope plus the active function scope (and its child blocks),
    // ignoring variables from callers or previously processed sibling scopes.
    const scopes: NWScriptScope[] = this.scopes ?? [];
    if(!scopes.length) return undefined;

    // Find the most-recent function/global scope boundary in the active stack.
    let fnStartIdx = 0; // default to global scope
    for(let i = scopes.length - 1; i >= 0; i--){
      const sc = scopes[i];
      if(sc?.is_global || typeof sc?.returntype !== 'undefined'){
        fnStartIdx = i;
        break;
      }
    }

    const allowedScopes: NWScriptScope[] = [];
    // Always consider the global scope first in the outer chain (scopes[0] should be global).
    if(scopes[0]) allowedScopes.push(scopes[0]);
    for(let i = fnStartIdx; i < scopes.length; i++){
      const sc = scopes[i];
      if(sc && allowedScopes.indexOf(sc) === -1){
        allowedScopes.push(sc);
      }
    }

    // Search from innermost to outermost within the allowed set.
    for(let i = allowedScopes.length - 1; i >= 0; i--){
      const scope = allowedScopes[i];
      const variable = scope.getVariable(name);
      if(variable) return variable;
    }

    return undefined;
  }

  getStatementName( name: any = '' ){
    if(name && typeof name == 'object' && typeof name.value == 'string') name = name.value;
    return name;
  }

  isNameInUse( name = '' ){
    //Has this name already been used by a engine action
    const isEngineActionName = this.getActionByName(name);

    //Has this name already been used by a processed script function
    const isScriptFunctionNameInUse = this.getFunctionByName(name);

    //Has this name already been used by a processed script struct
    const isScriptStructNameInUse = this.getStructByName(name);

    //Has this name already been declared in the current scope. A declaration in an inner block may
    //shadow one from an enclosing block or the globals, as the original compiler allows
    //(e.g. k_hjol_userdef01 redeclares `object oPC` inside an else-if body).
    const isScriptVariableNameInUse = this.scope?.getVariable(name);
    //It appears that in the original compiler, local variables declarations are allowed to reuse the same name as an argument.
    //
    //example: k_inc_generic line# 5014
    //5011: talent GN_GetTargetedForcePower(int nDroid = FALSE)
    //5012: {
    //5013: talent tUse;
    //5014: int nChoke, nAfflict, nPlague, nPush, nWind, nLightning, nKill, nHorror, nWound, nStasis, nDroid, nKnock, nHowl, nCnt;
    const isScriptArgumentNameInUse = isScriptVariableNameInUse?.type == 'argument';

    return isEngineActionName || isScriptFunctionNameInUse || isScriptStructNameInUse || (isScriptVariableNameInUse && !isScriptArgumentNameInUse);
  }

  /** Three literal floats in `[ … ]` are a vector initializer. */
  private isTripleFloatLiteralArrayLiteral( value: any ): boolean {
    if(!value || value.type !== 'array_literal' || !Array.isArray(value.elements)) return false;
    if(value.elements.length !== 3) return false;
    return value.elements.every((el: any) => el?.type === 'literal' && el.datatype?.value === 'float');
  }

  getValueDataType( value: any ): any {
    try{
      if(value && typeof value == 'object'){
        if(value.type == 'literal') return value.datatype?.value;
        if(value.type == 'array_literal' && this.isTripleFloatLiteralArrayLiteral(value))
          return 'vector';
        if(value.type == 'property') return value.property_reference?.datatype?.value;
        if(value.type == 'variable') { 
          return value.datatype?.value || value?.variable_reference?.datatype?.value;
        }
        if(value.type == 'assign') return this.getValueDataType(value.right);
        if(value.type == 'variable_reference') {
          return value.datatype?.value || value?.variable_reference?.datatype?.value;
        }
        if(value.type == 'argument') return value.datatype?.value;
        if(value.type == 'function_call') return value.function_reference?.returntype?.value;
        if(value.type == 'add') return value.datatype?.value || this.getValueDataType(value.left);
        if(value.type == 'sub') return value.datatype?.value || this.getValueDataType(value.left);
        if(value.type == 'mul') return value.datatype?.value || this.getValueDataType(value.left);
        if(value.type == 'div') return value.datatype?.value || this.getValueDataType(value.left);
        if(value.type == 'mod') return value.datatype?.value || this.getValueDataType(value.left);
        if(value.type == 'xor') return value.datatype?.value || this.getValueDataType(value.left);
        if(value.type == 'incor') return value.datatype?.value || this.getValueDataType(value.left);
        if(value.type == 'booland') return value.datatype?.value || this.getValueDataType(value.left);
        if(value.type == 'shift') return value.datatype?.value || this.getValueDataType(value.left);
        if(value.type == 'compare') return value.datatype?.value;
        if(value.type == 'conditional') return value.datatype?.value;
        if(value.type == 'not') return this.getValueDataType(value.value);
        if(value.type == 'neg') return this.getValueDataType(value.value);
        if(value.type == 'comp') return this.getValueDataType(value.value);
        if(value.type == 'inc') return value.datatype?.value || this.getValueDataType(value.value);
        if(value.type == 'dec') return value.datatype?.value || this.getValueDataType(value.value);
      }
    }catch(e){
      return 'NULL'
    }
    return undefined;
  }

  getValueDataTypeUnary( value: any ): any{
    try{
      if(value && typeof value == 'object'){
        if(value.type == 'literal') return value.datatype?.unary;
        if(value.type == 'array_literal' && this.isTripleFloatLiteralArrayLiteral(value))
          return 0x07;
        if(value.type == 'property') return value.property_reference?.datatype?.unary;
        if(value.type == 'variable') { return value.datatype?.unary || value?.variable_reference?.datatype?.unary; }
        if(value.type == 'assign') return this.getValueDataTypeUnary(value.right);
        if(value.type == 'variable_reference') { return value.datatype?.unary || value?.variable_reference?.datatype?.unary; }
        if(value.type == 'argument') return value.datatype?.unary;
        if(value.type == 'function_call') return value.function_reference?.returntype?.unary;
        if(value.type == 'add') return value.datatype?.unary ?? this.getValueDataTypeUnary(value.left);
        if(value.type == 'sub') return value.datatype?.unary ?? this.getValueDataTypeUnary(value.left);
        if(value.type == 'mul') return value.datatype?.unary ?? this.getValueDataTypeUnary(value.left);
        if(value.type == 'div') return value.datatype?.unary ?? this.getValueDataTypeUnary(value.left);
        if(value.type == 'mod') return value.datatype?.unary ?? this.getValueDataTypeUnary(value.left);
        if(value.type == 'xor') return value.datatype?.unary ?? this.getValueDataTypeUnary(value.left);
        if(value.type == 'incor') return value.datatype?.unary ?? this.getValueDataTypeUnary(value.left);
        if(value.type == 'booland') return value.datatype?.unary ?? this.getValueDataTypeUnary(value.left);
        if(value.type == 'shift') return value.datatype?.unary ?? this.getValueDataTypeUnary(value.left);
        if(value.type == 'compare') return value.datatype?.unary;
        if(value.type == 'conditional') return value.datatype?.unary;
        if(value.type == 'not') return this.getValueDataTypeUnary(value.value);
        if(value.type == 'neg') return this.getValueDataTypeUnary(value.value);
        if(value.type == 'comp') return this.getValueDataTypeUnary(value.value);
        if(value.type == 'inc') return value.datatype?.unary ?? this.getValueDataTypeUnary(value.value);
        if(value.type == 'dec') return value.datatype?.unary ?? this.getValueDataTypeUnary(value.value);
      }
    }catch(e){
      return 'NULL'
    }
    return undefined;
  }

  /** Datatype node of a value, for checks that need more than its type name (struct name, engine flag). */
  getValueDataTypeNode( value: any ): any {
    if(!value || typeof value != 'object') return undefined;
    switch(value.type){
      case 'literal':
      case 'argument':
        return value.datatype;
      case 'property':
        return value.property_reference?.datatype;
      case 'variable':
      case 'variable_reference':
        return value.datatype || value.variable_reference?.datatype;
      case 'function_call':
        return value.function_reference?.returntype;
      case 'assign':
        return this.getValueDataTypeNode(value.right);
      case 'conditional':
        return value.datatype;
    }
    return undefined;
  }

  /** Struct name when the value is a script struct, else undefined (engine types are not structs). */
  getValueStructName( value: any ): string | undefined {
    const dt = this.getValueDataTypeNode(value);
    if(!dt || dt.engine_type) return undefined;
    if(typeof dt.struct == 'string' && dt.struct.length) return dt.struct;
    return undefined;
  }

  describeValueType( value: any ): string {
    const structName = this.getValueStructName(value);
    return structName ? `struct ${structName}` : String(this.getValueDataType(value));
  }

  /**
   * `==` / `!=` operand check: matching scalars, two vectors, two structs of the same struct type,
   * or two values of the same engine type. Structs share their unary code with an engine type, so
   * they are matched by name before the engine-type check.
   */
  isEqualityComparable( left: any, right: any ): boolean {
    const leftStruct = this.getValueStructName(left);
    const rightStruct = this.getValueStructName(right);
    if(leftStruct || rightStruct){
      return !!leftStruct && leftStruct === rightStruct;
    }
    const leftType = this.getValueDataType(left);
    const rightType = this.getValueDataType(right);
    if(leftType === rightType && ['int', 'float', 'object', 'string', 'vector'].includes(leftType)){
      return true;
    }
    const leftUnary = this.getValueDataTypeUnary(left);
    const rightUnary = this.getValueDataTypeUnary(right);
    return leftUnary === rightUnary && leftUnary >= 0x10 && leftUnary <= 0x1F;
  }

  /** Value of a case label checked by {@link isCaseLabel}, or undefined when it has none. */
  getCaseLabelValue( value: any ): number | undefined {
    let sign = 1;
    if(value?.type == 'neg'){ sign = -1; value = value.value; }
    let lit: any;
    if(value?.type == 'literal') lit = value;
    else if(value?.type == 'variable_reference'){
      const ref = value.variable_reference;
      lit = ref?.value?.type == 'literal' ? ref.value
        : ref?.value?.type == 'neg' && ref.value.value?.type == 'literal' ? { value: -ref.value.value.value } : undefined;
    }
    return typeof lit?.value == 'number' ? (sign * lit.value) | 0 : undefined;
  }

  /**
   * Whether every path through these statements returns. A statement list returns when any of
   * its statements does, a block when its contents do, and an if when it has an else and every
   * branch returns. Loops and switches never count, even `while(TRUE){ return 1; }`.
   */
  returnsOnAllPaths( statements: any[] ): boolean {
    return (statements || []).some( (s: any) => {
      if(!s || typeof s != 'object') return false;
      if(s.type == 'return') return true;
      if(s.type == 'block') return this.returnsOnAllPaths(s.statements);
      if(s.type == 'if'){
        if(!s.else) return false;
        return this.returnsOnAllPaths(s.statements)
          && (s.elseIfs || []).every( (e: any) => this.returnsOnAllPaths(e.statements) )
          && this.returnsOnAllPaths(s.else.statements);
      }
      return false;
    });
  }

  /** if / while / for / switch conditions must be ints. */
  requireIntCondition( what: string, statement: any, condition: any ): void {
    const type = this.getValueDataType(condition);
    if(type != 'int'){
      this.throwError(`The condition of ${what} must be an int, not [${this.describeValueType(condition)}]`, statement, condition);
    }
  }

  /**
   * A case label is an int literal or a named int constant (constants stand for their literal),
   * optionally negated.
   */
  isCaseLabel( value: any ): boolean {
    if(value?.type == 'neg') value = value.value;
    if(!value || typeof value != 'object') return false;
    if(value.type == 'literal') return value.datatype?.value == 'int';
    if(value.type == 'variable_reference'){
      const ref = value.variable_reference;
      if(!ref || ref.datatype?.value != 'int') return false;
      if(ref.is_engine_constant) return true;
      return !!ref.is_const && ref.value?.type == 'literal';
    }
    return false;
  }

  isValueLiteral( value: any = null ){
    if(typeof value == 'object' ){
      if(value.type == 'literal') return true;
    }
    return false;
  }
  
  beginScope(statement: any = undefined): NWScriptScope {
    this.scope = new NWScriptScope(this.program, statement);
    this.scopes.push(this.scope);
    return this.scope;
  }

  endScope(): void {
    this.scopes.pop()?.popped();
    this.scope = this.scopes[this.scopes.length - 1];
  }

  getCurrentScope(): any {
    return this.scope;
  }

  throwError( message: any, statement: any, offender: any ){
    this.errors.push({
      type: 'compile',
      message: message,
      statement: statement,
      offender: offender
    });
  }

  /**
   * Produce a JSON-safe snapshot of the parser state (no circular refs, no functions).
   */
  toJSON(){
    const snapshot = {
      ast: this.ast,
      errors: this.errors,
      engine_types: this.engine_types,
      engine_constants: this.engine_constants,
      engine_actions: this.engine_actions,
      program: this.program,
    };
    const seen = new WeakSet();
    const replacer = (_key: string, value: any) => {
      if(typeof value === 'function') return undefined;
      if(value && typeof value === 'object'){
        if(seen.has(value)) return undefined;
        seen.add(value);
      }
      return value;
    };
    return JSON.parse(JSON.stringify(snapshot, replacer));
  }

  parseProgramNode(program: ProgramNode ): SemanticProgramNode {
    this.callIndex = 0;
    const semanticNode = Object.assign({}, program) as SemanticProgramNode;
    this.program = semanticNode;
    semanticNode.basePointer = 0;
    semanticNode.stackPointer = 0;

    semanticNode.functions = [];
    semanticNode.structs = [];
    this.scopes = [];
    semanticNode.scope = this.beginScope();
    semanticNode.scope.is_global = true;
    const statements = program.statements.slice()

    //detect void main
    let main = statements.find( (s: any) => s.type == 'function' && s.name == 'main' && s.returntype && this.isDataType(s.returntype, 'void') );

    //detect int startingConditional
    const startingConditional = program.statements.find( (s: any) => s.type == 'function' && s.name == 'StartingConditional' && s.returntype && this.isDataType(s.returntype, 'int') );

    //detect the global function headers
    const global_functions_headers = statements.filter( (s: any) => s.type == 'function' && s.header_only && s.name != 'main' && s.name != 'StartingConditional' ) as FunctionNode[];

    //detect the global functions with header and body
    const global_functions = statements.filter( (s: any) => s.type == 'function' && !s.header_only && s.name != 'main' && s.name != 'StartingConditional' ) as FunctionNode[];
    for(let i = 0; i < global_functions.length; i++){
      //remove function from the program's statement list
      const function_header = global_functions_headers.find( (f:any) => f.name == global_functions[i].name );
      if(function_header){
        // The body is written against the definition's parameter names, which
        // may differ from the prototype's; only default values come from the
        // prototype, since they may be declared there alone.
        const definitionArgs = global_functions[i].arguments;
        const headerArgs = function_header.arguments;
        if(definitionArgs.length == headerArgs.length){
          global_functions[i].arguments = definitionArgs.map( (arg, idx) =>
            (arg.value == null && headerArgs[idx].value != null) ? { ...arg, value: headerArgs[idx].value } : arg
          );
        }else{
          global_functions[i].arguments = headerArgs;
        }
      }
      const fnDefn = this.postProcessFunctionDefinition(global_functions[i]) as FunctionNode & { declarationOrder?: number };
      fnDefn.declarationOrder = i;
      global_functions[i] = fnDefn;
    }
    this.program.functions = global_functions as SemanticFunctionNode[];

    //validate presence of void main and int StartingConditional
    if(main && startingConditional){
      this.throwError("You cannot have both `void main()` and `int StartingConditional()` declared in the same script", program, program);
    }else if(!main && !startingConditional){
      // The original compiler still compiles a file with no entry point (the shipped games carry
      // compiled include files): its globals are initialised and an empty `void main()` runs.
      main = this.parseAST('void main() {}')?.statements.find( (s: any) => s.type == 'function' ) as any;
    }

    //parse global statements
    this.program.statements = statements.filter( (s: any) => s.type != 'function' ).map( s => this.parseASTStatement(s) as SemanticStatementNode );

    this.program.basePointer = this.program.stackPointer;

    if(main){
      const mainNode = this.parseASTStatement(main) as SemanticFunctionNode;
      mainNode.called = true;
      semanticNode.main = mainNode;
    }else if(startingConditional){
      const startingConditionalNode = this.parseASTStatement(startingConditional) as SemanticFunctionNode;
      startingConditionalNode.called = true;
      semanticNode.startingConditional = startingConditionalNode;
    }
    return semanticNode;
  }

  parseArgumentNode( statement: ArgumentNode ): SemanticArgumentNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'argument'){
      this.throwError("Invalid argument node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticArgumentNode;
    if(!!statement.value && typeof statement.value == 'object'){
      semanticNode.value = this.parseASTStatement(statement.value);
    }
    return semanticNode;
  }

  parseFunctionNode( statement: FunctionNode ): SemanticFunctionNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'function'){
      this.throwError("Invalid function node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticFunctionNode;
    if(!semanticNode.defined || !this.isNameInUse(semanticNode.name)){
      const funcIdx = this.program.functions.findIndex( (f: any) => f.name == semanticNode.name );
      if(statement.name != 'main' && statement.name != 'StartingConditional'){
        this.program.functions[funcIdx] = semanticNode;
      }
      semanticNode.defined = true;
      this.beginScope(statement);

      let argStackOffset = 0;
      for(let i = 0; i < semanticNode.arguments.length; i++){
        argStackOffset += 4;//this.getDataTypeStackLength(object.arguments[i]);
        semanticNode.arguments[i] = this.parseASTStatement(semanticNode.arguments[i]);
        // this.scope.addVariable(object.arguments[i]);
        this.scope.addArgument(semanticNode.arguments[i]);
        semanticNode.arguments[i].stackPointer = argStackOffset;
      }

      // A function body can be parsed in the middle of another (a call to it), so save the depths.
      const outerLoopDepth = this.loopDepth, outerSwitchDepth = this.switchDepth;
      this.loopDepth = 0;
      this.switchDepth = 0;
      semanticNode.statements = semanticNode.statements.map( s => this.parseASTStatement(s) as SemanticStatementNode );
      this.loopDepth = outerLoopDepth;
      this.switchDepth = outerSwitchDepth;
      this.endScope();
      if(!statement.header_only && semanticNode.returntype?.value != 'void' && !this.returnsOnAllPaths(semanticNode.statements)){
        this.throwError(`Not all paths of [${semanticNode.name}] return a value`, statement, statement);
      }
    }else{
      this.throwError("this function name is already in use", statement, statement);
    }
    return semanticNode;
  }

  parseBlockNode( statement: BlockNode ): SemanticBlockNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'block'){
      this.throwError("Invalid block node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticBlockNode;
    this.beginScope();

    semanticNode.statements = statement.statements.map( s => this.parseASTStatement(s) as SemanticStatementNode );

    this.endScope();
    return semanticNode;
  }

  parseFunctionCallNode( statement: FunctionCallNode ): SemanticFunctionCallNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'function_call'){
      this.throwError("Invalid function call node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticFunctionCallNode;
    semanticNode.function_reference = undefined;
    const engineAction = this.getActionByName(semanticNode.name);
    if(engineAction){
      semanticNode.action_id = engineAction.index;
      semanticNode.function_reference = engineAction as unknown as EngineActionRef;
    }else{
      semanticNode.action_id = -1;
      const scriptFunction = this.getFunctionByName(semanticNode.name);
      if(scriptFunction){
        semanticNode.function_reference = scriptFunction;
      }else{
        this.throwError("Tried to call an undefined function", semanticNode, semanticNode);
      }
    }

    if(!semanticNode.function_reference){
      this.throwError(`Missing definition for function ${semanticNode.name}`, semanticNode, semanticNode);
      return semanticNode;
    }

    //walk arguments passed to the function
    const args = semanticNode.arguments;
    const ref_args = semanticNode.function_reference.arguments;
    // Arguments are pushed last to first, so walk them in that order: a function called in a later
    // argument is called (and laid out) before one called in an earlier argument.
    for(let i = args.length - 1; i >= 0; i--){
      if(args[i] && typeof args[i] == 'object') args[i] = this.parseASTStatement(args[i]) as SemanticExpressionNode;
    }
    for(let i = 0; i < ref_args.length; i++){
      let arg = args[i];
      const arg_ref = ref_args[i] as SemanticArgumentNode;

      //Check to see if an argument was not supplied and the function reference
      //has a default argument value to use in place of unsupplied arguments
      if(!arg && (typeof arg_ref.value !== 'undefined') ){
        //generate a default argument if one is not supplied
        arg = this.parseASTStatement(arg_ref);
        semanticNode.arguments.splice(i, 0, arg);
      }

      if(!arg){
        this.throwError(`Function call argument missing a value for ${arg_ref.datatype.value} ${arg_ref.name} and no default value is available`, semanticNode, arg);
        continue;
      }
      semanticNode.arguments[i] = this.parseASTStatement(arg) as SemanticExpressionNode;

      if(arg_ref && ( this.getValueDataType(arg_ref) != this.getValueDataType(arg) ) ){
        const argDataType = this.getValueDataType(arg);
        const argRefDataType = this.getValueDataType(arg_ref);
        
        if(arg_ref.datatype.value == 'action'){
          if(!(arg as { function_reference?: unknown }).function_reference){
            this.throwError(`Can't pass a function call to ${arg_ref.datatype.value} ${arg_ref.name}`, semanticNode, arg);
          }
        }else{
          const argTypeStr = argDataType !== undefined ? argDataType : 'unknown';
          this.throwError(`Can't pass a value with a datatype type of [${argTypeStr}] to ${arg_ref.datatype.value} ${arg_ref.name}`, semanticNode, arg);
        }
      }else if(!arg_ref){
        const argDataType = this.getValueDataType(arg);
        const argTypeStr = argDataType !== undefined ? argDataType : 'unknown';
        this.throwError(`Can't pass a value with a datatype type of [${argTypeStr}] to [no argument]`, semanticNode, arg);
      }
    }

    // Functions are laid out in the order of their first call. The arguments are evaluated before
    // the call that takes them, so a function called inside an argument comes first; a function's
    // own callees follow straight after it.
    const scriptFunction = semanticNode.action_id < 0 ? semanticNode.function_reference as SemanticFunctionNode : undefined;
    if(scriptFunction && !scriptFunction.called){
      scriptFunction.called = true;
      scriptFunction.callIndex = this.callIndex++;
      this.parseASTStatement(scriptFunction);
    }
    return semanticNode;
  }

  parseStructNode( statement: StructNode ): SemanticStructNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'struct'){
      this.throwError("Invalid struct node", statement, statement);
    }
    //If this is a variable declaration and the name is available
    if(this.isNameInUse(statement.name)){
      this.throwError("Struct name is already in use", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as unknown as SemanticStructNode;
    this.program.structs.push(semanticNode);
    this.scope.addVariable(semanticNode);
    semanticNode.properties = statement.properties.map( p => this.parsePropertyNode(p) as SemanticStructPropertyNode );
    if(!semanticNode.properties.length){
      this.throwError(`Struct [${statement.name}] has no fields`, statement, statement);
    }
    return semanticNode;
  }

  parsePropertyNode( statement: StructPropertyNode ): SemanticPropertyNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'property'){
      this.throwError("Invalid property node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticPropertyNode;
    if(semanticNode.left && typeof semanticNode.left == 'object'){
      semanticNode.left = this.parseASTStatement(semanticNode.left) as SemanticVariableReferenceNode;
      semanticNode.property_reference = this.getVariableByName(`${semanticNode.left.name}.${semanticNode.name}`) as SemanticStructPropertyNode;
      // A component of any vector value (`GetPosition(o).x`), not only of a vector variable.
      if(!semanticNode.property_reference && semanticNode.left.type !== 'variable_reference' && this.getValueDataType(semanticNode.left) === 'vector'){
        semanticNode.property_reference = getVectorComponent(semanticNode.name) as SemanticStructPropertyNode;
      }
      // // semanticNode.datatype = semanticNode.left?.variable_reference?.datatype;
      // semanticNode.is_global = semanticNode.left.is_global;
      // console.log('property', semanticNode, `${semanticNode.left.name}.${semanticNode.name}`, semanticNode.variable_reference);
    }

    if(semanticNode.right && typeof semanticNode.right == 'object'){
      semanticNode.right = this.parseASTStatement(semanticNode.right);
    }
    return semanticNode;
  }

  parseVariableListNode( statement: VariableListNode ): SemanticVariableListNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'variableList'){
      this.throwError("Invalid variable list node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticVariableListNode;
    semanticNode.variables = [];
    for(let i = 0; i < statement.names.length; i++){
      const _var = { 
        type: 'variable', 
        is_const: statement.is_const, 
        declare: statement.declare, 
        datatype: statement.datatype, 
        name: statement.names[i].name, 
        value: statement.value, 
        source: statement.names[i].source 
      } as VariableNode;
      semanticNode.variables[i] = this.parseVariableNode(_var) as SemanticVariableNode;
    }
    return semanticNode;
  }

  parseVariableReferenceNode( statement: VariableReferenceNode ): SemanticVariableReferenceNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'variable_reference'){
      this.throwError("Invalid variable reference node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticVariableReferenceNode;
    // Resolve reference against engine constants, locals, or globals
    const varRef = this.getVariableByName(statement.name) as SemanticVariableNode;
    if(!varRef){
      this.throwError(`Tried to access a variable name [${statement.name}] that is not in this scope.`, semanticNode, semanticNode);
    }
    semanticNode.variable_reference = varRef;
    semanticNode.datatype = varRef?.datatype;
    semanticNode.is_global = !!varRef?.is_global;
    return semanticNode;
  }

  parseVariableNode( statement: VariableNode ): SemanticVariableNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'variable'){
      this.throwError("Invalid variable node", statement, statement);
    }
    //If this is a variable declaration and the name is available
    if(statement.declare && this.isNameInUse(statement.name)){
      this.throwError("Variable name is already in use", statement, statement);
    }

    //If this is a variable declaration and the name is available
    if(statement.declare && statement.is_const){
      if(!this.isValueLiteral(statement.value) || (this.getValueDataType(statement.value) != 'int' && this.getValueDataType(statement.value) != 'float' && this.getValueDataType(statement.value) != 'string') ){
        this.throwError("Variables with declared with the keyword [const] must have a literal value of type [int], [float], or [string]", statement, statement.value);
      }
    }

    const semanticNode = Object.assign({}, statement) as SemanticVariableNode;

    //Struct Variable Validation
    if(semanticNode.struct){
      const structVar = this.getVariableByName(semanticNode.struct) as NamedRef | undefined;
      if(!structVar){
        this.throwError(`Tried to access a variable [${semanticNode.struct}] with a type of [struct] that is not in this scope.`, semanticNode, semanticNode);
        return semanticNode;
      }
      semanticNode.struct_reference = structVar as SemanticStructNode || semanticNode.struct_reference;
      if(statement.declare){
        if(structVar.type == 'struct'){
          semanticNode.struct_reference = structVar;
        }else{
          this.throwError(`Tried to access a struct [${semanticNode.struct}], but the returned type was [${structVar.type}].`, semanticNode, structVar);
        }
      }else{
        if(structVar.datatype.value == 'struct'){
          if(structVar.struct_reference){
            if(structVar.struct_reference.type == 'struct'){
              //object.struct_reference = structVar.struct_reference;
              semanticNode.struct_reference = structVar as SemanticStructNode | SemanticVariableNode;
            }else{
              this.throwError(`Tried to access a variable [${semanticNode.struct}] expecting a type of [struct], but the returned type was [${structVar.datatype.value}].`, semanticNode, semanticNode);
            }
          }else{
            this.throwError(`Tried to access a variable [${semanticNode.struct}], but struct_reference is undefined.`, semanticNode, semanticNode);
          }
        }else{
          this.throwError(`Tried to access a variable [${semanticNode.struct}] with a type of [${structVar.datatype.value}], but expected type of [struct].`, semanticNode, structVar);
        }
      }
    }else{
      //If this is a variable reference and the name is in scope
      if(!semanticNode.declare && !this.isNameInUse(semanticNode.name)){
        this.throwError(`Tried to access a variable name [${semanticNode.name}] that is not in this scope.`, semanticNode, semanticNode);
      }
    }

    // Retail brings the new name into scope before its initializer, so `int x = f(x);` reads the
    // new uninitialised local. Enhanced resolves the initializer first, against the outer scope.
    const resolveInitializerFirst =
      semanticNode.declare && !getNWScriptCompilerQuirks(this.target).initializerSeesNewLocal;
    if(resolveInitializerFirst && !!semanticNode.value && typeof semanticNode.value == 'object'){
      semanticNode.value = this.parseASTStatement(semanticNode.value);
    }

    //Push this declared variable to the current scope
    if(semanticNode.declare){
      this.scope.addVariable(semanticNode);
      if(semanticNode.datatype.struct){
        const structReference = this.getVariableByName(semanticNode.datatype.struct);
        if(structReference){
          semanticNode.struct_reference = structReference as SemanticStructNode | SemanticVariableNode;
        }else{
          this.throwError(`Tried to access a struct [${semanticNode.datatype.struct}] that is not in this scope.`, semanticNode, semanticNode);
        }
      }
    }else if(!semanticNode.struct){
      const varRef = this.getVariableByName(semanticNode.name) as SemanticVariableNode;
      semanticNode.variable_reference = varRef;
      semanticNode.datatype = varRef?.datatype;
      semanticNode.is_global = !!varRef?.is_global;
    }

    if(!resolveInitializerFirst && !!semanticNode.value && typeof semanticNode.value == 'object'){
      semanticNode.value = this.parseASTStatement(semanticNode.value);
    }

    //Struct Property Access Validation
    if(semanticNode.struct && semanticNode.name){
      if(semanticNode.struct_reference){
        if(semanticNode.struct_reference.type == 'struct'){
          for(let i = 0; i < semanticNode.struct_reference.properties.length; i++){
            const property = semanticNode.struct_reference.properties[i];
            if(property.name == semanticNode.name){
              semanticNode.variable_reference = property;
              semanticNode.datatype = property.datatype;
              semanticNode.is_global = (semanticNode?.variable_reference as NamedRef | undefined)?.is_global as boolean;
            }
          }
        }else if(semanticNode.struct_reference.type == 'variable'){
          const props = (semanticNode.struct_reference.struct_reference as SemanticStructNode)?.properties || [];
          for(let i = 0; i < props.length; i++){
            const property = props[i];
            if(property.name == semanticNode.name){
              semanticNode.variable_reference = property;
              semanticNode.datatype = property.datatype;
              semanticNode.is_global = (semanticNode?.variable_reference as NamedRef | undefined)?.is_global;
            }
          }
        }
      }
    }

    if(semanticNode.value && semanticNode.datatype && semanticNode?.datatype?.value != this.getValueDataType(semanticNode.value) ){
      this.throwError(`Can't assign a value with a datatype type of [${this.getValueDataType(semanticNode.value)}] to ${semanticNode.datatype.value} ${semanticNode.name}`, semanticNode, semanticNode.value);
    }
    return semanticNode;
  }

  parseLiteralNode( statement: LiteralNode ): SemanticLiteralNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'literal'){
      this.throwError("Invalid literal node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticLiteralNode;
    // The type says number|string, but a wrapped literal can still arrive here.
    const inner = statement.value as unknown as LiteralNode | null;
    if(!!inner && typeof inner == 'object' && inner.type == 'literal'){
      semanticNode.value = this.parseASTStatement(inner);
    }
    // Int literals are 32 bits. Values past INT_MAX that still fit in 32 bits (0xFFFFFFFF) wrap.
    if(semanticNode.datatype?.value == 'int' && typeof semanticNode.value == 'number'){
      if(!Number.isInteger(semanticNode.value) || semanticNode.value > 0xFFFFFFFF){
        this.throwError(`Integer literal ${semanticNode.value} does not fit in 32 bits`, semanticNode, semanticNode);
      }else{
        semanticNode.value = semanticNode.value | 0;
      }
    }
    return semanticNode;
  }

  parseArrayLiteralNode( statement: ArrayLiteralNode ): SemanticArrayLiteralNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'array_literal'){
      this.throwError("Invalid array literal node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticArrayLiteralNode;
    // `[x, y, z]` is a vector wherever it appears (e.g. passed straight to a function).
    if(!semanticNode.datatype){
      semanticNode.datatype = { type: 'datatype', value: 'vector', unary: 0x07 } as any;
    }
    if(!!statement.elements && Array.isArray(statement.elements) && statement.elements.length > 0){
      semanticNode.elements = statement.elements.map(e => this.parseASTStatement(e));
      for(let i = 0; i < semanticNode.elements.length; i++){
        const element = semanticNode.elements[i];
        if(element.type != 'literal'){
          this.throwError(`${semanticNode.datatype.value} literal elements must be literal at index ${i}`, element, element);
          continue;
        }
        if(element.datatype.value != 'float'){
          this.throwError(`Array literal elements must be of type float at index ${i}`, element, element);
          continue;
        }
      }
    }
    return semanticNode;
  }

  parseReturnNode( statement: ReturnNode ): SemanticReturnNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'return'){
      this.throwError("Invalid return node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticReturnNode;
    if(!!semanticNode.value && typeof semanticNode.value == 'object'){
      semanticNode.value = this.parseASTStatement(semanticNode.value);
    }

    const scopeReturnType = this.scopes.slice(0).reverse().find( sc => typeof sc.returntype !== 'undefined' )?.returntype;
    if(scopeReturnType){
      const valueDataType = this.getValueDataType(semanticNode.value);
      if(scopeReturnType.value == 'void'){
        if(semanticNode.value != null) this.throwError(`Can't return a value with a datatype type of [${valueDataType}] in a scope that expects a datatype of ${scopeReturnType.value}`, semanticNode, semanticNode.value);
      }else if( scopeReturnType.value != valueDataType){
        this.throwError(`Can't return a value with a datatype type of [${valueDataType}] in a scope that expects a datatype of ${scopeReturnType.value}`, semanticNode, semanticNode.value);
      }
    }
    return semanticNode;
  }

  parseIfNode( statement: IfNode ): SemanticIfNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'if'){
      this.throwError("Invalid ifNode node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticIfNode;
    if(!!semanticNode.condition && typeof semanticNode.condition == 'object'){
      semanticNode.condition = this.parseASTStatement(semanticNode.condition);
      this.requireIntCondition('if', semanticNode, semanticNode.condition);
    }

    this.beginScope();
    semanticNode.statements = statement.statements?.map(s => this.parseASTStatement(s)) || [];
    this.endScope();

    semanticNode.elseIfs = statement.elseIfs?.map(s => this.parseASTStatement(s)) || [];
    semanticNode.else = statement.else ? this.parseASTStatement(statement.else) : null;

    return semanticNode;
  }
  
  parseElseIfNode( statement: ElseIfNode ): SemanticElseIfNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'elseif'){
      this.throwError("Invalid elseif node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticElseIfNode;
    this.beginScope();
    if(!!semanticNode.condition && typeof semanticNode.condition == 'object'){
      semanticNode.condition = this.parseASTStatement(semanticNode.condition);
      this.requireIntCondition('else if', semanticNode, semanticNode.condition);
    }
    
    semanticNode.statements = statement.statements?.map(s => this.parseASTStatement(s)) || [];
    this.endScope();

    return semanticNode;
  }

  parseElseNode( statement: ElseNode ): SemanticElseNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'else'){
      this.throwError("Invalid else node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticElseNode;

    this.beginScope();
    semanticNode.statements = statement.statements?.map(s => this.parseASTStatement(s)) || [];
    this.endScope();

    return semanticNode;
  }

  parseWhileNode( statement: WhileNode ): SemanticWhileNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'while'){
      this.throwError("Invalid while node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticWhileNode;
    this.beginScope();
    if(!!semanticNode.condition && typeof semanticNode.condition == 'object'){
      semanticNode.condition = this.parseASTStatement(semanticNode.condition);
      this.requireIntCondition('while', semanticNode, semanticNode.condition);
    }

    this.loopDepth++;
    semanticNode.statements = statement.statements?.map(s => this.parseASTStatement(s)) || [];
    this.loopDepth--;
    this.endScope();

    return semanticNode;
  }

  parseDoWhileNode( statement: DoWhileNode ): SemanticDoWhileNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'do'){
      this.throwError("Invalid do node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticDoWhileNode;
    this.beginScope();
    if(!!semanticNode.condition && typeof semanticNode.condition == 'object'){
      semanticNode.condition = this.parseASTStatement(semanticNode.condition);
      this.requireIntCondition('do-while', semanticNode, semanticNode.condition);
    }
    this.loopDepth++;
    semanticNode.statements = statement.statements?.map(s => this.parseASTStatement(s)) || [];
    this.loopDepth--;
    this.endScope();

    return semanticNode;
  }

  parseForNode( statement: ForNode ): SemanticForNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'for'){
      this.throwError("Invalid for node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticForNode;
    //walk initializer
    if(!!semanticNode.initializer && typeof semanticNode.initializer == 'object'){
      semanticNode.initializer = this.parseASTStatement(semanticNode.initializer);
    }

    //walk condition
    if(!!semanticNode.condition && typeof semanticNode.condition == 'object'){
      semanticNode.condition = this.parseASTStatement(semanticNode.condition);
      this.requireIntCondition('for', semanticNode, semanticNode.condition);
    }

    //walk incrementor
    if(!!semanticNode.incrementor && typeof semanticNode.incrementor == 'object'){
      semanticNode.incrementor = this.parseASTStatement(semanticNode.incrementor);
    }

    this.beginScope();

    this.loopDepth++;
    semanticNode.statements = statement.statements.map(s => this.parseASTStatement(s));
    this.loopDepth--;

    this.endScope();
    return semanticNode;
  }

  parseSwitchNode( statement: SwitchNode ): SemanticSwitchNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'switch'){
      this.throwError("Invalid switch node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticSwitchNode;
    //walk switch conditions
    if(!!semanticNode.condition && typeof semanticNode.condition == 'object'){
      semanticNode.condition = this.parseASTStatement(semanticNode.condition);
      this.requireIntCondition('switch', semanticNode, semanticNode.condition);
    }

    //walk switch case statements
    this.switchDepth++;
    semanticNode.cases = statement.cases.map(s => this.parseASTStatement(s));
    for(let i = 0; i < semanticNode.cases.length; i++){
      const _case = semanticNode.cases[i];
      _case.fallthrough = true;
      if(_case.statements.length > 0 && _case.statements[_case.statements.length - 1].type == 'break'){
        _case.statements.pop();
        _case.fallthrough = false;
      }
    }

    //walk switch default statement
    if(!!semanticNode.default && typeof semanticNode.default == 'object') semanticNode.default = this.parseASTStatement(semanticNode.default);
    this.switchDepth--;

    // Each case value may appear once, and there may be one default.
    const seen = new Set<number>();
    for(const _case of semanticNode.cases){
      const value = this.getCaseLabelValue(_case.value);
      if(value === undefined) continue;
      if(seen.has(value)){
        this.throwError(`Duplicate case label [${value}]`, _case, _case.value);
      }
      seen.add(value);
    }
    if((statement as any).extraDefaults){
      this.throwError(`A switch can only have one default`, semanticNode, semanticNode);
    }
    return semanticNode;
  }

  parseCaseNode( statement: CaseNode ): SemanticCaseNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'case'){
      this.throwError("Invalid case node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticCaseNode;
    //walk the case label, so a named constant (`case TRUE:`) resolves like any other expression
    if(!!semanticNode.value && typeof semanticNode.value == 'object'){
      semanticNode.value = this.parseASTStatement(semanticNode.value) as any;
      if(!this.isCaseLabel(semanticNode.value)){
        this.throwError(`A case label must be an int literal or int constant, optionally negated`, semanticNode, semanticNode.value);
      }
    }

    //walk case statements
    semanticNode.statements = statement.statements.map(s => this.parseASTStatement(s));

    return semanticNode;
  }

  parseDefaultNode( statement: DefaultNode ): SemanticDefaultNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'default'){
      this.throwError("Invalid default node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticDefaultNode;
    //walk default statements
    semanticNode.statements = statement.statements.map(s => this.parseASTStatement(s));
    return semanticNode;
  }

  parseBreakNode( statement: BreakNode ): SemanticBreakNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'break'){
      this.throwError("Invalid break node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticBreakNode;
    if(!this.loopDepth && !this.switchDepth){
      this.throwError(`break must be inside a loop or switch`, semanticNode, semanticNode);
    }
    return semanticNode;
  }

  parseContinueNode( statement: ContinueNode ): SemanticContinueNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'continue'){
      this.throwError("Invalid continue node", statement, statement);
    }
    if(!this.loopDepth){
      this.throwError(`continue must be inside a loop`, statement, statement);
    }
    return Object.assign({}, statement) as SemanticContinueNode;
  }

  parseCompareNode( statement: CompareNode ): SemanticCompareNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'compare'){
      this.throwError("Invalid compare node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticCompareNode;
    if(!!semanticNode.left && typeof semanticNode.left == 'object'){ 
      semanticNode.left = this.parseASTStatement(semanticNode.left); 
    }
    if(!!semanticNode.right && typeof semanticNode.right == 'object'){
      semanticNode.right = this.parseASTStatement(semanticNode.right);
    }

    const left_type = this.getValueDataType(semanticNode.left);
    const left_type_unary = this.getValueDataTypeUnary(semanticNode.left);
    const right_type = this.getValueDataType(semanticNode.right);
    const right_type_unary = this.getValueDataTypeUnary(semanticNode.right);

    // propagate datatype onto this compare node
    if(!semanticNode.datatype){
      if(left_type){
        semanticNode.datatype = { type:'datatype', value:left_type, unary:left_type_unary };
      }else if(right_type){
        semanticNode.datatype = { type:'datatype', value:right_type, unary:right_type_unary };
      }
    }

    if(semanticNode.operator?.value == '&&'){
      if(    !(left_type == 'int'    && right_type == 'int')
        )
      {
        this.throwError(`Can't AND types of [${left_type}] and [${right_type}] together`, semanticNode, semanticNode.right);
      }
    }else if(semanticNode.operator?.value == '=='){
      if(!this.isEqualityComparable(semanticNode.left, semanticNode.right)){
        this.throwError(`Can't EQUAL types of [${this.describeValueType(semanticNode.left)}] and [${this.describeValueType(semanticNode.right)}] together`, semanticNode, semanticNode.right);
      }
    }else if(semanticNode.operator?.value == '!='){
      if(!this.isEqualityComparable(semanticNode.left, semanticNode.right)){
        this.throwError(`Can't NEQUAL types of [${this.describeValueType(semanticNode.left)}] and [${this.describeValueType(semanticNode.right)}] together`, semanticNode, semanticNode.right);
      }
    }else if(semanticNode.operator?.value == '>='){
      if(    !(left_type == 'int'    && right_type == 'int')
          && !(left_type == 'float'  && right_type == 'float')
        )
      {
        this.throwError(`Can't GEQ types of [${left_type}] and [${right_type}] together`, semanticNode, semanticNode.right);
      }
    }else if(semanticNode.operator?.value == '>'){
      if(    !(left_type == 'int'    && right_type == 'int')
          && !(left_type == 'float'  && right_type == 'float')
        )
      {
        this.throwError(`Can't GT types of [${left_type}] and [${right_type}] together`, semanticNode, semanticNode.right);
      }
    }else if(semanticNode.operator?.value == '<='){
      if(    !(left_type == 'int'    && right_type == 'int')
          && !(left_type == 'float'  && right_type == 'float')
        )
      {
        this.throwError(`Can't LEQ types of [${left_type}] and [${right_type}] together`, semanticNode, semanticNode.right);
      }
    }else if(semanticNode.operator?.value == '<'){
      if(    !(left_type == 'int'    && right_type == 'int')
          && !(left_type == 'float'  && right_type == 'float')
        )
      {
        this.throwError(`Can't LT types of [${left_type}] and [${right_type}] together`, semanticNode, semanticNode.right);
      }
    }else if(semanticNode.operator?.value == '<<'){
      if(    !(left_type == 'int'    && right_type == 'int')
        )
      {
        this.throwError(`Can't Left Shift types of [${left_type}] and [${right_type}] together`, semanticNode, semanticNode.right);
      }
    }else if(semanticNode.operator?.value == '>>'){
      if(    !(left_type == 'int'    && right_type == 'int')
        )
      {
        this.throwError(`Can't Right Shift types of [${left_type}] and [${right_type}] together`, semanticNode, semanticNode.right);
      }
    }else if(semanticNode.operator?.value == '>>>'){
      if(    !(left_type == 'int'    && right_type == 'int')
        )
      {
        this.throwError(`Can't Unsigned Right Shift types of [${left_type}] and [${right_type}] together`, semanticNode, semanticNode.right);
      }
    }else if(semanticNode.operator?.value == '%'){
      if(    !(left_type == 'int'    && right_type == 'int')
        )
      {
        this.throwError(`Can't Modulus types of [${left_type}] and [${right_type}] together`, semanticNode, semanticNode.right);
      }
    }else if(semanticNode.operator?.value == '^'){
      if(    !(left_type == 'int'    && right_type == 'int')
        )
      {
        this.throwError(`Can't Exclusive OR types of [${left_type}] and [${right_type}] together`, semanticNode, semanticNode.right);
      }
    }else if(semanticNode.operator?.value == '||'){
      if(    !(left_type == 'int'    && right_type == 'int')
        )
      {
        this.throwError(`Can't OR types of [${left_type}] and [${right_type}] together`, semanticNode, semanticNode.right);
      }
    }else if(semanticNode.operator?.value == '|'){
      if(    !(left_type == 'int'    && right_type == 'int')
        )
      {
        this.throwError(`Can't Inclusive OR types of [${left_type}] and [${right_type}] together`, semanticNode, semanticNode.right);
      }
    }

    return semanticNode;
  }

  parseAssignNode( statement: AssignNode ): SemanticAssignNode {
    if(!statement || (typeof statement !== 'object') || statement.type !== 'assign'){
      this.throwError("Invalid assign node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticAssignNode;
    if(!!semanticNode.left && typeof semanticNode.left == 'object'){
      semanticNode.left = this.parseASTStatement(semanticNode.left);
    }
    if(!!semanticNode.right && typeof semanticNode.right == 'object'){
      semanticNode.right = this.parseASTStatement(semanticNode.right);
    }

    const left_type = this.getValueDataType(semanticNode.left);
    const left_type_unary = this.getValueDataTypeUnary(semanticNode.left);
    const right_type = this.getValueDataType(semanticNode.right);
    const right_type_unary = this.getValueDataTypeUnary(semanticNode.right);

    // propagate datatype onto this compare node
    if(!semanticNode.datatype){
      if(left_type){
        semanticNode.datatype = { type:'datatype', value:left_type, unary:left_type_unary };
      }else if(right_type){
        semanticNode.datatype = { type:'datatype', value:right_type, unary:right_type_unary };
      }
    }

    if(semanticNode.type == 'assign'){
      if(left_type != right_type){
        this.throwError(`Can't assign a value of type [${right_type}] to a variable of type [${left_type}]`, semanticNode, semanticNode.right);
      }
    }
    return semanticNode;
  }

  parseArithmeticNode( statement: BinaryOpNode ): any {
    if(!statement || (typeof statement !== 'object') || (statement.type !== 'add' && statement.type !== 'sub' && statement.type !== 'mul' && statement.type !== 'div' && statement.type !== 'mod' && statement.type !== 'incor' && statement.type !== 'booland' && statement.type !== 'xor' && statement.type !== 'shift')){
      this.throwError("Invalid arithmetic node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticBinaryNode;
    if(!!semanticNode.left && typeof semanticNode.left == 'object'){
      semanticNode.left = this.parseASTStatement(semanticNode.left);
    }
    if(!!semanticNode.right && typeof semanticNode.right == 'object'){
      semanticNode.right = this.parseASTStatement(semanticNode.right);
    }

    const left_type = this.getValueDataType(semanticNode.left);
    const left_type_unary = this.getValueDataTypeUnary(semanticNode.left);
    const right_type = this.getValueDataType(semanticNode.right);
    const right_type_unary = this.getValueDataTypeUnary(semanticNode.right);

    const result = binaryResultType(semanticNode.type, left_type, right_type);
    if(!semanticNode.datatype){
      if(result){
        semanticNode.datatype = { type:'datatype', value:result, unary:result == 'vector' ? 0x07 : result == 'int' ? 0x03 : result == 'float' ? 0x04 : result == 'string' ? 0x05 : left_type_unary } as any;
      }else if(left_type){
        semanticNode.datatype = { type:'datatype', value:left_type, unary:left_type_unary };
      }else if(right_type){
        semanticNode.datatype = { type:'datatype', value:right_type, unary:right_type_unary };
      }
    }

    if(!result){
      const verb = BINARY_OP_VERB[semanticNode.type] || semanticNode.type;
      this.throwError(`Can't ${verb} types of [${left_type}] and [${right_type}] together`, semanticNode, semanticNode.right);
    }
    return semanticNode;
  }

  /**
   * `condition ? whenTrue : whenFalse`. The condition must be an int and both branches the same
   * type (structs of the same struct type); the result has that type.
   */
  parseConditionalNode( statement: any ): any {
    const semanticNode = Object.assign({}, statement);
    semanticNode.condition = this.parseASTStatement(statement.condition);
    semanticNode.whenTrue = this.parseASTStatement(statement.whenTrue);
    semanticNode.whenFalse = this.parseASTStatement(statement.whenFalse);

    const condition_type = this.getValueDataType(semanticNode.condition);
    if(condition_type != 'int'){
      this.throwError(`The condition of ?: must be an int, not [${condition_type}]`, semanticNode, semanticNode.condition);
    }
    const true_type = this.getValueDataType(semanticNode.whenTrue);
    const false_type = this.getValueDataType(semanticNode.whenFalse);
    const trueStruct = this.getValueStructName(semanticNode.whenTrue);
    const falseStruct = this.getValueStructName(semanticNode.whenFalse);
    if(true_type != false_type || trueStruct != falseStruct){
      this.throwError(`The branches of ?: must have the same type, not [${this.describeValueType(semanticNode.whenTrue)}] and [${this.describeValueType(semanticNode.whenFalse)}]`, semanticNode, semanticNode.whenFalse);
    }
    const dtNode = this.getValueDataTypeNode(semanticNode.whenTrue);
    semanticNode.datatype = dtNode
      ? Object.assign({}, dtNode)
      : { type: 'datatype', value: true_type, unary: this.getValueDataTypeUnary(semanticNode.whenTrue) };
    return semanticNode;
  }

  parseUnaryNode( statement: UnaryNode ): SemanticUnaryNode {
    if(!statement || (typeof statement !== 'object') || (statement.type !== 'not' && statement.type !== 'neg' && statement.type !== 'comp')){
      this.throwError("Invalid unary node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticUnaryNode;
    if(!!semanticNode.value && typeof semanticNode.value == 'object'){
      semanticNode.value = this.parseASTStatement(semanticNode.value);
    }

    let value_type = this.getValueDataType(semanticNode.value);
    let value_type_unary = this.getValueDataTypeUnary(semanticNode.value);
    semanticNode.datatype = { type: 'datatype', unary: value_type_unary, value: value_type };
    if(semanticNode.type == 'neg'){
      if(    !(value_type == 'int')
          && !(value_type == 'float')
        )
      {
        this.throwError(`Can't negate a value of type [${value_type}]`, statement, statement.value);
      }
    }else if(semanticNode.type == 'comp'){
      if( !(value_type == 'int') )
      {
        this.throwError(`Can't Ones Compliment a value of type [${value_type}]`, statement, statement.value);
      }
    }else if(semanticNode.type == 'not'){
      if( !(value_type == 'int') )
      {
        this.throwError(`Can't Not a value of type [${value_type}]`, statement, statement.value);
      }
    }
    return semanticNode;
  }

  parseIncDecNode( statement: IncDecNode ): SemanticIncDecNode {
    if(!statement || (typeof statement !== 'object') || (statement.type !== 'inc' && statement.type !== 'dec')){
      this.throwError("Invalid inc/dec node", statement, statement);
    }
    const semanticNode = Object.assign({}, statement) as SemanticIncDecNode;
    const value_type = this.getValueDataType(semanticNode.value);
    semanticNode.variable_reference = this.getVariableByName((statement?.value as { name?: string } | undefined)?.name);
    if(semanticNode.variable_reference){
      const ref = semanticNode.variable_reference as NamedRef;
      semanticNode.datatype = ref.datatype;
      semanticNode.is_global = ref.is_global;
      if( !(semanticNode?.datatype?.value == 'int') )
      {
        this.throwError(`Can't Increment a value of type [${value_type}]`, statement, statement.value);
      }
    }
    return semanticNode;
  }

  parseASTStatement( statement: any = undefined ): any {
    if(!statement || (typeof statement !== 'object')){
      this.throwError("Invalid statement", statement, statement);
      return;
    }

    switch(statement.type){
      case 'program':
        return this.parseProgramNode(statement);
      case 'function':
        return this.parseFunctionNode(statement);
      case 'block':
        return this.parseBlockNode(statement);
      case 'argument':
        return this.parseArgumentNode(statement);
      case 'function_call':
        return this.parseFunctionCallNode(statement);
      case 'struct':
        return this.parseStructNode(statement);
      case 'property':
        return this.parsePropertyNode(statement);
      case 'literal':
        return this.parseLiteralNode(statement);
      case 'array_literal':
        return this.parseArrayLiteralNode(statement);
      case 'variableList':
        return this.parseVariableListNode(statement);
      case 'variable_reference':
        return this.parseVariableReferenceNode(statement);
      case 'variable':
        return this.parseVariableNode(statement);
      case 'return':
        return this.parseReturnNode(statement);
      case 'if':
        return this.parseIfNode(statement);
      case 'elseif':
        return this.parseElseIfNode(statement);
      case 'else':
        return this.parseElseNode(statement);
      case 'do':
        return this.parseDoWhileNode(statement);
      case 'while':
        return this.parseWhileNode(statement);
      case 'for':
        return this.parseForNode(statement);
      case 'switch':
        return this.parseSwitchNode(statement);
      case 'case':
        return this.parseCaseNode(statement);
      case 'default':
        return this.parseDefaultNode(statement);
      case 'break':
        return this.parseBreakNode(statement);
      case 'continue':
        return this.parseContinueNode(statement);
      case 'compare':
        return this.parseCompareNode(statement);
      case 'assign':
        return this.parseAssignNode(statement);
      case 'add':
      case 'sub':
      case 'mul':
      case 'div':
      case 'mod':
      case 'incor':
      case 'booland':
      case 'xor':
      case 'shift':
        return this.parseArithmeticNode(statement);
      case 'not':
      case 'neg':
      case 'comp':
        return this.parseUnaryNode(statement);
      case 'conditional':
        return this.parseConditionalNode(statement);
      case 'inc':
      case 'dec':
        return this.parseIncDecNode(statement);
      case 'include':
        //silently ignore include statements
      break;
      default:
        console.warn('unhandled statement', statement.type);
        console.log(statement);
      break;
    }
    return statement;
  }

  getDataTypeStackLength( datatype?: any ): number {
    if(datatype && datatype.type == 'datatype'){
      switch(datatype.value){
        case 'void':    return 0;
        case 'vector':  return 12;
        case 'int':     return 4;
        case 'float':   return 4;
        case 'string':  return 4;
        case 'object':  return 4;
        default:        return 4;
      }
    }
    throw 'Invalid datatype object ' + datatype;
  }

}

const BINARY_OP_VERB: Record<string, string> = {
  add: 'add', sub: 'subtract', mul: 'multiply', div: 'divide', mod: 'modulus',
  incor: 'Inclusive OR', xor: 'Exclusive OR', booland: 'bitwise AND', shift: 'shift',
};

/**
 * Result type of a binary operator, or undefined when the operands don't go together. Mixing an
 * int and a float gives a float. Vectors add and subtract with vectors, and scale by a float
 * (`v * f`, `f * v`, `v / f`). `%`, the shifts and the bitwise operators take two ints.
 */
export function binaryResultType( op: string, left: any, right: any ): string | undefined {
  const numeric = (t: any) => t == 'int' || t == 'float';
  switch(op){
    case 'add':
      if(left == 'string' && right == 'string') return 'string';
      // falls through
    case 'sub':
      if(left == 'vector' && right == 'vector') return 'vector';
      break;
    case 'mul':
      if((left == 'vector' && right == 'float') || (left == 'float' && right == 'vector')) return 'vector';
      break;
    case 'div':
      if(left == 'vector' && right == 'float') return 'vector';
      break;
    case 'mod':
    case 'shift':
    case 'incor':
    case 'xor':
    case 'booland':
      return left == 'int' && right == 'int' ? 'int' : undefined;
    default:
      return undefined;
  }
  if(numeric(left) && numeric(right)) return left == 'int' && right == 'int' ? 'int' : 'float';
  return undefined;
}

class NWScriptScope {
  arguments: SemanticArgumentNode[] = [];
  variables: SemanticVariableNode[] = [];
  constants: SemanticVariableNode[] = [];
  structs: SemanticStructNode[] = [];
  program: SemanticProgramNode;
  statement: any = undefined;
  returntype: any = undefined;
  type: string = 'block';
  name: string = '';
  is_global = false;
  is_anonymous = false;

  constructor(program: SemanticProgramNode, statement: any = undefined){
    this.program = program;
    this.statement = statement;
    this.type = statement?.type || 'block';
    this.name = statement?.name || '';
    this.returntype = statement?.returntype;
  }

  addVariable(variable: SemanticArgumentNode|SemanticVariableNode|SemanticStructNode){
    // if(this.hasVariable(variable.name)){ return; }
    if(variable.type == 'struct' && !this.hasStruct(variable.name)){
      this.structs.push(variable);
    }else if(variable.type == 'variable' && !this.hasVariable(variable.name)){
      if(variable.is_const){
        this.constants.push(variable);
      }else{
        this.variables.push(variable);
        variable.stackPointer = this.program.stackPointer;
        this.program.stackPointer += 4;
      }
    }else if(variable.type == 'argument' && !this.hasArgument(variable.name)){
      this.arguments.push(variable);
    }
    return;
  }

  addArgument(argument: any){
    if(!this.hasArgument(argument.name)){
      this.arguments.push(argument);
    }
  }

  hasArgument(name = ''): boolean {
    return this.getArgument(name) ? true : false;
  }

  getArgument(name = ''){
    return this.arguments.find( v => v.name == name );
  }

  hasStruct(name = ''): boolean {
    return this.structs.find( s => s.name == name ) ? true : false;
  }

  getStruct(name = ''): SemanticStructNode | undefined {
    return this.structs.find( s => s.name == name );
  }

  hasVariable(name = ''): boolean {
    return this.variables.find( v => v.name == name ) ? true : false;
  }

  getVariable(name = ''){
    if(!name || typeof name != 'string'){
      console.error('getVariable: name is not a string');
    }
    const isStructProperty = name?.includes('.');
    if(isStructProperty){
      const parts = name.split('.');
      const structName = parts[0];
      const propertyName = parts[1];
      const vectorOwner = this.variables.find( v => v.name == structName ) || this.arguments.find( v => v.name == structName );
      if(vectorOwner?.datatype?.value == 'vector'){
        return getVectorComponent(propertyName);
      }
      const struct = this.variables.find( v => v.name == structName ) || this.getStruct(structName);
      // A struct parameter: its fields come from the struct definition its type names.
      const structArg = !struct ? this.arguments.find( v => v.name == structName ) : undefined;
      if(structArg?.datatype?.struct){
        const def = this.program?.structs?.find( (st: any) => st?.name == structArg.datatype.struct );
        return def?.properties?.find( (p: any) => p.name == propertyName ) as SemanticStructPropertyNode;
      }
      if(struct){
        if(struct.type == 'variable'){
          return (struct?.struct_reference as SemanticStructNode)?.properties?.find( p => p.name == propertyName ) as SemanticStructPropertyNode;
        }else{
          return struct?.properties?.find( p => p.name == propertyName ) as SemanticStructPropertyNode;
        }
      }
    }
    return this.variables.find( v => v.name == name ) || this.structs.find( v => v.name == name ) || this.arguments.find( v => v.name == name ) || this.constants.find( v => v.name == name );
  }

  popped(){
    for(let i = 0; i < this.variables.length; i++){
      this.program.stackPointer -= 4;
    }
  }

}
