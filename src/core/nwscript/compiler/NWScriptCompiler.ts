import {
  OP_CPDOWNSP, OP_RSADD, OP_CPTOPSP, OP_CONST, OP_ACTION, OP_LOGANDII, OP_LOGORII, OP_INCORII, OP_EXCORII,
  OP_BOOLANDII, OP_EQUAL, OP_NEQUAL, OP_GEQ, OP_GT, OP_LT, OP_LEQ, OP_SHLEFTII, OP_SHRIGHTII, OP_USHRIGHTII,
  OP_ADD, OP_SUB, OP_MUL, OP_DIV, OP_MODII, OP_NEG, OP_COMPI, OP_MOVSP, OP_STORE_STATEALL, OP_JMP,   OP_JSR,
  OP_JZ, OP_RETN, OP_DESTRUCT, OP_NOTI, OP_DECISP, OP_INCISP, OP_JNZ, OP_CPDOWNBP, OP_CPTOPBP, OP_DECIBP, OP_INCIBP,
  OP_SAVEBP, OP_RESTOREBP, OP_STORE_STATE, OP_NOP, OP_T
} from "@core/nwscript/NWScriptOPCodes";
import {
  CompilerProgramNode,
  CompilerFunctionNode,
  CompilerStatementNode,
  CompilerBlockNode,
  CompilerStructNode,
  CompilerStructPropertyNode,
  CompilerVariableNode,
  CompilerVariableReferenceNode,
  CompilerBreakNode,
  CompilerContinueNode,
  CompilerForNode,
  CompilerIfNode,
  CompilerSwitchNode,
  CompilerCaseNode,
  CompilerDefaultNode,
} from "@core/nwscript/compiler/CompilerNodeTypes";
import {
  getNWScriptCompilerQuirks,
  normalizeNWScriptCompileTarget,
  type NWScriptCompileTarget,
  type NWScriptCompilerQuirks,
} from "@core/nwscript/compiler/NWScriptCompileTarget";

export interface NWScriptCompilerOptions {
  /** Defaults to the target the parser analysed the program for, else `retail`. */
  target?: NWScriptCompileTarget;
}

const NWEngineTypeUnaryTypeOffset = 0x10;
const NWEngineTypeBinaryTypeOffset = 0x30;

type ByteArray = Uint8Array;
type WritableBuffer = Uint8Array & {
  writeInt8(value: number, offset: number): void;
  writeInt16BE(value: number, offset: number): void;
  writeInt32BE(value: number, offset: number): void;
  writeUInt16BE(value: number, offset: number): void;
  writeFloatBE(value: number, offset: number): void;
};

const allocBuffer = (length: number): WritableBuffer => {
  if (typeof Buffer !== "undefined" && typeof Buffer.alloc === "function") {
    return Buffer.alloc(length) as WritableBuffer;
  }
  const arr = new Uint8Array(length) as WritableBuffer;
  const dv = new DataView(arr.buffer);
  arr.writeInt8 = (value: number, offset: number) => dv.setInt8(offset, value);
  arr.writeInt16BE = (value: number, offset: number) => dv.setInt16(offset, value, false);
  arr.writeInt32BE = (value: number, offset: number) => dv.setInt32(offset, value, false);
  arr.writeUInt16BE = (value: number, offset: number) => dv.setUint16(offset, value, false);
  arr.writeFloatBE = (value: number, offset: number) => dv.setFloat32(offset, value, false);
  return arr;
};

const NWCompileDataTypes = {
  'I' : 0x03,
  'F' : 0x04,
  'S' : 0x05,
  'O' : 0x06,
  'V' : 0x07,
  'STRUCT': 0x08,
  'II': 0x20,
  'FF': 0x21,
  'OO': 0x22,
  'SS': 0x23,
  'TT': 0x24,
  'IF': 0x25,
  'FI': 0x26,

  'VV': 0x3A,
  'VF': 0x3B,
  'FV': 0x3C,
};

const concatBuffers = (buffers: ByteArray[]) => {
  let totalLength = 0;
  for(let i = 0; i < buffers.length; i++){
    totalLength += buffers[i].length;
  }
  const mergedArray = new Uint8Array(totalLength);
  let offset = 0;
  for(let i = 0; i < buffers.length; i++){
    mergedArray.set(buffers[i], offset);
    offset += buffers[i].length;
  }
  return mergedArray;
}

/**
 * NWScriptCompiler class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file NWScriptCompiler.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class NWScriptCompiler {

  program: CompilerProgramNode | null = null;
  basePointer = 0;
  /** Bytes of script globals below BP (excludes the StartingConditional result slot). */
  globalsBytes = 0;
  stackPointer = 0;
  log: any = [];
  scope: NWScriptScope;
  scopes: NWScriptScope[] = [];
  _silent: boolean = false;

  _eventListeners: any = {
    log: [],
    compile_start: [],
    compile_fail: [],
    compile_end: [],
  };
  bytesWritten: number = 0;
  freezeBytesWritten: boolean = false;
  basePointerWriting: boolean;
  functionBlockStartOffset: any;
  errors: { type: string, message: string, statement: any, offender: any }[] = [];

  /** Deferred JSR displacements — patched after bytecode layout is finalized (opcode start byte → callee). */
  private jsrFixups: Array<{ jmpSite: number; callee: CompilerFunctionNode }> = [];
  /** Switch dispatcher JNZ: both offsets are absolute byte indices in concatBuffers(compilePass) (nwn ForwardResolve-style). */
  private switchJzFixups: Array<{ jzSite: number; targetPc: number }> = [];
  /** Jumps that exit case/default blocks to shared MOVSP at end of switch. */
  private switchExitJmpFixups: Array<{ jmpSite: number; exitPc: number }> = [];
  /** Deferred OP_JZ/OP_JMP rel32 patched in applyBranchFixups (instrStart/targetPc absolute in compilePass bytecode). */
  private rel32BranchFixups: Array<{ instrStart: number; targetPc: number }> = [];

  private static readonly REL32_SENTINEL = 0x7fffffff;

  /** Compile target (see {@link NWScriptCompileTarget}). */
  readonly target: NWScriptCompileTarget;
  /** Behaviour switches derived from {@link target}. */
  readonly quirks: Readonly<NWScriptCompilerQuirks>;

  constructor(ast: CompilerProgramNode, options: NWScriptCompilerOptions = {}){

    this.program = ast;
    this.scopes = [];
    this._silent = false;
    this.errors = [];
    this.target = normalizeNWScriptCompileTarget(options.target ?? ast?.compileTarget);
    this.quirks = getNWScriptCompilerQuirks(this.target);

  }

  addEventListener(type: string, callback?: Function){
    const evList = this.getEventListenerListByType(type);
    if(evList){
      const evExists = this.getEventListener(type, callback);
      if(!evExists){
        evList.push(callback);
        return true;
      }
    }
    return false;
  }

  removeEventListener(type: string, callback?: Function){
    const evList = this.getEventListenerListByType(type);
    if(evList){
      const evExists = this.getEventListener(type, callback);
      if(evExists){
        const i = evList.indexOf(callback);
        evList.splice(i, 1);
        return true;
      }
    }
    return false;
  }

  triggerEventListener(type: string){
    const evList = this.getEventListenerListByType(type);
    if(evList){
      for(let i = 0; i < evList.length; i++){
        if(typeof evList[i] == 'function')
          evList[i]();
      }
      return true;
    }
    return false;
  }

  getEventListenerListByType(type: string){
    const evList = this._eventListeners[type];
    if(typeof evList == 'object' && Array.isArray(evList)){
      return evList;
    }
    return undefined;
  }

  getEventListener(type: string, callback?: Function){
    const evList = this.getEventListenerListByType(type);
    if(evList){
      const i = evList.indexOf(callback);
      return evList[i];
    }
    return undefined;
  }

  opcodeDebug(name: string, buffer: Uint8Array){
    if( this._silent ) return;
    // console.log((name + " ").slice(0, 16), buffer);
  }

  scopePush( scope: NWScriptScope ){
    if(scope instanceof NWScriptScope){
      this.scopes.push( scope );
      this.scope = this.scopes[this.scopes.length-1];
    }
  }

  scopePop(){
    this.scopes.pop();
    this.scope = this.scopes[this.scopes.length-1];
  }

  getCurrentScope(){
    return this.scopes[this.scopes.length - 1];
  }

  addBytesWritten( nBytes = 0 ){
    if(this.freezeBytesWritten){
      return;
    }
    this.bytesWritten += nBytes;
  }

  scopeAddBytesWritten( nNumBytes = 0 ){
    if(!this.scope){
      console.error('scopeAddBytesWritten: scope is undefined');
      return;
    }
    if(!this.freezeBytesWritten){
      this.scope.bytes_written += nNumBytes;
    }
  }

  compile(){
    this.log = [];
    this.errors = [];
    if(!this.program) return;
    if(typeof this.program === 'object' && this.program.type == 'program'){
      if(this.program.main){
        return this.compileStart(this.program.main, false);
      }else if(this.program.startingConditional){
        return this.compileStart(this.program.startingConditional, true);
      }
    }
  }

  getStatementLength( statement: any ){
    const bpCache = this.basePointer;
    const spCache = this.stackPointer;
    // Dry-runs nest (DelayCommand→AssignCommand thunk lengths): restore the previous
    // freeze/silent state, not false, or the outer dry-run drifts bytesWritten and
    // later JSR fixups patch the wrong site (self-JSR +0).
    const silentCache = this._silent;
    const freezeCache = this.freezeBytesWritten;
    this._silent = true;
    this.freezeBytesWritten = true;
    const buffer = this.compileStatement( statement ) as Uint8Array;
    this._silent = silentCache;
    this.freezeBytesWritten = freezeCache;
    this.basePointer = bpCache;
    this.stackPointer = spCache;
    return buffer.length;
  }

  initializeCompiler(){
    this.basePointer = 0;
    this.globalsBytes = 0;
    this.stackPointer = 0;
    this.scopes = [];
    this.scope = undefined as any;
    this.bytesWritten = 0;
    this.basePointerWriting = false;
    this._silent = false;
    this.freezeBytesWritten = false;
    this.jsrFixups = [];
    this.switchJzFixups = [];
    this.switchExitJmpFixups = [];
    this.rel32BranchFixups = [];
  }

  private enqueueRel32BranchFixup(instrStart: number, targetPc: number): void {
    if (this.freezeBytesWritten) return;
    this.rel32BranchFixups.push({ instrStart, targetPc });
  }

  /** Resolve break jump sites targeting this loop tail (MOVSP/footer), nwn ForwardResolve(szEnd)-style. */
  private drainPendingLoopBreakFixups(loopStmt: any, loopExitOpcodePc: number): void {
    const sites = loopStmt.pendingLoopBreakJmpSites as number[] | undefined;
    if (!sites?.length) return;
    for (const jmpInstrStart of sites) {
      this.enqueueRel32BranchFixup(jmpInstrStart, loopExitOpcodePc);
    }
    sites.length = 0;
  }

  /** Deferred OP_JMP to for-loop increment (body may compile `continue` before increment PC exists). */
  private drainPendingContinueFixups(forStmt: any, incrementOpcodePc: number): void {
    const sites = forStmt.pendingContinueJmpSites as number[] | undefined;
    if (!sites?.length) return;
    for (const jmpInstrStart of sites) {
      this.enqueueRel32BranchFixup(jmpInstrStart, incrementOpcodePc);
    }
    sites.length = 0;
  }

  /** Forward `continue` patch target: byte before backward JMP to while condition top. */
  private drainPendingWhileContinueFwdFixups(whileStmt: any, footerBeforeBackjmpPc: number): void {
    const sites = whileStmt.pendingWhileContinueFwdJmpSites as number[] | undefined;
    if (!sites?.length) return;
    for (const jmpInstrStart of sites) {
      this.enqueueRel32BranchFixup(jmpInstrStart, footerBeforeBackjmpPc);
    }
    sites.length = 0;
  }

  /** Patch NWScript RELATIVE jump offset (instructions at opcode byte `instrStart`; int32 displacement at +2). */
  private patchInstructionDisplacement(program: ByteArray, instrStart: number, displacement: number): void {
    if (instrStart + 6 > program.length) return;
    const dv =
      typeof DataView !== "undefined"
        ? new DataView(program.buffer, program.byteOffset + instrStart, 6)
        : null;
    if (dv) {
      dv.setInt32(2, displacement, false);
    } else if (typeof Buffer !== "undefined" && Buffer.isBuffer(program)) {
      (program as any).writeInt32BE(displacement, instrStart + 2);
    }
  }

  /** Apply deferred JSR and switch dispatcher / exit jumps. */
  private applyBranchFixups(program: Uint8Array): void {
    for (const f of this.jsrFixups) {
      const target = f.callee.blockOffset ?? 0;
      this.patchInstructionDisplacement(program, f.jmpSite, target - f.jmpSite);
    }
    for (const z of this.switchJzFixups) {
      this.patchInstructionDisplacement(program, z.jzSite, z.targetPc - z.jzSite);
    }
    for (const j of this.switchExitJmpFixups) {
      this.patchInstructionDisplacement(program, j.jmpSite, j.exitPc - j.jmpSite);
    }
    for (const r of this.rel32BranchFixups) {
      this.patchInstructionDisplacement(program, r.instrStart, r.targetPc - r.instrStart);
    }
  }

  /**
   * Traverse statements/expressions for script function calls (non-engine).
   * Cycle-safe: uses a WeakSet so cyclic AST/metadata links cannot recurse forever.
   */
  private gatherCalledScriptFunctionNamesFromNode(node: any, sink: Set<string>): void {
    this.gatherCalledScriptFunctionNamesFromNodeInner(node, sink, new WeakSet<object>());
  }

  private gatherCalledScriptFunctionNamesFromNodeInner(
    node: any,
    sink: Set<string>,
    visited: WeakSet<object>,
  ): void {
    if (node === null || node === undefined) return;
    if (Array.isArray(node)) {
      if (visited.has(node)) return;
      visited.add(node);
      for (const el of node) this.gatherCalledScriptFunctionNamesFromNodeInner(el, sink, visited);
      return;
    }
    if (typeof node !== "object") return;
    if (visited.has(node)) return;
    visited.add(node);
    if (node.type === "function_call" && typeof node.name === "string") {
      const isEngine =
        (typeof node.action_id === "number" && node.action_id >= 0) ||
        !!(node.function_reference && (node.function_reference as any).is_engine_action);
      if (!isEngine) sink.add(node.name);
    }
    for (const k of Object.keys(node)) {
      const v = (node as any)[k];
      if (typeof v === "object" && v !== null) this.gatherCalledScriptFunctionNamesFromNodeInner(v, sink, visited);
    }
  }

  /**
   * Worklist transitive closure over script-defined function calls reachable from entry + globals.
   */
  private reachableScriptCalleeNames(funcMain: CompilerFunctionNode): Set<string> {
    const byName = new Map<string, CompilerFunctionNode>();
    for (const f of this.program?.functions ?? []) {
      byName.set(f.name, f);
    }

    let globalRoots: CompilerStatementNode[] = [];
    if (this.program) {
      globalRoots = this.program.statements.filter( (s: any) =>
        (((s.type == "variable" || s.type == "variableList") && s.is_const == false) || s.type == "struct")
      ) as unknown as CompilerStatementNode[];
    }

    const work: string[] = [];
    const addNamesFrom = (node: any): void => {
      const sink = new Set<string>();
      this.gatherCalledScriptFunctionNamesFromNode(node, sink);
      for (const n of sink) if (byName.has(n)) work.push(n);
    };

    addNamesFrom(funcMain.statements);
    addNamesFrom(funcMain.arguments);
    for (const gs of globalRoots) addNamesFrom(gs);

    const reachable = new Set<string>();
    while (work.length) {
      const n = work.pop()!;
      if (reachable.has(n)) continue;
      reachable.add(n);
      const fn = byName.get(n);
      if (!fn) continue;
      addNamesFrom(fn.statements);
      addNamesFrom(fn.arguments);
    }
    return reachable;
  }

  /**
   * Global-variable loader emitted before user main/StartingConditional: SAVEBP, optional RSADD(int)
   * for StartingConditional results, JSR into the script entry, RESTOREBP, MOVSP clears globals, RETN.
   * Ordering follows NSS codegen #globals epilogue semantics.
   */
  compileGlobal(buffers: ByteArray[] = [], returnInt: boolean = false): ByteArray[] {
    if(!this.program){
      console.error('compileGlobal: program is undefined');
      return buffers;
    }
    const globalStatements = this.program.statements.filter( (s: any) => {
      return ((s.type == 'variable' || s.type == 'variableList') && s.is_const == false) || s.type == 'struct';
    });
    if(globalStatements.length){
      this.basePointerWriting = true;
      for(let i = 0; i < globalStatements.length; i++){
        buffers.push( this.compileStatement( globalStatements[i]) as any );
      }
    
      buffers.push( this.writeSAVEBP() );
      // basePointer counts the entry's result slot for StartingConditional; only the globals are ours to pop.
      const globalsBytes = this.basePointer - (returnInt ? 4 : 0);
      this.globalsBytes = globalsBytes;
      if(returnInt){
        buffers.push( this.writeRSADD(NWCompileDataTypes.I) );
      }
      buffers.push( 
        this.writeJSR(
          this.getInstructionLength(OP_JSR) + 
          ( returnInt ? this.getInstructionLength(OP_CPDOWNSP) + this.getInstructionLength(OP_MOVSP) : 0 ) +
          this.getInstructionLength(OP_RESTOREBP) + 
          ( (globalsBytes > 0) ? this.getInstructionLength(OP_MOVSP) : 0 ) + 
          this.getInstructionLength(OP_RETN)
        ) 
      );
      if(returnInt){
        // Copy the result down past the saved BP and the globals into the entry's slot, then drop it.
        buffers.push( this.writeCPDOWNSP( -(globalsBytes + 12), 4 ) );
        // Runs after the entry returns; the entry itself still starts with its result slot reserved.
        buffers.push( this.writeMOVSP( -4, true ) );
      }
      buffers.push( this.writeRESTOREBP() );
      if(globalsBytes > 0){
        buffers.push( this.writeMOVSP( -globalsBytes, true ) );
      }
      buffers.push( this.writeRETN() );
    }
    return buffers;
  }

  compilePass(funcMain: CompilerFunctionNode, returnInt: boolean = false): ByteArray[] {
    const buffers: ByteArray[] = [];
    if(!this.program){
      console.error('compilePass: program is undefined');
      return buffers;
    }

    this.initializeCompiler();

    this.scopePush( new NWScriptScope() );

    //MAIN / StartingConditional OR Global Functions
    if(returnInt){
      buffers.push( this.writeRSADD(NWCompileDataTypes.I) );
    }
    buffers.push(
      this.writeJSR(
        this.getInstructionLength(OP_JSR) +
          this.getInstructionLength(OP_RETN)
      )
    );
    buffers.push( this.writeRETN() );

    this.compileGlobal(buffers, returnInt);

    const functions = this.program.functions as unknown as CompilerFunctionNode[];
    const reachable = this.reachableScriptCalleeNames(funcMain);
    const subroutines = functions
      .filter( (f: any) => f.called && reachable.has(f.name))
      .sort(
        (a: any, b: any) =>
          (typeof a.callIndex === 'number' ? a.callIndex : 999999) -
          (typeof b.callIndex === 'number' ? b.callIndex : 999999),
      );

    funcMain.blockOffset = this.bytesWritten;
    buffers.push( this.compileFunction( funcMain ) );

    for(let i = 0; i < subroutines.length; i++){
      const global_function = subroutines[i] as CompilerFunctionNode;
      if(global_function.called){
        global_function.blockOffset = this.bytesWritten;
        const funcBuffer = this.compileFunction( global_function );
        buffers.push( funcBuffer );
      }
    }

    this.scopePop();
    return buffers;
  }

  compileStart(funcMain: any, returnInt: boolean = false): ByteArray {
    this.basePointer  = 0;
    this.stackPointer = 0;
    this.scopes = [];
    if(!this.program || this.program.type != 'program'){
      console.error('CompileStart: program is undefined');
      return new Uint8Array(0);
    }
    const pass = this.compilePass(funcMain, returnInt);

    const program = concatBuffers(pass);
    this.applyBranchFixups(program);

    const NCS_Header = new Uint8Array(8);
    NCS_Header[0] = 0x4E; // N
    NCS_Header[1] = 0x43; // C
    NCS_Header[2] = 0x53; // S
    NCS_Header[3] = 0x20; //
    NCS_Header[4] = 0x56; // V
    NCS_Header[5] = 0x31; // 1
    NCS_Header[6] = 0x2E; // .
    NCS_Header[7] = 0x30; // 0
    
    const T = this.writeT(program.length + 13);
    return concatBuffers([NCS_Header, T, program]);
  }

  /**
   * Get the stack length of a datatype
   *
   * all non void datatypes when placed on the stack take up 4 bytes
   * these positions on the stack are just pointers to the actual data
   *
   * vectors take up 12 bytes because they are stored as 3 floats (4 bytes each) packed end to end on the stack
   * @param datatype - The datatype to get the stack length for
   * @returns The stack length of bytes required to store the datatype
   */
  getDataTypeStackLength( datatype?: any ): number {
    if(datatype && datatype.type == 'datatype'){
      switch(datatype.value){
        case 'void':    return 0;
        case 'vector':  return 12;
        case 'int':     return 4;
        case 'float':   return 4;
        case 'string':  return 4;
        case 'object':  return 4;
      }
      const structName = this.getDatatypeStructName(datatype);
      if(structName){
        const size = this.getStructByteSize(structName);
        if(size > 0) return size;
      }
      return 4;
    }
    throw 'Invalid datatype object ' + datatype;
  }

  /** Script struct name carried by a datatype; engine types (which share struct's unary code) return undefined. */
  private getDatatypeStructName( datatype?: any ): string | undefined {
    if(!datatype || datatype.engine_type) return undefined;
    return typeof datatype.struct == 'string' && datatype.struct.length ? datatype.struct : undefined;
  }

  /** Flattened stack size of a script struct: vectors are three floats, nested structs are inlined. */
  private getStructByteSize( structName: string, seen: Set<string> = new Set() ): number {
    if(seen.has(structName)) return 0;
    const def: any = this.program?.structs?.find( (st: any) => st?.name == structName );
    if(!def?.properties?.length) return 0;
    seen.add(structName);
    let size = 0;
    for(const prop of def.properties){
      const nested = this.getDatatypeStructName(prop.datatype);
      if(nested){
        size += this.getStructByteSize(nested, seen);
      }else{
        size += this.getDataTypeStackLength(prop.datatype);
      }
    }
    seen.delete(structName);
    return size;
  }

  /** Datatype of a comparison operand, as the compiler sees it. */
  private getOperandDatatype( node: any ): any {
    if(!node || typeof node != 'object') return undefined;
    if(node.type == 'variable_reference' || node.type == 'variable'){
      return node.datatype || node.variable_reference?.datatype;
    }
    try{
      return this.getDataType(node);
    }catch{
      return node.datatype;
    }
  }

  /**
   * Byte size for an `EQUALTT`/`NEQUALTT` compare when both operands are vectors or script
   * structs, else undefined (scalars and engine types use their own typed opcodes).
   */
  private getAggregateCompareSize( left: any, right: any ): number | undefined {
    const leftDt = this.getOperandDatatype(left);
    const rightDt = this.getOperandDatatype(right);
    if(!leftDt || !rightDt) return undefined;
    const leftStruct = this.getDatatypeStructName(leftDt);
    const rightStruct = this.getDatatypeStructName(rightDt);
    if(leftStruct || rightStruct){
      if(leftStruct !== rightStruct) return undefined;
      return this.getDataTypeStackLength(leftDt);
    }
    if(leftDt.value == 'vector' && rightDt.value == 'vector') return 12;
    return undefined;
  }

  /** STORE_STATE operand: BP-relative stack bytes (see CodeSTORE_STATE). */
  /**
   * Stack bytes a STORE_STATE saves: the current function's frame, i.e. its return slot,
   * arguments and everything pushed since it was entered.
   */
  private getStoreStateSpDepthBytes(): number {
    const block: any = this.scope?.block;
    if(!block || typeof block.frameBaseStackPointer !== 'number') return this.stackPointer;
    return (this.stackPointer - block.frameBaseStackPointer) + this.getStatementDataTypeSize(block);
  }

  getStatementDataTypeSize( statement: any ){
    if(statement){
      if(statement.datatype) return this.getDataTypeStackLength(statement.datatype);
      if(statement.returntype) return this.getDataTypeStackLength(statement.returntype);
      if(statement.function_reference) return this.getDataTypeStackLength(statement.function_reference.returntype);
      if(statement.property_reference) return this.getDataTypeStackLength(statement.property_reference.datatype);
    }
    console.error('getStatementDataTypeSize');
    console.log(statement);
    throw 'Invalid statement object';
  }

  compileStatement( statement: CompilerStatementNode | any ){
    if(statement){
      switch(statement.type){
        case 'literal':       return this.compileLiteral( statement );
        case 'array_literal': return this.compileArrayLiteral( statement );
        case 'variable':      return this.compileVariable( statement );
        case 'variableList':      return this.compileVariableList( statement );
        case 'variable_reference':return this.compileVariable( statement );
        case 'argument':      return this.compileArgument( statement );
        case 'struct':        return this.compileStruct( statement );
        case 'property':      return this.compileStructProperty( statement );
        case 'compare':       return this.compileCompare( statement );
        case 'function':      return this.compileFunction( statement );
        case 'function_call': return this.compileFunctionCall( statement );
        case 'block':         return this.compileAnonymousBlock( statement );
        case 'return':        return this.compileReturn( statement );
        case 'if':            return this.compileIf( statement );
        case 'switch':        return this.compileSwitch( statement );
        case 'do':            return this.compileDoWhileLoop( statement );
        case 'while':         return this.compileWhileLoop( statement );
        case 'for':           return this.compileForLoop( statement );
        case 'incor':         return this.compileINCOR( statement );
        case 'xor':           return this.compileEXCOR( statement );        
        case 'booland':       return this.compileBOOLAND( statement );
        case 'shift':         return this.compileShift( statement );
        case 'comp':          return this.compileComp( statement );
        case 'add':           return this.compileAdd( statement );
        case 'sub':           return this.compileSub( statement );
        case 'mul':           return this.compileMul( statement );
        case 'div':           return this.compileDiv( statement );
        case 'mod':           return this.compileMod( statement );
        case 'neg':           return this.compileNEG( statement );
        case 'not':           return this.compileNOT( statement );
        case 'inc':           return this.compileINC( statement );
        case 'dec':           return this.compileDEC( statement );
        case 'continue':      return this.compileContinue( statement );
        case 'break':         return this.compileBreak( statement );
        case 'assign':         return this.compileAssign( statement );
        default: console.error('unhandled statement', statement.type);
        console.log(statement);
      }
    }
    throw new Error('compileStatement: statement is undefined or invalid');
  }

  compileLiteral( statement: any ){
    const buffers: Uint8Array[] = [];
    if(statement && statement.type == 'literal'){
      if(statement.datatype.value == 'vector'){
        buffers.push( this.writeCONST(NWCompileDataTypes.F, statement.value.x) );
        buffers.push( this.writeCONST(NWCompileDataTypes.F, statement.value.y) );
        buffers.push( this.writeCONST(NWCompileDataTypes.F, statement.value.z) );
      }else{
        buffers.push( this.writeCONST(statement.datatype.unary, statement.value) );
      }
    }
    return concatBuffers(buffers);
  }

  compileArrayLiteral( statement: any ){
    const buffers: Uint8Array[] = [];
    if(statement && statement.type == 'array_literal'){
      for(let i = 0; i < statement.elements.length; i++){
        buffers.push( this.compileStatement( statement.elements[i] ) as Uint8Array );
      }
    }
    return concatBuffers(buffers);
  }

  getDataType( value?: any ): any {
    if(typeof value == 'object'){
      if(value.type == 'literal') return value.datatype;
      if(value.type == 'variable_reference') return value?.variable_reference?.datatype;
      if(value.type == 'variable') { return value.datatype || value?.variable_reference?.datatype || value?.variable_reference?.datatype; }
      if(value.type == 'variableList') { return value.datatype }
      if(value.type == 'argument') return value.datatype;
      if(value.type == 'property')
        return value.property_reference?.datatype || value.datatype;
      if(value.type == 'function_call') return value.function_reference.returntype;
      if(value.type == 'add') return this.getDataType(value.left);
      if(value.type == 'sub') return this.getDataType(value.left);
      if(value.type == 'mul') return value.datatype || this.getDataType(value.left);
      if(value.type == 'div') return value.datatype || this.getDataType(value.left);
      if(value.type == 'mod') return this.getDataType(value.left);
      if(value.type == 'xor') return this.getDataType(value.left);
      if(value.type == 'incor') return this.getDataType(value.left);
      if(value.type == 'booland') return this.getDataType(value.left);
      if(value.type == 'shift') return this.getDataType(value.left);
      if(value.type == 'compare') return this.getDataType(value.left);
      if(value.type == 'not') return this.getDataType(value.value);
      if(value.type == 'neg') return this.getDataType(value.value);
      if(value.type == 'comp') return this.getDataType(value.value);
      if(value.type == 'inc') return this.getDataType(value.value);
      if(value.type == 'dec') return this.getDataType(value.value);
    }
    console.log('getDataType', value);
    throw 'Invalid value for getDataType: ' + value;
  }

  compileVariableList( statement: any ){
    const buffers: Uint8Array[] = [];
    if(statement && statement.type == 'variableList'){
      for(let i = 0; i < statement.variables.length; i++){
        buffers.push( this.compileStatement( statement.variables[i] ) as Uint8Array );
      }
    }
    return concatBuffers(buffers);
  }

  compileVariable( statement: any ){
    const buffers: Uint8Array[] = [];
    if(statement && (statement.type == 'variable' || statement.type == 'variable_reference')){
      if(statement.struct_reference){
        if(statement.declare === true){
          statement.stackPointer = this.stackPointer;
          statement.is_global = this.basePointerWriting;

          for(let i = 0; i < statement.struct_reference.properties.length; i++){
            const prop = statement.struct_reference.properties[i];
            prop.is_global = statement.is_global;
            // Vectors occupy three float slots (12 bytes), same as scalar vector locals.
            if( this.getDataType(prop).value == 'vector'){
              buffers.push( this.writeRSADD( NWCompileDataTypes.F ) );
              buffers.push( this.writeRSADD( NWCompileDataTypes.F ) );
              buffers.push( this.writeRSADD( NWCompileDataTypes.F ) );
            }else{
              buffers.push( this.writeRSADD( this.getDataType(prop).unary ) );
            }
          }

        }else{
          if(statement.struct_reference && statement.variable_reference){
            if(statement.value){ //assigning
              buffers.push( this.compileStatement(statement.value) as Uint8Array );
              const propertyStackPointer = (statement.struct_reference.stackPointer + statement.variable_reference.offsetPointer);
              if(statement.struct_reference.is_global){
                buffers.push( this.writeCPDOWNBP( (propertyStackPointer - this.basePointer), this.getDataTypeStackLength(statement.datatype) ) );
              }else{
                buffers.push( this.writeCPDOWNSP( (propertyStackPointer - this.stackPointer), this.getDataTypeStackLength(statement.datatype) ) );
              }
              buffers.push( this.writeMOVSP( -this.getDataTypeStackLength(statement.datatype) ) );
            }else{ //retrieving
              if(statement.struct_reference.is_global){
                buffers.push( this.writeCPTOPBP( statement.struct_reference.stackPointer - this.basePointer, statement.struct_reference.struct_reference.structDataLength ) );
              }else{
                buffers.push( this.writeCPTOPSP( statement.struct_reference.stackPointer - this.stackPointer, statement.struct_reference.struct_reference.structDataLength ) );
              }
              buffers.push( 
                this.writeDESTRUCT( 
                  statement.struct_reference.struct_reference.structDataLength, 
                  statement.variable_reference.offsetPointer, 
                  this.getDataTypeStackLength( statement.variable_reference.datatype ) 
                )
              );
            }
          }
        }
      }else{
        if(statement.declare === true){
          statement.stackPointer = this.stackPointer;
          statement.is_global = this.basePointerWriting;
          /** `const` scalars carry no runtime stack slot — matches BioWare toolchain (literal folded at references). */
          if(statement.is_const && statement.datatype.value != 'vector' && statement.datatype.value != 'struct'){
            return concatBuffers(buffers);
          }
          if(statement.datatype.value == 'vector'){
            buffers.push( this.writeRSADD( NWCompileDataTypes.F ) );
            buffers.push( this.writeRSADD( NWCompileDataTypes.F ) );
            buffers.push( this.writeRSADD( NWCompileDataTypes.F ) );
          }else{
            buffers.push( this.writeRSADD( statement.datatype.unary ) );
          }
          if(statement.value){
            buffers.push( this.compileStatement(statement.value) as Uint8Array );
            buffers.push( this.writeCPDOWNSP( (statement.stackPointer - this.stackPointer), this.getDataTypeStackLength(statement.datatype) ) );
            buffers.push( this.writeMOVSP( -this.getDataTypeStackLength(statement.datatype) ) );
          }
        }else{
          if(statement.value){ //assigning
            buffers.push( this.compileStatement(statement.value) as Uint8Array );
            if(statement.variable_reference.is_global){
              buffers.push( this.writeCPDOWNBP( (statement.variable_reference.stackPointer - this.basePointer), this.getDataTypeStackLength(statement.datatype) ) );
            }else if(statement.variable_reference.type == 'argument'){
              const arg_stack_pointer = (this.stackPointer - this.scope.block.preStatementsStackPointer) + statement.variable_reference.stackPointer;
              buffers.push( this.writeCPDOWNSP( -arg_stack_pointer, this.getDataTypeStackLength(statement.datatype) ) );
            }else{
              buffers.push( this.writeCPDOWNSP( (statement.variable_reference.stackPointer - this.stackPointer), this.getDataTypeStackLength(statement.datatype) ) );
            }
            buffers.push( this.writeMOVSP( -this.getDataTypeStackLength(statement.datatype) ) );
          }else{ //retrieving
            const varRef = statement.variable_reference;
            if(statement.is_global){
              const lit = this.getConstantLiteral(varRef);
              if(lit){
                buffers.push( this.compileLiteral( lit ) );
              }else if(varRef){
                buffers.push( this.writeCPTOPBP( varRef.stackPointer - this.basePointer, this.getDataTypeStackLength(statement.datatype) ) );
              }
            }else if(varRef){
              const localConstLit = varRef.is_const ? this.getConstLocalLiteral(varRef) : undefined;
              if(localConstLit){
                buffers.push( this.compileLiteral(localConstLit) );
              }else if(varRef.is_engine_constant){
                const lit = this.getConstantLiteral(varRef);
                if(lit){
                  buffers.push( this.compileLiteral( lit ) );
                }else{
                  // fallback to stack copy if somehow not literal
                  buffers.push( this.writeCPTOPSP( this.getLocalStackOffset(varRef), this.getDataTypeStackLength(statement.datatype) ) );
                }
              }else if(varRef.type == 'argument'){
                const arg_stack_pointer = (this.stackPointer - this.scope.block.preStatementsStackPointer) + varRef.stackPointer;
                buffers.push( this.writeCPTOPSP( -arg_stack_pointer, this.getDataTypeStackLength(statement.datatype) ) );
              }else{
                if(varRef.is_global){
                  buffers.push( this.writeCPTOPBP( varRef.stackPointer - this.basePointer, this.getDataTypeStackLength(statement.datatype) ) );
                }else{
                  buffers.push( this.writeCPTOPSP( this.getLocalStackOffset(varRef), this.getDataTypeStackLength(statement.datatype) ) );
                }
              }

              if(statement.type == 'variable_reference' && statement.terminated){
                buffers.push( this.writeMOVSP( -this.getDataTypeStackLength(statement.datatype) ) );
              }
            }
          }
        }
      }
    }
    return concatBuffers(buffers);
  }

  compileAssign( statement: any ){
    const buffers: Uint8Array[] = [];
    if(statement && statement.type == 'assign'){
      if(statement.left.type != 'variable_reference' && statement.left.type != 'property'){
        throw 'Invalid left type for assign: Must be a variable reference or property';
      }
      const left = statement.left;
      const right = statement.right;
      const opVal: string =
        typeof statement.operator?.value === 'string' ? statement.operator.value : '=';

      if(opVal !== '='){
        const compoundBuf =
          left.type === 'variable_reference'
            ? this.compileCompoundAssignVariable(statement, opVal)
            : this.compileCompoundAssignProperty(statement, opVal);
        return compoundBuf;
      }

      if(left.type == 'property'){
        const varRef = left.left.variable_reference;
        const isGlobal = varRef?.is_global;
        const propRef = left.property_reference;
        buffers.push( this.compileStatement(right) as Uint8Array );
        // Size follows statement.datatype (incl. vector = 12 bytes / 3 floats).
        if(isGlobal){
          buffers.push( this.writeCPDOWNBP( (varRef.stackPointer - this.basePointer) + propRef.offsetPointer, this.getDataTypeStackLength(statement.datatype) ) );
        }else{
          buffers.push( this.writeCPDOWNSP( this.getLocalStackOffset(varRef) + propRef.offsetPointer, this.getDataTypeStackLength(statement.datatype) ) );
        }
      }else{
        const varRef = left.variable_reference;
        buffers.push( this.compileStatement(right) as Uint8Array );
        if(varRef.is_global){
          buffers.push( this.writeCPDOWNBP( (varRef.stackPointer - this.basePointer), this.getDataTypeStackLength(statement.datatype) ) );
        }else{
          buffers.push( this.writeCPDOWNSP( this.getLocalStackOffset(varRef), this.getDataTypeStackLength(statement.datatype) ) );
        }
      }
      if(this.isValueDiscarded(statement)){
        buffers.push( this.writeMOVSP( -this.getDataTypeStackLength(statement.datatype) ) );
      }
    }
    return concatBuffers(buffers);
  }

  /**
   * Compound assign RHS bytecode using the same emitter as binary ops (load left + load right + op).
   */
  private compileCompoundAssignRhsBytecode( statement: any, opVal: string ): Uint8Array {
    const lo = statement.left;
    const ro = statement.right;
    switch (opVal) {
      case '+=':
        return this.compileAdd({ type: 'add', left: lo, right: ro, operator: { type: 'operator', value: '+' } });
      case '-=':
        return this.compileSub({ type: 'sub', left: lo, right: ro, operator: { type: 'operator', value: '-' } });
      case '*=':
        return this.compileMul({ type: 'mul', left: lo, right: ro, operator: { type: 'operator', value: '*' } });
      case '/=':
        return this.compileDiv({ type: 'div', left: lo, right: ro, operator: { type: 'operator', value: '/' } });
      case '%=':
        return this.compileMod({ type: 'mod', left: lo, right: ro, operator: { type: 'operator', value: '%' } });
      case '|=':
        return this.compileINCOR({ type: 'incor', left: lo, right: ro, operator: { type: 'operator', value: '|' } });
      case '^=':
        return this.compileEXCOR({ type: 'xor', left: lo, right: ro, operator: { type: 'operator', value: '^' } });
      case '&=':
        return this.compileBOOLAND({ type: 'booland', left: lo, right: ro, operator: { type: 'operator', value: '&' } });
      default:
        console.error(`compileCompoundAssignRhsBytecode: unsupported compound op ${ opVal }`);
        return new Uint8Array(0);
    }
  }

  /**
   * Compound assign for scalar locals/globals: CPTOP dup, RHS, arithmetic, store, peel.
   */
  private compileCompoundAssignVariable( statement: any, opVal: string ): Uint8Array {
    const buffers: Uint8Array[] = [];
    const varRef = statement.left.variable_reference;
    const ds = this.getDataTypeStackLength(statement.datatype);

    try {
      const ldu = this.getDataType(statement.left).unary;
      const rdu = this.getDataType(statement.right).unary;

      let useDupPattern = true;
      if (opVal === '+=' || opVal === '-=' || opVal === '|=' || opVal === '^=' || opVal === '&='){
        useDupPattern = ldu === NWCompileDataTypes.I && rdu === NWCompileDataTypes.I;
      } else if (opVal === '*=' || opVal === '/='){
        useDupPattern =
          (ldu === NWCompileDataTypes.I && rdu === NWCompileDataTypes.I) ||
          (ldu === NWCompileDataTypes.I && rdu === NWCompileDataTypes.F) ||
          (ldu === NWCompileDataTypes.F && rdu === NWCompileDataTypes.I) ||
          (ldu === NWCompileDataTypes.F && rdu === NWCompileDataTypes.F);
      } else if (opVal === '%='){
        useDupPattern = ldu === NWCompileDataTypes.I && rdu === NWCompileDataTypes.I;
      } else{
        useDupPattern = false;
      }

      const saveLen = buffers.length;

      if(useDupPattern){
        if(varRef.is_global){
          buffers.push(this.writeCPTOPBP(varRef.stackPointer - this.basePointer, ds));
        }else{
          buffers.push(this.writeCPTOPSP(this.getLocalStackOffset(varRef), ds));
        }
        buffers.push(this.compileStatement(statement.right) as Uint8Array);

        let opEmitted = false;
        switch (opVal) {
          case '+=':
            if(ldu===NWCompileDataTypes.I&&rdu===NWCompileDataTypes.I){ buffers.push(this.writeADD(NWCompileDataTypes.II)); opEmitted = true; }
            else if(ldu===NWCompileDataTypes.I&&rdu===NWCompileDataTypes.F){ buffers.push(this.writeADD(NWCompileDataTypes.IF)); opEmitted = true; }
            else if(ldu===NWCompileDataTypes.F&&rdu===NWCompileDataTypes.I){ buffers.push(this.writeADD(NWCompileDataTypes.FI)); opEmitted = true; }
            else if(ldu===NWCompileDataTypes.F&&rdu===NWCompileDataTypes.F){ buffers.push(this.writeADD(NWCompileDataTypes.FF)); opEmitted = true; }
            break;
          case '-=':
            if(ldu===NWCompileDataTypes.I&&rdu===NWCompileDataTypes.I){ buffers.push(this.writeSUB(NWCompileDataTypes.II)); opEmitted = true; }
            else if(ldu===NWCompileDataTypes.I&&rdu===NWCompileDataTypes.F){ buffers.push(this.writeSUB(NWCompileDataTypes.IF)); opEmitted = true; }
            else if(ldu===NWCompileDataTypes.F&&rdu===NWCompileDataTypes.I){ buffers.push(this.writeSUB(NWCompileDataTypes.FI)); opEmitted = true; }
            else if(ldu===NWCompileDataTypes.F&&rdu===NWCompileDataTypes.F){ buffers.push(this.writeSUB(NWCompileDataTypes.FF)); opEmitted = true; }
            break;
          case '*=':
            if(ldu===NWCompileDataTypes.I&&rdu===NWCompileDataTypes.I){ buffers.push(this.writeMUL(NWCompileDataTypes.II)); opEmitted = true; }
            else if(ldu===NWCompileDataTypes.I&&rdu===NWCompileDataTypes.F){ buffers.push(this.writeMUL(NWCompileDataTypes.IF)); opEmitted = true; }
            else if(ldu===NWCompileDataTypes.F&&rdu===NWCompileDataTypes.I){ buffers.push(this.writeMUL(NWCompileDataTypes.FI)); opEmitted = true; }
            else if(ldu===NWCompileDataTypes.F&&rdu===NWCompileDataTypes.F){ buffers.push(this.writeMUL(NWCompileDataTypes.FF)); opEmitted = true; }
            break;
          case '/=':
            if(ldu===NWCompileDataTypes.I&&rdu===NWCompileDataTypes.I){ buffers.push(this.writeDIV(NWCompileDataTypes.II)); opEmitted = true; }
            else if(ldu===NWCompileDataTypes.I&&rdu===NWCompileDataTypes.F){ buffers.push(this.writeDIV(NWCompileDataTypes.IF)); opEmitted = true; }
            else if(ldu===NWCompileDataTypes.F&&rdu===NWCompileDataTypes.I){ buffers.push(this.writeDIV(NWCompileDataTypes.FI)); opEmitted = true; }
            else if(ldu===NWCompileDataTypes.F&&rdu===NWCompileDataTypes.F){ buffers.push(this.writeDIV(NWCompileDataTypes.FF)); opEmitted = true; }
            break;
          case '%=':
            buffers.push(this.writeMODII());
            opEmitted = true;
            break;
          case '|=':
            buffers.push(this.writeINCORII());
            opEmitted = true;
            break;
          case '^=':
            buffers.push(this.writeEXCORII());
            opEmitted = true;
            break;
          case '&=':
            buffers.push(this.writeBOOLANDII());
            opEmitted = true;
            break;
        }
        if(!opEmitted){
          while(buffers.length > saveLen) buffers.pop();
          buffers.push(this.compileCompoundAssignRhsBytecode(statement, opVal));
        }
      }else{
        buffers.push(this.compileCompoundAssignRhsBytecode(statement, opVal));
      }
    }catch{
      buffers.length = 0;
      buffers.push(this.compileCompoundAssignRhsBytecode(statement, opVal));
    }

    if(varRef.is_global){
      buffers.push(this.writeCPDOWNBP(varRef.stackPointer - this.basePointer, ds));
    }else{
      buffers.push(this.writeCPDOWNSP(this.getLocalStackOffset(varRef), ds));
    }
    if(this.isValueDiscarded(statement)){
      buffers.push(this.writeMOVSP(-ds));
    }
    return concatBuffers(buffers);
  }

  /** Property compound: evaluate full binary LHS/RHS bytecode then store slot (prior behavior). */
  private compileCompoundAssignProperty( statement: any, opVal: string ): Uint8Array {
    const buffers: Uint8Array[] = [];
    const left = statement.left;
    const varRef = left.left.variable_reference;
    const isGlobal = varRef?.is_global;
    const propRef = left.property_reference;
    const ds = this.getDataTypeStackLength(statement.datatype);
    buffers.push(this.compileCompoundAssignRhsBytecode(statement, opVal));
    if(isGlobal){
      buffers.push(this.writeCPDOWNBP((varRef.stackPointer - this.basePointer) + propRef.offsetPointer, ds));
    }else{
      buffers.push(this.writeCPDOWNSP(this.getLocalStackOffset(varRef) + propRef.offsetPointer, ds));
    }
    if(this.isValueDiscarded(statement)){
      buffers.push(this.writeMOVSP(-ds));
    }
    return concatBuffers(buffers);
  }

  /**
   * An assignment or ++/-- leaves its value on the stack. Only a statement of its own drops it;
   * used inside an expression (`(j = F()) >= 0`, `x = i++`) the value is the operand.
   */
  private isValueDiscarded( statement: any ): boolean {
    if(this.getCurrentScope()?.consumingValue) return false;
    return statement?.statement_context === 'statement';
  }

  // Normalize an engine constant into a literal node the emitter understands.
  // Returns undefined if it cannot be resolved as a literal.
  getConstantLiteral(constant: any){
    if(!constant) return undefined;
    // If already a literal node, return as-is
    if(constant.value && constant.value.type === 'literal') return constant.value;
    // Negative constants such as `int NPC_PLAYER = -1;` arrive as a negated literal
    const negated = constant.value?.type === 'neg' ? constant.value.value : undefined;
    if(negated?.type === 'literal' && typeof negated.value === 'number'){
      return { ...negated, value: -negated.value };
    }
    // If value is a primitive number/string, wrap it as a literal with the constant's datatype
    if(typeof constant.value === 'number' || typeof constant.value === 'string'){
      return {
        type: 'literal',
        datatype: constant.datatype,
        value: constant.value
      };
    }
    return undefined;
  }

  /** Local `const int/float/string` initializer from the binding node (semantic pass materializes literal RHS). */
  private getConstLocalLiteral(declBinding: any): any | undefined {
    if(!declBinding?.is_const || !declBinding.value) return undefined;
    const v = declBinding.value;
    if(v.type === 'literal') return v;
    return undefined;
  }

  /**
   * Compile a struct statement
   *
   * This is used when declaring a struct
   *
   * @param statement - The struct statement to compile
   * @returns The compiled struct statement as a Uint8Array
   */
  compileStruct( statement: any ){
    const buffers: Uint8Array[] = [];
    if(statement && statement.type == 'struct'){
      statement.stackPointer = this.stackPointer;
      statement.is_global = this.basePointerWriting;
      statement.structDataLength = 0;
      for(let i = 0; i < statement.properties.length; i++){
        const prop = statement.properties[i];
        prop.stackPointer = this.stackPointer;
        prop.offsetPointer = statement.structDataLength;
        if(prop.datatype.value == 'vector'){
          // commented this out because we don't add struct definitions to the stack
          // buffers.push(this.writeRSADD(NWCompileDataTypes.F));
          // buffers.push(this.writeRSADD(NWCompileDataTypes.F));
          // buffers.push(this.writeRSADD(NWCompileDataTypes.F));
          statement.structDataLength += 12;
        }else{
          // commented this out because we don't add struct definitions to the stack
          // buffers.push(this.writeRSADD(prop.datatype.unary));
          statement.structDataLength += 4;
        }
      }
    }
    return concatBuffers(buffers);
  }

  /**
   * Stack-relative offset of a local or parameter for CPTOPSP / CPDOWNSP / INCISP / DECISP.
   * Parameters sit below the function's locals, so they are reached from the block's starting depth.
   */
  getLocalStackOffset( varRef: any ): number {
    if(varRef?.type == 'argument'){
      return -((this.stackPointer - this.scope.block.preStatementsStackPointer) + varRef.stackPointer);
    }
    const offset = varRef.stackPointer - this.stackPointer;
    if(offset >= 0){
      // Only reachable on the enhanced target, where each case's locals are popped when it ends.
      this.errors.push({
        type: 'compile',
        message: `[${varRef.name ?? 'variable'}] is not on the stack here; it was declared in an earlier case of this switch`,
        statement: varRef,
        offender: varRef,
      });
    }
    return offset;
  }

  /**
   * Compile a struct property statement
   *
   * This is used when accessing a property of a struct
   *
   * @param statement - The property statement to compile
   * @returns The compiled property statement as a Uint8Array
   */
  compileStructProperty( statement: any ){
    const buffers: Uint8Array[] = [];
    if(statement && statement.type == 'property'){
      const left = statement.left;
      const varRef = left.variable_reference;
      const propRef = statement.property_reference;
      const propOffset = propRef.offsetPointer;
      const propSize = this.getDataTypeStackLength(propRef.datatype);
      // A vector component reads like a struct field of a 12-byte vector.
      const structDataLength = varRef.struct_reference?.structDataLength || this.getDataTypeStackLength(varRef.datatype) || 0;
      if(varRef.is_global){
        const offset = (varRef.stackPointer - this.basePointer);
        buffers.push( this.writeCPTOPBP( offset, structDataLength ) );
      }else{
        const offset = this.getLocalStackOffset(varRef);
        buffers.push( this.writeCPTOPSP( offset, structDataLength ) );
      }
      buffers.push( this.writeDESTRUCT( structDataLength, propOffset, propSize ) );
    }
    return concatBuffers(buffers);
  }

  compileArgument( statement: any ){
    const buffers: Uint8Array[] = [];
    if(statement && statement.type == 'argument'){
      buffers.push( this.compileStatement(statement.value) as Uint8Array );
    }
    return concatBuffers(buffers);
  }

  compileReturn( statement: any ){
    const buffers: Uint8Array[] = [];

    //cache the stack pointer
    const sp = this.stackPointer;

    //Get the size of the return value of this block
    const nReturnDataSize = this.getStatementDataTypeSize(this.scope.block);
    //Push the return value to the stack if we have one
    if(statement.value){
      const currentScope = this.getCurrentScope();
      currentScope.consumingValue = true;
      buffers.push( this.compileStatement( statement.value ) as Uint8Array );
      currentScope.consumingValue = false;
      const returnStackOffset = this.scope.block.returnStackPointer;
      const blockStackOffset = (this.stackPointer - this.scope.block.preStatementsStackPointer);
      const returnStackPointer = returnStackOffset - blockStackOffset;
      //Copy the return value down to the return value pointer of this block
      buffers.push( this.writeCPDOWNSP( returnStackPointer, nReturnDataSize ) );
    }

    //Clear the stack
    const stackOffset = (this.stackPointer - this.scope.block.preStatementsStackPointer);
    if(stackOffset > 0){
      buffers.push( this.writeMOVSP( -stackOffset ) );
      this.stackPointer += stackOffset;
    }else if(stackOffset < 0){
      console.warn(`${this.scope.block.name}: stack offset is less than 0, this should not happen: ${stackOffset}`);
    }

    //Jump to unified function tail: RETN for no-arg procs, or arg MOVSP for subroutines with parameters (see compileFunction).
    const jmpInstrStart = this.bytesWritten;
    buffers.push( this.writeJMP( NWScriptCompiler.REL32_SENTINEL ) );
    (this.scope.block as CompilerFunctionNode).pendingReturnTailJmpStarts!.push(jmpInstrStart);

    //clear the return data off the stack
    // - This is ignored because of the previous JMP
    if(nReturnDataSize){
      buffers.push( this.writeMOVSP(-nReturnDataSize) );
    }

    //restore the stack pointer
    this.stackPointer = sp;

    return concatBuffers(buffers);
  }

  compileFunction( block: CompilerFunctionNode ): Uint8Array {
    const buffers: Uint8Array[] = [];
    this.scopePush( new NWScriptScope() );
    this.scope.block = block;
    block.pendingReturnTailJmpStarts = [];
    
    //store the position of the stack pointer so it can be restored at the end of this block
    const storeSP = this.stackPointer;
    (block as any).frameBaseStackPointer = storeSP;

    //byte offset to the start of this function block
    block.block_start = this.scope.bytes_written;

    //return data stack size
    const nReturnDataSize = this.getStatementDataTypeSize(this.scope.block);

    //get the total stacksize of all the function arguments
    let nArgumentDataSize = 0;
    if(block.arguments.length){
      for(let i = 0; i < block.arguments.length; i++){
        const arg: any = block.arguments[i];
        arg.index = i;
        arg.datasize = (this.getStatementDataTypeSize(arg)) || 4;
        nArgumentDataSize += arg.datasize;
        arg.stackPointer = nArgumentDataSize;
        this.stackPointer += arg.datasize;
      }
      block.argumentsStackPointer = -nArgumentDataSize;
    }else{
      block.argumentsStackPointer = 0;
    }
    block.returnStackPointer = -(nArgumentDataSize + nReturnDataSize);

    // Frame base = simulated SP after caller prelude (e.g. StartingConditional thunk RSADDI) and argument slots.
    // Do not add nReturnDataSize again here — the entry thunk already reserved the int return word on the stack.
    block.preStatementsStackPointer = this.stackPointer;

    //byte offset to the end of this function block
    block.block_start_jmp = this.scope.bytes_written;

    for(let i = 0; i < block.statements.length; i++){
      const stmt = block.statements[i];
      if(stmt && typeof stmt === 'object'){
        (stmt as any).statement_context = 'statement';
      }
      buffers.push( this.compileStatement( stmt ) as Uint8Array );
    }

    block.postStatementsStackPointer = this.stackPointer;

    //byte offset to the end of this function block
    block.block_end_jmp = this.scope.bytes_written;

    //-----------------------------------------//
    // Clean up the block stack before exiting
    //-----------------------------------------//

    //removing any left over local variables created by this function
    const stackOffset = (block.postStatementsStackPointer - block.preStatementsStackPointer);
    if(stackOffset > 0){
      buffers.push( this.writeMOVSP(-stackOffset));
    }else if(stackOffset < 0){
      console.warn(`${block.name}: stack offset is less than 0, this should not happen: ${stackOffset}`);
    }

    const afterLocalsOpcodePc = this.bytesWritten;

    //clear arguments off the stack after the jmp marker because RETURN statements don't clear the arguments off the stack it is done here
    if(nArgumentDataSize){
      buffers.push( this.writeMOVSP(-nArgumentDataSize) );
    }

    const retnOpcodePc = this.bytesWritten;
    buffers.push( this.writeRETN() );

    /** No-arg functions: patches return JMPs to RETN (skips epilogue MOVSP). With args, jump to arg MOVSP. */
    const returnTailTargetPc = nArgumentDataSize > 0 ? afterLocalsOpcodePc : retnOpcodePc;
    block.retn_jmp = retnOpcodePc;

    for(const instrStart of block.pendingReturnTailJmpStarts ?? []){
      this.enqueueRel32BranchFixup(instrStart, returnTailTargetPc);
    }
    block.pendingReturnTailJmpStarts = [];

    block.blockSize = concatBuffers(buffers).length;

    //restore the stack pointer to where it was before this function was compiled
    this.stackPointer = storeSP;
    this.scopePop();

    return concatBuffers(buffers);
  }

  compileFunctionCall( statement: any ){
    const buffers: Uint8Array[] = [];
    
    if(statement && statement.type == "function_call"){
      //RETURNTYPE
      if(statement.function_reference.returntype){
        if(statement.function_reference.returntype.value != 'void'){
          //only call RSADD if this function has a return value and it isn't an engine routine
          if(!statement.function_reference.is_engine_action){
            if(statement.function_reference.returntype.unary == NWCompileDataTypes.V){
              buffers.push( this.writeRSADD(NWCompileDataTypes.F) );
              buffers.push( this.writeRSADD(NWCompileDataTypes.F) );
              buffers.push( this.writeRSADD(NWCompileDataTypes.F) );
            }else{
              buffers.push( this.writeRSADD(statement.function_reference.returntype.unary) );
            }
          }
        }
      }

      //ARGUMENTS
      const _arguments = statement.arguments.slice(0).reverse();
      const __arguments = statement.function_reference.arguments.slice(0).reverse();
      let argumentsDataSize = 0;
      for(let i = 0; i < __arguments.length; i++){
        let arg = _arguments[i];
        const arg_ref = __arguments[i];

        if(!arg){
          throw 'missing argument';
        }

        if(arg_ref.datatype.value == 'action'){
          buffers.push(
            this.writeSTORE_STATE(
              this.globalsBytes,
              this.getStoreStateSpDepthBytes(),
            ),
          );
          buffers.push(
            this.writeJMP( 
              this.getInstructionLength(OP_JMP) + 
              this.getStatementLength( arg ) + 
              this.getInstructionLength(OP_RETN) 
            ) 
          );
          // const ssScope = new NWScriptScope;
          // this.scopePush(ssScope);
          buffers.push( this.compileStatement(arg) as Uint8Array );
          // this.scopePop;
          buffers.push( this.writeRETN() );
        }else{
          buffers.push( this.compileStatement(arg) as Uint8Array );
        }
        argumentsDataSize += (this.getStatementDataTypeSize(arg));
      }

      /**
       * ENGINE ROUTINE CALL
       */
      if(statement.action_id >= 0)
      {
        const returnSize = this.getDataTypeStackLength(statement.function_reference.returntype);
        buffers.push( this.writeACTION(0x00, statement.action_id, statement.arguments.length, returnSize, argumentsDataSize) );
      }
      /**
       * LOCAL FUNCTION CALL
       */
      else
      { 
        const funcRef = this.program?.functions.find( (f: any) => f.name == statement.function_reference.name ) as CompilerFunctionNode | undefined;
        const jmpSite = this.bytesWritten;
        buffers.push( this.writeJSR( 0 ) );
        if(funcRef && !this.freezeBytesWritten){
          this.jsrFixups.push({ jmpSite, callee: funcRef });
        }
        this.stackPointer -= argumentsDataSize;
      }

      // If this call returns a value but is used as a stand-alone statement, drop it now
      const retSize = this.getDataTypeStackLength(statement.function_reference.returntype);
      if(retSize && statement.statement_context === 'statement'){
        buffers.push( this.writeMOVSP( -retSize ) );
      }
    }
    
    return concatBuffers(buffers);
  }

  compileAnonymousBlock( statement: any ){
    const buffers: Uint8Array[] = [];

    if(statement && statement.type == 'block'){
      statement.block_start = this.scope.bytes_written;

      statement.preStatementsSPCache = this.stackPointer;
      for(let i = 0; i < statement.statements.length; i++){
        const stmt = statement.statements[i];
        if(stmt && typeof stmt === 'object'){
          (stmt as any).statement_context = 'statement';
        }
        buffers.push( this.compileStatement( stmt ) as Uint8Array );
      }

      const stackElementsToRemove = this.stackPointer - statement.preStatementsSPCache;
      if(stackElementsToRemove > 0){
        buffers.push( this.writeMOVSP( -stackElementsToRemove ) );
      }

      statement.block_end = this.scope.bytes_written;
    }
    return concatBuffers(buffers);
  }

  compileAdd( statement: any ){
    const buffers: Uint8Array[] = [];
    if(statement && statement.type == 'add'){
      const leftBuf = this.compileStatement(statement.left) as Uint8Array;
      buffers.push( leftBuf );

      // Fallback: if left did not emit bytes (e.g., variable_reference not pushed), push it now
      if(leftBuf.length === 0){
        const varRef = statement.left?.variable_reference;
        const dtSize = this.getStatementDataTypeSize(statement.left);
        if(varRef && typeof varRef.stackPointer === 'number'){
          if(varRef.is_global){
            buffers.push( this.writeCPTOPBP( varRef.stackPointer - this.basePointer, dtSize ) );
          }else{
            buffers.push( this.writeCPTOPSP( this.getLocalStackOffset(varRef), dtSize ) );
          }
        }else if(typeof statement.left?.stackPointer === 'number'){
          buffers.push( this.writeCPTOPSP( statement.left.stackPointer - this.stackPointer, dtSize ) );
        }
      }
      buffers.push( this.compileStatement(statement.right) as Uint8Array );
      if(this.getDataType(statement.left).unary == NWCompileDataTypes.I && this.getDataType(statement.right).unary == NWCompileDataTypes.I){
        buffers.push( this.writeADD( NWCompileDataTypes.II ) );
      }else if(this.getDataType(statement.left).unary == NWCompileDataTypes.I && this.getDataType(statement.right).unary == NWCompileDataTypes.F){
        buffers.push( this.writeADD( NWCompileDataTypes.IF ) );
      }else if(this.getDataType(statement.left).unary == NWCompileDataTypes.F && this.getDataType(statement.right).unary == NWCompileDataTypes.I){
        buffers.push( this.writeADD( NWCompileDataTypes.FI ) );
      }else if(this.getDataType(statement.left).unary == NWCompileDataTypes.F && this.getDataType(statement.right).unary == NWCompileDataTypes.F){
        buffers.push( this.writeADD( NWCompileDataTypes.FF ) );
      }else if(this.getDataType(statement.left).unary == NWCompileDataTypes.S && this.getDataType(statement.right).unary == NWCompileDataTypes.S){
        buffers.push( this.writeADD( NWCompileDataTypes.SS ) );
      }else if(this.getDataType(statement.left).unary == NWCompileDataTypes.V && this.getDataType(statement.right).unary == NWCompileDataTypes.V){
        buffers.push( this.writeADD( NWCompileDataTypes.VV ) );
      }else{
        //unsupported add
      }
    }
    return concatBuffers(buffers);
  }

  compileSub( statement: any ){
    const buffers: Uint8Array[] = [];
    if(statement && statement.type == 'sub'){
      buffers.push( this.compileStatement(statement.left) as Uint8Array );
      buffers.push( this.compileStatement(statement.right) as Uint8Array );
      if(this.getDataType(statement.left).unary == NWCompileDataTypes.I && this.getDataType(statement.right).unary == NWCompileDataTypes.I){
        buffers.push( this.writeSUB( NWCompileDataTypes.II ) );
      }else if(this.getDataType(statement.left).unary == NWCompileDataTypes.I && this.getDataType(statement.right).unary == NWCompileDataTypes.F){
        buffers.push( this.writeSUB( NWCompileDataTypes.IF ) );
      }else if(this.getDataType(statement.left).unary == NWCompileDataTypes.F && this.getDataType(statement.right).unary == NWCompileDataTypes.I){
        buffers.push( this.writeSUB( NWCompileDataTypes.FI ) );
      }else if(this.getDataType(statement.left).unary == NWCompileDataTypes.F && this.getDataType(statement.right).unary == NWCompileDataTypes.F){
        buffers.push( this.writeSUB( NWCompileDataTypes.FF ) );
      }else if(this.getDataType(statement.left).unary == NWCompileDataTypes.S && this.getDataType(statement.right).unary == NWCompileDataTypes.S){
        buffers.push( this.writeSUB( NWCompileDataTypes.SS ) );
      }else if(this.getDataType(statement.left).unary == NWCompileDataTypes.V && this.getDataType(statement.right).unary == NWCompileDataTypes.V){
        buffers.push( this.writeSUB( NWCompileDataTypes.VV ) );
      }else{
        //unsupported sub
      }
    }
    return concatBuffers(buffers);
  }

  compileMul( statement: any ){
    const buffers: Uint8Array[] = [];
    if(statement && statement.type == 'mul'){
      buffers.push( this.compileStatement(statement.left) as Uint8Array );
      buffers.push( this.compileStatement(statement.right) as Uint8Array );
      if(this.getDataType(statement.left).unary == NWCompileDataTypes.I && this.getDataType(statement.right).unary == NWCompileDataTypes.I){
        buffers.push( this.writeMUL( NWCompileDataTypes.II ) );
      }else if(this.getDataType(statement.left).unary == NWCompileDataTypes.I && this.getDataType(statement.right).unary == NWCompileDataTypes.F){
        buffers.push( this.writeMUL( NWCompileDataTypes.IF ) );
      }else if(this.getDataType(statement.left).unary == NWCompileDataTypes.F && this.getDataType(statement.right).unary == NWCompileDataTypes.I){
        buffers.push( this.writeMUL( NWCompileDataTypes.FI ) );
      }else if(this.getDataType(statement.left).unary == NWCompileDataTypes.F && this.getDataType(statement.right).unary == NWCompileDataTypes.F){
        buffers.push( this.writeMUL( NWCompileDataTypes.FF ) );
      }else if(this.getDataType(statement.left).unary == NWCompileDataTypes.V && this.getDataType(statement.right).unary == NWCompileDataTypes.F){
        buffers.push( this.writeMUL( NWCompileDataTypes.VF ) );
      }else if(this.getDataType(statement.left).unary == NWCompileDataTypes.F && this.getDataType(statement.right).unary == NWCompileDataTypes.V){
        buffers.push( this.writeMUL( NWCompileDataTypes.FV ) );
      }else{
        //unsupported mul
      }
    }
    return concatBuffers(buffers);
  }

  compileDiv( statement: any ){
    const buffers: Uint8Array[] = [];
    if(statement && statement.type == 'div'){
      buffers.push( this.compileStatement(statement.left) as Uint8Array );
      buffers.push( this.compileStatement(statement.right) as Uint8Array );
      if(this.getDataType(statement.left).unary == NWCompileDataTypes.I && this.getDataType(statement.right).unary == NWCompileDataTypes.I){
        buffers.push( this.writeDIV( NWCompileDataTypes.II ) );
      }else if(this.getDataType(statement.left).unary == NWCompileDataTypes.I && this.getDataType(statement.right).unary == NWCompileDataTypes.F){
        buffers.push( this.writeDIV( NWCompileDataTypes.IF ) );
      }else if(this.getDataType(statement.left).unary == NWCompileDataTypes.F && this.getDataType(statement.right).unary == NWCompileDataTypes.I){
        buffers.push( this.writeDIV( NWCompileDataTypes.FI ) );
      }else if(this.getDataType(statement.left).unary == NWCompileDataTypes.F && this.getDataType(statement.right).unary == NWCompileDataTypes.F){
        buffers.push( this.writeDIV( NWCompileDataTypes.FF ) );
      }else if(this.getDataType(statement.left).unary == NWCompileDataTypes.V && this.getDataType(statement.right).unary == NWCompileDataTypes.F){
        buffers.push( this.writeDIV( NWCompileDataTypes.VF ) );
      }else if(this.getDataType(statement.left).unary == NWCompileDataTypes.F && this.getDataType(statement.right).unary == NWCompileDataTypes.V){
        buffers.push( this.writeDIV( NWCompileDataTypes.FV ) );
      }else{
        //unsupported div
      }
    }   
    return concatBuffers(buffers);
  }

  compileMod( statement: any ){
    const buffers: Uint8Array[] = [];
    if(statement && statement.type == 'mod'){
      buffers.push( this.compileStatement(statement.left) as Uint8Array );
      buffers.push( this.compileStatement(statement.right) as Uint8Array );
      if(this.getDataType(statement.left).unary == NWCompileDataTypes.I && this.getDataType(statement.right).unary == NWCompileDataTypes.I){
        buffers.push( this.writeMODII() );
      }else{
        // NSS modulus is int/int only (semantic pass enforces); fall through otherwise
      }
    }
    return concatBuffers(buffers);
  }

  compileCompare( statement: any ){
    const buffers: Uint8Array[] = [];
    if(statement && statement.type == 'compare'){
      /** Deferred rel32 patches for logical && / || short-circuit JZ placeholders. */
      let logicalAndJZSite = -1;
      let logicalOrJZLeftSite = -1;
      let logicalOrJZRightSite = -1;
      const R = NWScriptCompiler.REL32_SENTINEL;

      const inferUnaryNode = (node: any): number | undefined => {
        if(!node) return undefined;
        if(node.datatype?.unary !== undefined) return node.datatype.unary;
        const dt = this.getDataType(node);
        if(dt?.unary !== undefined) return dt.unary;
        if(node.type === 'literal' && node.datatype?.unary !== undefined) return node.datatype.unary;
        return undefined;
      };
      let lGuess = inferUnaryNode(statement.left);
      let rGuess = inferUnaryNode(statement.right);
      if(!lGuess && rGuess === NWCompileDataTypes.I) lGuess = NWCompileDataTypes.I;
      if(!rGuess && lGuess === NWCompileDataTypes.I) rGuess = NWCompileDataTypes.I;

      const leftBuf = this.compileStatement(statement.left) as Uint8Array;
      buffers.push( leftBuf );

      // Ensure left operand is on stack if it's a variable reference and nothing was emitted
      if(statement.left?.type === 'variable_reference' && leftBuf.length === 0){
        const varRef = statement.left.variable_reference;
        const dtSize = this.getDataTypeStackLength(
          statement.left.datatype ||
          varRef?.datatype ||
          this.getDataType(statement.left)
        );
        if(varRef && typeof varRef.stackPointer === 'number'){
          if(varRef.is_global){
            buffers.push( this.writeCPTOPBP( varRef.stackPointer - this.basePointer, dtSize ) );
          }else{
            buffers.push( this.writeCPTOPSP( this.getLocalStackOffset(varRef), dtSize ) );
          }
        }else if(typeof statement.left?.stackPointer === 'number'){
          buffers.push( this.writeCPTOPSP( statement.left.stackPointer - this.stackPointer, dtSize ) );
        }
      }

      if(statement.type == 'compare'){
        if(statement.operator.value == '||'){
          if(lGuess == NWCompileDataTypes.I && rGuess === NWCompileDataTypes.I){
            buffers.push( this.writeCPTOPSP(-4) );
            logicalOrJZLeftSite = this.bytesWritten;
            buffers.push( this.writeJZ(R) );
            buffers.push( this.writeCPTOPSP(-4) );
            logicalOrJZRightSite = this.bytesWritten;
            if(this.quirks.logicalOrDeadJz){
              // Retail: JZ on a copy of a true value is never taken, so rhs always runs.
              buffers.push( this.writeJZ(R) );
            }else{
              // Enhanced: jump straight to LOGORII with lhs and its true copy on the stack.
              buffers.push( this.writeJMP(R) );
              // rhs is reached only from the first JZ, which already popped its copy.
              this.stackPointer -= 4;
            }
            statement.jz_1 = this.scope.bytes_written;
            this.enqueueRel32BranchFixup(logicalOrJZLeftSite, this.bytesWritten);
          }
        }else if(statement.operator.value == '&&'){
          if(lGuess == NWCompileDataTypes.I && rGuess === NWCompileDataTypes.I){
            buffers.push( this.writeCPTOPSP(-4) );
            logicalAndJZSite = this.bytesWritten;
            buffers.push( this.writeJZ(R) );
          }
        }
      }

      buffers.push( this.compileStatement(statement.right) as Uint8Array );

      let lUnary = inferUnaryNode(statement.left);
      let rUnary = inferUnaryNode(statement.right);

      // Fallback: if one side is int and the other is unknown, assume int
      if(!lUnary && rUnary === NWCompileDataTypes.I) lUnary = NWCompileDataTypes.I;
      if(!rUnary && lUnary === NWCompileDataTypes.I) rUnary = NWCompileDataTypes.I;

      const aggregateCompareSize =
        (statement.operator.value == '==' || statement.operator.value == '!=')
          ? this.getAggregateCompareSize(statement.left, statement.right)
          : undefined;

      if(aggregateCompareSize !== undefined){
        // Vectors and structs compare field by field: EQUALTT/NEQUALTT with the operand size.
        buffers.push(
          statement.operator.value == '=='
            ? this.writeEQUAL(NWCompileDataTypes.TT, aggregateCompareSize)
            : this.writeNEQUAL(NWCompileDataTypes.TT, aggregateCompareSize)
        );
      }else if(statement.operator.value == '=='){
        if(lUnary == NWCompileDataTypes.I && rUnary == NWCompileDataTypes.I){
          buffers.push( this.writeEQUAL(NWCompileDataTypes.II) );
        }else if(lUnary == NWCompileDataTypes.F && rUnary == NWCompileDataTypes.F){
          buffers.push( this.writeEQUAL(NWCompileDataTypes.FF) );
        }else if(lUnary == NWCompileDataTypes.S && rUnary == NWCompileDataTypes.S){
          buffers.push( this.writeEQUAL(NWCompileDataTypes.SS) );
        }else if(lUnary == NWCompileDataTypes.O && rUnary == NWCompileDataTypes.O){
          buffers.push( this.writeEQUAL(NWCompileDataTypes.OO) );
        }else{
          const engine_type_left = lUnary;
          const engine_type_right = rUnary;
          if( engine_type_left !== undefined && engine_type_right !== undefined &&
              (engine_type_left >= 0x10 && engine_type_left <= 0x1F) && (engine_type_right >= 0x10 && engine_type_right <= 0x1F) ){
            if(engine_type_left == engine_type_right){
              const engine_type_index = engine_type_left - 0x10;
              buffers.push( this.writeEQUAL(NWEngineTypeBinaryTypeOffset + engine_type_index) );
            }else{
              this.reportUnsupportedCompare('EQUAL', statement);
            }
          }else{
            this.reportUnsupportedCompare('EQUAL', statement);
          }
        }
      }else if(statement.operator.value == '!='){
        if(lUnary == NWCompileDataTypes.I && rUnary == NWCompileDataTypes.I){
          buffers.push( this.writeNEQUAL(NWCompileDataTypes.II) );
        }else if(lUnary == NWCompileDataTypes.F && rUnary == NWCompileDataTypes.F){
          buffers.push( this.writeNEQUAL(NWCompileDataTypes.FF) );
        }else if(lUnary == NWCompileDataTypes.S && rUnary == NWCompileDataTypes.S){
          buffers.push( this.writeNEQUAL(NWCompileDataTypes.SS) );
        }else if(lUnary == NWCompileDataTypes.O && rUnary == NWCompileDataTypes.O){
          buffers.push( this.writeNEQUAL(NWCompileDataTypes.OO) );
        }else{
          const engine_type_left = lUnary;
          const engine_type_right = rUnary;
          if( engine_type_left !== undefined && engine_type_right !== undefined &&
              (engine_type_left >= 0x10 && engine_type_left <= 0x1F) && (engine_type_right >= 0x10 && engine_type_right <= 0x1F) ){
            if(engine_type_left == engine_type_right){
              const engine_type_index = engine_type_left - 0x10;
              buffers.push( this.writeNEQUAL(NWEngineTypeBinaryTypeOffset + engine_type_index) );
            }else{
              this.reportUnsupportedCompare('NEQUAL', statement);
            }
          }else{
            this.reportUnsupportedCompare('NEQUAL', statement);
          }
        }
      }else if(statement.operator.value == '&&'){
        if(lUnary == NWCompileDataTypes.I && rUnary == NWCompileDataTypes.I){
          buffers.push( this.writeLOGANDII() );
          statement.jz_2 = this.scope.bytes_written;
          if(logicalAndJZSite >= 0){
            this.enqueueRel32BranchFixup(logicalAndJZSite, this.bytesWritten);
          }
        }else{
          //ERROR: unsupported datatypes to compare
          console.error('Unsupported: LOGANDII datatypes', this.getDataType(statement.left), this.getDataType(statement.right) );
        }
      }else if(statement.operator.value == '||'){
        if(lUnary == NWCompileDataTypes.I && rUnary == NWCompileDataTypes.I){
          statement.jz_2 = this.scope.bytes_written;
          const logOrOpcodePc = this.bytesWritten;
          buffers.push( this.writeLOGORII() );
          if(logicalOrJZRightSite >= 0){
            this.enqueueRel32BranchFixup(logicalOrJZRightSite, logOrOpcodePc);
          }
        }else{
          //ERROR: unsupported datatypes to compare
          console.error('Unsupported: LOGORII datatypes', this.getDataType(statement.left), this.getDataType(statement.right) );
        }
      }else if(statement.operator.value == '>='){
        if(lUnary == NWCompileDataTypes.I && rUnary == NWCompileDataTypes.I){
          buffers.push( this.writeGEQ(NWCompileDataTypes.II) );
        }else if(lUnary == NWCompileDataTypes.F && rUnary == NWCompileDataTypes.F){
          buffers.push( this.writeGEQ(NWCompileDataTypes.FF) );
        }else{
          //ERROR: unsupported datatypes to compare
          console.error('Unsupported: GEQ datatypes', this.getDataType(statement.left), this.getDataType(statement.right) );
        }
      }else if(statement.operator.value == '>'){
        if(lUnary == NWCompileDataTypes.I && rUnary == NWCompileDataTypes.I){
          buffers.push( this.writeGT(NWCompileDataTypes.II) );
        }else if(lUnary == NWCompileDataTypes.F && rUnary == NWCompileDataTypes.F){
          buffers.push( this.writeGT(NWCompileDataTypes.FF) );
        }else{
          //ERROR: unsupported datatypes to compare
          console.error('Unsupported: GT datatypes', this.getDataType(statement.left), this.getDataType(statement.right) );
        }
      }else if(statement.operator.value == '<'){
        if(lUnary == NWCompileDataTypes.I && rUnary == NWCompileDataTypes.I){
          buffers.push( this.writeLT(NWCompileDataTypes.II) );
        }else if(lUnary == NWCompileDataTypes.F && rUnary == NWCompileDataTypes.F){
          buffers.push( this.writeLT(NWCompileDataTypes.FF) );
        }else{
          //ERROR: unsupported datatypes to compare
          console.error('Unsupported: LT datatypes', this.getDataType(statement.left), this.getDataType(statement.right) );
        }
      }else if(statement.operator.value == '<='){
        if(lUnary == NWCompileDataTypes.I && rUnary == NWCompileDataTypes.I){
          buffers.push( this.writeLEQ(NWCompileDataTypes.II) );
        }else if(lUnary == NWCompileDataTypes.F && rUnary == NWCompileDataTypes.F){
          buffers.push( this.writeLEQ(NWCompileDataTypes.FF) );
        }else{
          //ERROR: unsupported datatypes to compare
          console.error('Unsupported: LEQ datatypes', this.getDataType(statement.left), this.getDataType(statement.right) );
        }
      }
    }
    
    return concatBuffers(buffers);
  }

  compileIf( statement: any ){
    const buffers: Uint8Array[] = [];

    if(statement && statement.type == 'if'){
      const ifelses: any[] = ([] as any[]).concat([statement], statement.elseIfs || [], statement.else || []).filter(Boolean);

      let pendingJZ: number | undefined;
      const jmpSitesToMerge: number[] = [];
      const S = NWScriptCompiler.REL32_SENTINEL;

      for(let i = 0; i < ifelses.length; i++){
        const ifelse = ifelses[i];

        // False-target of previous elseif/if must jump here (including start of final `else` body — not straight to merge).
        if (pendingJZ !== undefined) {
          this.enqueueRel32BranchFixup(pendingJZ, this.bytesWritten);
          pendingJZ = undefined;
        }

        const conds = Array.isArray(ifelse.condition) ? ifelse.condition : (ifelse.condition ? [ifelse.condition] : []);
        for(let j = 0; j < conds.length; j++){
          buffers.push( this.compileStatement( conds[j] ) as Uint8Array );
        }

        ifelse.jz_start = this.scope.bytes_written;

        if(ifelse.type !== 'else'){
          const jzInstrStart = this.bytesWritten;
          buffers.push( this.writeJZ(S) );
          pendingJZ = jzInstrStart;
        }

        ifelse.block_start = this.scope.bytes_written;

        const sp_cache = this.stackPointer;

        for(let j = 0; j < ifelse.statements.length; j++){
          const stmt = ifelse.statements[j];
          if(stmt && typeof stmt === 'object'){
            stmt.statement_context = 'statement';
          }
          buffers.push( this.compileStatement( stmt ) as Uint8Array );
        }

        const sp_offset = this.stackPointer - sp_cache;
        if(sp_offset){
          buffers.push( this.writeMOVSP(-sp_offset) );
        }

        if(ifelse.type !== 'else'){
          ifelse.jmp_start = this.scope.bytes_written;
          const jmpInstrStart = this.bytesWritten;
          buffers.push( this.writeJMP(S) );
          jmpSitesToMerge.push(jmpInstrStart);
        }

        ifelse.block_end = this.scope.bytes_written;

        if(ifelse.type !== 'else'){
          if(!ifelse.jz){
            ifelse.jz = ifelse.block_end - ifelse.jz_start;
          }
        }
      }

      const mergePc = this.bytesWritten;
      if(pendingJZ !== undefined){
        this.enqueueRel32BranchFixup(pendingJZ, mergePc);
      }
      for(const jmpInstrStart of jmpSitesToMerge){
        this.enqueueRel32BranchFixup(jmpInstrStart, mergePc);
      }

      for(let i = 0; i < ifelses.length; i++){
        ifelses[i].end_of_if_else_block = this.scope.bytes_written;
        if(ifelses[i].type !== 'else' && !ifelses[i].jmp && typeof ifelses[i].jmp_start === 'number'){
          ifelses[i].jmp = ifelses[i].end_of_if_else_block - ifelses[i].jmp_start;
        }
      }

    }

    return concatBuffers(buffers);
  }

  compileSwitch( statement: any ){
    const buffers: Uint8Array[] = [];

    if(statement && statement.type == 'switch'){
      const nested_state = new NWScriptNestedState( statement );
      this.scope.addNestedState( nested_state );

      statement.block_start = this.scope.bytes_written;
      statement.pendingSwitchBreakJmpSites = [];

      const switchCondition = statement.condition;
      const has_default = !!(statement.default && statement.default.type == 'default');

      const switch_condition_sp = this.stackPointer;
      buffers.push( this.compileStatement(switchCondition) as Uint8Array );
      statement.preStatementsSPCache = this.stackPointer;
      statement.discriminatorStackBytes = this.stackPointer - switch_condition_sp;

      /** Opcode starts of dispatcher JNZs; pairs 1:1 with caseBodyAbsPcs (both in bytesWritten space). */
      const jnzDispatchSites: number[] = [];

      for(let i = 0; i < statement.cases.length; i++){
        const _case = statement.cases[i];
        buffers.push( this.writeCPTOPSP( (switch_condition_sp - this.stackPointer), 0x04) );
        buffers.push( this.compileStatement( _case.value ) as Uint8Array );
        buffers.push( this.writeEQUAL(NWCompileDataTypes.II) );
        const jnzSite = this.bytesWritten;
        buffers.push( this.writeJNZ( 0x7FFFFFFF ) );
        jnzDispatchSites.push(jnzSite);
      }

      /**
       * dispatcher ladder, then fence JMP (to cleanup if no default; to default if present),
       * then numbered case bodies, then default block, then MOVSP cleanup.
       */
      const exitJumpsToCleanup: number[] = [];
      const fenceJmpSite = this.bytesWritten;
      buffers.push( this.writeJMP( 0x7FFFFFFF ) );

      const caseBodyAbsPcs: number[] = new Array(statement.cases.length);
      const switchBodySP = statement.preStatementsSPCache;
      /** Enhanced: a body's locals leave scope with it, so the next body starts from the switch's depth. */
      const popBodyLocals = () => {
        const bodyLocalBytes = this.stackPointer - switchBodySP;
        if(!this.quirks.jumpsLeaveLocals && bodyLocalBytes > 0){
          buffers.push( this.writeMOVSP( -bodyLocalBytes ) );
        }
      };

      let defaultEntryPc = 0;
      const compileDefaultBody = () => {
        const _default = statement.default;
        defaultEntryPc = this.bytesWritten;
        _default.block_start = this.scope.bytes_written;
        for(let i = 0; i < _default.statements.length; i++){
          const stmt = _default.statements[i];
          if(stmt && typeof stmt === 'object'){
            stmt.statement_context = 'statement';
          }
          buffers.push( this.compileStatement( stmt ) as Uint8Array );
        }
        popBodyLocals();
        _default.block_end = this.scope.bytes_written;
      };

      /** Bodies are laid out in source order, so a `default` written between cases sits between them. */
      const defaultIndex = has_default
        ? Math.min(Math.max(statement.defaultIndex ?? statement.cases.length, 0), statement.cases.length)
        : -1;
      for(let i = 0; i < statement.cases.length; i++){
        if(i === defaultIndex) compileDefaultBody();
        const _case = statement.cases[i];
        caseBodyAbsPcs[i] = this.bytesWritten;
        _case.block_start = this.scope.bytes_written;

        for(let j = 0; j < _case.statements.length; j++){
          const stmt = _case.statements[j];
          if(stmt && typeof stmt === 'object'){
            stmt.statement_context = 'statement';
          }
          buffers.push( this.compileStatement( stmt ) as Uint8Array );
        }
        popBodyLocals();

        if(!_case.fallthrough){
          /** Every break emits its JMP, even the last body's, where it lands on the very next instruction. */
          const jmpSite = this.bytesWritten;
          buffers.push( this.writeJMP( 0x7FFFFFFF ) );
          exitJumpsToCleanup.push(jmpSite);
        }

        _case.block_end = this.scope.bytes_written;
      }
      if(defaultIndex === statement.cases.length) compileDefaultBody();

      statement.block_end = this.scope.bytes_written;

      /**
       * Locals still counted in the switch body are popped here, where only falling off the last
       * body arrives. Every exit jumps past this pop (retail leaves those locals on the stack).
       */
      const switchLocalBytes = this.stackPointer - switchBodySP;
      if(switchLocalBytes > 0){
        buffers.push( this.writeMOVSP( -switchLocalBytes ) );
      }

      const exitCleanupPc = this.bytesWritten;
      const pendingBreaks = statement.pendingSwitchBreakJmpSites as number[] | undefined;
      if (pendingBreaks?.length) {
        for (const jmpInstrStart of pendingBreaks) {
          this.enqueueRel32BranchFixup(jmpInstrStart, exitCleanupPc);
        }
        pendingBreaks.length = 0;
      }

      buffers.push( this.writeMOVSP( -(statement.discriminatorStackBytes ?? 4) ) );
      statement.switchBreakTarget = this.scope.bytes_written;

      for(let i = 0; i < jnzDispatchSites.length; i++){
        if(!this.freezeBytesWritten){
          this.switchJzFixups.push({ jzSite: jnzDispatchSites[i], targetPc: caseBodyAbsPcs[i] });
        }
      }
      if(!this.freezeBytesWritten){
        this.switchExitJmpFixups.push({
          jmpSite: fenceJmpSite,
          exitPc: has_default ? defaultEntryPc : exitCleanupPc,
        });
      }
      for(const jmpSite of exitJumpsToCleanup){
        if(!this.freezeBytesWritten){
          this.switchExitJmpFixups.push({ jmpSite, exitPc: exitCleanupPc });
        }
      }

      this.scope.removeNestedState( nested_state );
    }
    return concatBuffers(buffers);
  }

  compileDoWhileLoop( statement: any ){
    const buffers: Uint8Array[] = [];

    if(statement && statement.type == 'do'){
      const nested_state = new NWScriptNestedState( statement );
      this.scope.addNestedState( nested_state );

      statement.pendingLoopBreakJmpSites = [];

      statement.block_start = this.scope.bytes_written;
      statement.preStatementsSPCache = this.stackPointer;

      statement.statements_start = this.scope.bytes_written;
      for(let i = 0; i < statement.statements.length; i++){
        const stmt = statement.statements[i];
        if(stmt && typeof stmt === 'object'){
        (stmt as any).statement_context = 'statement';
        }
        buffers.push( this.compileStatement( stmt ) as Uint8Array );
      }

      const stackElementsToRemove = this.stackPointer - statement.preStatementsSPCache;
      if(stackElementsToRemove){
        buffers.push( this.writeMOVSP( -stackElementsToRemove ) );
      }
      statement.statements_end = this.scope.bytes_written;

      statement.continue_start = this.scope.bytes_written;

      statement.condition_start = this.scope.bytes_written;
      const conds = Array.isArray(statement.condition) ? statement.condition : (statement.condition ? [statement.condition] : []);
      for(let i = 0; i < conds.length; i++){
        buffers.push( this.compileStatement( conds[i] ) as Uint8Array );
      }

      //If the condition is false Jump out of the loop
      buffers.push( 
        this.writeJZ( 
          this.getInstructionLength(OP_JZ) + 
          this.getInstructionLength(OP_JMP)
        )
      );

      //JMP back to the beginning of the DO-While statement
      buffers.push(
        this.writeJMP( 
          -(this.scope.bytes_written - statement.block_start) 
        )
      );

      statement.condition_end = this.scope.bytes_written;

      statement.block_end = this.scope.bytes_written;
      const loopExitOpc = this.bytesWritten;
      this.drainPendingLoopBreakFixups(statement, loopExitOpc);
      this.scope.removeNestedState( nested_state );
    }
    
    return concatBuffers(buffers);
  }

  compileWhileLoop( statement: any ){
    
    const buffers: Uint8Array[] = [];

    if(statement && statement.type == 'while'){
      const nested_state = new NWScriptNestedState( statement );
      this.scope.addNestedState( nested_state );
      //Cache the byte offset of the beginning of this code block
      statement.block_start = this.scope.bytes_written;

      statement.pendingLoopBreakJmpSites = [];
      statement.pendingWhileContinueFwdJmpSites = [];

      statement.continue_start = this.scope.bytes_written;

      const conds = Array.isArray(statement.condition) ? statement.condition : (statement.condition ? [statement.condition] : []);
      for(let i = 0; i < conds.length; i++){
        buffers.push( this.compileStatement( conds[i] ) as Uint8Array );
        if(i) buffers.push( this.writeEQUAL(NWCompileDataTypes.II) );
      }

      const jzInstrStart = this.bytesWritten;
      buffers.push( this.writeJZ(NWScriptCompiler.REL32_SENTINEL) );
      
      //Cache the current stack pointer
      statement.preStatementsSPCache = this.stackPointer;

      //Compile the block statements
      for(let i = 0; i < statement.statements.length; i++){
        const stmt = statement.statements[i];
        if(stmt && typeof stmt === 'object'){
          stmt.statement_context = 'statement';
        }
        buffers.push( this.compileStatement( stmt ) as Uint8Array );
      }

      //Get stack elements that should be removed from this scope
      const stackElementsToRemove = this.stackPointer - statement.preStatementsSPCache;
      if(stackElementsToRemove){
        buffers.push( this.writeMOVSP( -stackElementsToRemove ) );
      }

      const footerBeforeBackjmpPc = this.bytesWritten;
      this.drainPendingWhileContinueFwdFixups(statement, footerBeforeBackjmpPc);

      //JMP back to the beginning of the while-condition
      buffers.push( 
        this.writeJMP( 
          -(this.scope.bytes_written - statement.block_start)
        )
      );

      statement.block_end = this.scope.bytes_written;
      const loopExitOpc = this.bytesWritten;
      this.enqueueRel32BranchFixup(jzInstrStart, loopExitOpc);
      this.drainPendingLoopBreakFixups(statement, loopExitOpc);
      this.scope.removeNestedState( nested_state );
    }
    
    return concatBuffers(buffers);
  }

  compileForLoop( statement: any ){
    const buffers: Uint8Array[] = [];

    if(statement && statement.type == 'for'){
      const nested_state = new NWScriptNestedState( statement );
      this.scope.addNestedState( nested_state );

      //Cache the byte offset of the beginning of this code block
      statement.block_start = this.scope.bytes_written;

      statement.pendingLoopBreakJmpSites = [];
      statement.pendingContinueJmpSites = [];
      //Begin initializer
      statement.initializer_start = this.scope.bytes_written;

      if(statement.initializer && typeof statement.initializer === 'object'){
        (statement.initializer as any).statement_context = 'statement';
        buffers.push( this.compileStatement( statement.initializer ) as Uint8Array );
      }

      statement.initializer_end = this.scope.bytes_written;
      //End initializer
      


      //Begin condition
      statement.condition_start = this.scope.bytes_written;

      const conds = Array.isArray(statement.condition) ? statement.condition : (statement.condition ? [statement.condition] : []);
      for(let i = 0; i < conds.length; i++){
        buffers.push( this.compileStatement( conds[i] ) as Uint8Array );
        if(i) buffers.push( this.writeEQUAL(NWCompileDataTypes.II) );
      }
      const jzInstrStart = this.bytesWritten;
      buffers.push( this.writeJZ(NWScriptCompiler.REL32_SENTINEL) );

      statement.condition_end = this.scope.bytes_written;
      //End condition



      //Begin statements
      statement.statements_start = this.scope.bytes_written;

      statement.preStatementsSPCache = this.stackPointer;
      for(let i = 0; i < statement.statements.length; i++){
        const stmt = statement.statements[i];
        if(stmt && typeof stmt === 'object'){
        (stmt as any).statement_context = 'statement';
        }
        buffers.push( this.compileStatement( stmt ) as Uint8Array );
      }
      const stackOffset = this.stackPointer - statement.preStatementsSPCache;
      if(stackOffset) buffers.push( this.writeMOVSP( -stackOffset ) );

      statement.statements_end = this.scope.bytes_written;
      //End statements



      //Begin incrementor (`continue` patched after PC known — body runs before increment is emitted).
      const incrementOpcodePc = this.bytesWritten;
      statement.incrementor_start = this.scope.bytes_written;
      this.drainPendingContinueFixups(statement, incrementOpcodePc);

      if(statement.incrementor && typeof statement.incrementor === 'object'){
        (statement.incrementor as any).statement_context = 'statement';
        buffers.push( this.compileStatement( statement.incrementor ) as Uint8Array );
      }

      statement.incrementor_end = this.scope.bytes_written;
      //End incrementor

      buffers.push( 
        this.writeJMP( 
          statement.condition_start ? -(this.scope.bytes_written - statement.condition_start) : 0x7FFFFFFF 
        )
      );

      statement.block_end = this.scope.bytes_written;
      const loopExitOpc = this.bytesWritten;
      this.enqueueRel32BranchFixup(jzInstrStart, loopExitOpc);
      this.drainPendingLoopBreakFixups(statement, loopExitOpc);
      this.scope.removeNestedState( nested_state );
    }
    
    return concatBuffers(buffers);
  }

  compileContinue( statement: CompilerContinueNode ){
    const buffers: Uint8Array[] = [];
    if(statement.type !== 'continue'){
      throw new Error('Invalid statement type: expected continue, got ' + statement.type);
    }
    statement.block_start = this.scope.bytes_written;

    const active_loop = this.scope.getTopContinueableNestedState();
    if(active_loop){
      const lp = active_loop.statement.preStatementsSPCache;
      const rawOffset = lp !== undefined && typeof lp === 'number' ? this.stackPointer - lp : 0;
      // Retail's continue is a bare JMP; enhanced pops everything pushed since the loop began.
      const stackOffset = this.quirks.jumpsLeaveLocals ? 0 : Math.max(0, rawOffset);
      if(stackOffset){
        buffers.push( this.writeMOVSP( -stackOffset ) );
        //return the stack pointer to it's previous state so that the outer loop is not affected
        this.stackPointer += stackOffset;
      }else{
        //console.log('noting to remove')
      }
      if (active_loop.statement.type === "for") {
        const jmpInstrStart = this.bytesWritten;
        buffers.push(this.writeJMP(NWScriptCompiler.REL32_SENTINEL));
        const pend = (active_loop.statement.pendingContinueJmpSites ??= []);
        pend.push(jmpInstrStart);
      } else if (active_loop.statement.type === "while") {
        const jmpInstrStart = this.bytesWritten;
        buffers.push(this.writeJMP(NWScriptCompiler.REL32_SENTINEL));
        const pend = (active_loop.statement.pendingWhileContinueFwdJmpSites ??= []);
        pend.push(jmpInstrStart);
      } else {
        const cs = active_loop.statement.continue_start;
        buffers.push(
          this.writeJMP(
            typeof cs === "number" ? -(this.scope.bytes_written - cs) : NWScriptCompiler.REL32_SENTINEL,
          ),
        );
      }  
    }else{
      //console.log('no active loop');
      //can't use continue outside of a loop
    }

    statement.block_end = this.scope.bytes_written;
    
    return concatBuffers(buffers);
  }

  compileBreak( statement: CompilerBreakNode ){
    const buffers: Uint8Array[] = [];
    if(statement.type !== 'break'){
      throw new Error('Invalid statement type: expected break, got ' + statement.type);
    }
    statement.block_start = this.scope.bytes_written;

    const target = this.scope.getTopBreakableLoopOrSwitch();
    if(target){
      const stackOffset = this.stackPointer - target.statement.preStatementsSPCache;
      // Retail's break is a bare JMP; enhanced pops everything pushed since the loop or switch began.
      if(stackOffset > 0 && !this.quirks.jumpsLeaveLocals){
        buffers.push( this.writeMOVSP( -stackOffset ) );
        this.stackPointer += stackOffset;
      }else if(stackOffset < 0){
        console.warn('break: stack offset is negative, unusual', stackOffset);
      }

      const S = NWScriptCompiler.REL32_SENTINEL;
      const jmpInstrStart = this.bytesWritten;
      buffers.push( this.writeJMP(S) );
      if(target.statement.type === 'switch'){
        const pend = (target.statement.pendingSwitchBreakJmpSites ??= []);
        pend.push(jmpInstrStart);
      }else{
        const pend = (target.statement.pendingLoopBreakJmpSites ??= []);
        pend.push(jmpInstrStart);
      }
    }else{
      //can't use break outside of a loop
    }

    statement.block_end = this.scope.bytes_written;
    
    return concatBuffers(buffers);
  }

  //Not the value
  compileNOT( statement: any ): Uint8Array {
    const buffers: Uint8Array[] = [];
    buffers.push( this.compileStatement( statement.value ) as Uint8Array );
    buffers.push( this.writeNOTI( ) );
    return concatBuffers(buffers);
  }

  compileINC( statement: any ): Uint8Array {
    const buffers: Uint8Array[] = [];
    if(statement && statement.type == 'inc'){
      const varRef = statement.variable_reference;
      if(varRef.is_global){
        if(!statement.postfix){
          buffers.push(
            this.writeINCIBP(
              varRef.stackPointer - this.basePointer
            )
          );
        }
        buffers.push( 
          this.writeCPTOPBP(
            varRef.stackPointer - this.basePointer,
            this.getDataTypeStackLength(varRef.datatype)
          )
        );
        if(statement.postfix){
          const ibpOffset =
            varRef.stackPointer -
            this.basePointer -
            this.getDataTypeStackLength(varRef.datatype);
          buffers.push(
            this.writeINCIBP( ibpOffset )
          );
        }
      }else{
        if(!statement.postfix){
          buffers.push( 
            this.writeINCISP( 
              this.getLocalStackOffset(varRef)
            ) 
          );
        }
        buffers.push( 
          this.writeCPTOPSP(
            this.getLocalStackOffset(varRef),
            this.getDataTypeStackLength(varRef.datatype)
          )
        );
        if(statement.postfix){
          buffers.push( 
            this.writeINCISP( 
              this.getLocalStackOffset(varRef)
            ) 
          );
        }
      }
      if(this.isValueDiscarded(statement)){
        buffers.push( this.writeMOVSP( -this.getDataTypeStackLength(statement.variable_reference.datatype) ) );
      }
    }
    return concatBuffers(buffers);
  }

  compileDEC( statement: any ): Uint8Array {
    const buffers: Uint8Array[] = [];
    if(statement && statement.type == 'dec'){
      const varRef = statement.variable_reference;
      if(varRef.is_global){
        if(!statement.postfix){
          buffers.push( 
            this.writeDECIBP( 
              varRef.stackPointer - this.basePointer 
            ) 
          );
        }
        buffers.push( this.writeCPTOPBP(
          varRef.stackPointer - this.basePointer,
          this.getDataTypeStackLength(varRef.datatype)
        ) );
        if(statement.postfix){
          buffers.push( 
            this.writeDECIBP( 
              varRef.stackPointer - this.basePointer 
            ) 
          );
        }
      }else{
        if(!statement.postfix){
          buffers.push( 
            this.writeDECISP( 
              this.getLocalStackOffset(varRef) 
            ) 
          );
        }
        buffers.push( this.writeCPTOPSP(
          this.getLocalStackOffset(varRef),
          this.getDataTypeStackLength(varRef.datatype)
        ) );
        if(statement.postfix){
          buffers.push( 
            this.writeDECISP( 
              this.getLocalStackOffset(varRef)
            ) 
          );
        }
      }
      if(this.isValueDiscarded(statement)){
        buffers.push( this.writeMOVSP( -this.getDataTypeStackLength(statement.variable_reference.datatype) ) );
      }
    }
    return concatBuffers(buffers);
  }

  //Negate the number
  compileNEG( statement: any ): Uint8Array {
    const buffers: Uint8Array[] = [];

    buffers.push( this.compileStatement( statement.value ) as Uint8Array );
    buffers.push( this.writeNEG( this.getDataType( statement.value ).unary ) );
    
    return concatBuffers(buffers);
  }

  //Ones compliment
  compileComp( statement: any ): Uint8Array {
    const buffers: Uint8Array[] = [];

    buffers.push( this.compileStatement( statement.value ) as Uint8Array );
    buffers.push( this.writeCOMPI( ) );
    
    return concatBuffers(buffers);
  }

  // Boolean/bitwise AND (int & int)
  // { type:'booland', left:<expr>, right:<expr>, operator:{value:'&'} }
  compileBOOLAND( statement: any ): Uint8Array {
    const buffers: Uint8Array[] = [];
    if(statement && statement.type == 'booland'){
      buffers.push( this.compileStatement(statement.left) as Uint8Array );
      buffers.push( this.compileStatement(statement.right) as Uint8Array );

      const ldt = this.getDataType(statement.left);
      const rdt = this.getDataType(statement.right);
      if(ldt?.unary == NWCompileDataTypes.I && rdt?.unary == NWCompileDataTypes.I){
        buffers.push( this.writeBOOLANDII() );
      }else{
        // Keep the compiler from silently producing garbage
        this.errors?.push?.({
          type: 'compile',
          message: `BOOLAND requires int & int (got ${ldt?.value ?? 'unknown'} & ${rdt?.value ?? 'unknown'})`,
          statement,
          offender: statement
        });
      }
    }
    return concatBuffers(buffers);
  }

  // Shifts (int << int), (int >> int), (int >>> int)
  // AST shape:
  // { type:'shift', left:<expr>, right:<expr>, operator:{value:'<<'|'>>'|'>>>'} }
  compileShift( statement: any ): Uint8Array {
    const buffers: Uint8Array[] = [];
    if(statement && statement.type == 'shift'){
      buffers.push( this.compileStatement(statement.left) as Uint8Array );
      buffers.push( this.compileStatement(statement.right) as Uint8Array );

      const ldt = this.getDataType(statement.left);
      const rdt = this.getDataType(statement.right);
      if(ldt?.unary == NWCompileDataTypes.I && rdt?.unary == NWCompileDataTypes.I){
        const op = statement?.operator?.value;
        if(op == '<<'){
          buffers.push( this.writeSHLEFTII() );
        }else if(op == '>>'){
          buffers.push( this.writeSHRIGHTII() );
        }else if(op == '>>>'){
          buffers.push( this.writeUSHRIGHTII() );
        }else{
          this.errors?.push?.({
            type: 'compile',
            message: `Unknown shift operator '${op}'`,
            statement,
            offender: statement
          });
        }
      }else{
        this.errors?.push?.({
          type: 'compile',
          message: `Shift requires int <op> int (got ${ldt?.value ?? 'unknown'} ${statement?.operator?.value ?? '?'} ${rdt?.value ?? 'unknown'})`,
          statement,
          offender: statement
        });
      }
    }
    return concatBuffers(buffers);
  }

  //Inclusive OR
  compileINCOR( statement: any ): Uint8Array {
    const buffers: Uint8Array[] = [];
    if(statement && statement.type == 'incor'){
      buffers.push( this.compileStatement(statement.left) as Uint8Array );
      buffers.push( this.compileStatement(statement.right) as Uint8Array );
      if(this.getDataType(statement.left).unary == NWCompileDataTypes.I && this.getDataType(statement.right).unary == NWCompileDataTypes.I){
        buffers.push( this.writeINCORII( ) );
      }
    }
    return concatBuffers(buffers);
  }

  //Exclusive OR
  compileEXCOR( statement: any ): Uint8Array {
    const buffers: Uint8Array[] = [];
    if(statement && statement.type == 'xor'){
      buffers.push( this.compileStatement(statement.left) as Uint8Array );
      buffers.push( this.compileStatement(statement.right) as Uint8Array );
      if(this.getDataType(statement.left).unary == NWCompileDataTypes.I && this.getDataType(statement.right).unary == NWCompileDataTypes.I){
        buffers.push( this.writeEXCORII( ) );
      }
    }
    return concatBuffers(buffers);
  }

  writeCPDOWNSP( offsetRelativeToTopOfStack = 0, numBytesToCopy = 4 ){
    const buffer =  allocBuffer(this.getInstructionLength(OP_CPDOWNSP));
    buffer.writeInt8(OP_CPDOWNSP, 0);
    buffer.writeInt8(0x01, 1);
    buffer.writeInt32BE(offsetRelativeToTopOfStack, 2);
    buffer.writeInt16BE(numBytesToCopy, 6);
    //The value of SP remains unchanged.
    this.opcodeDebug('OP_CPDOWNSP', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;
  }

  writeRSADD( type = 0x03 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_RSADD));
    buffer.writeInt8(OP_RSADD, 0);
    buffer.writeInt8(type, 1);
    this.stackPointer += 4; //The value of SP is increased by the size of the type reserved. (Always 4)
    this.opcodeDebug('OP_RSADD', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;
  }

  writeCPTOPSP( offsetRelativeToTopOfStack = 0, numBytesToCopy = 4 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_CPTOPSP));
    buffer.writeInt8(OP_CPTOPSP, 0);
    buffer.writeInt8(0x01, 1);
    buffer.writeInt32BE(offsetRelativeToTopOfStack, 2);
    buffer.writeInt16BE(numBytesToCopy, 6);
    this.stackPointer += numBytesToCopy;
    this.opcodeDebug('OP_CPTOPSP', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;
  }

  writeCONST( type = 0x03, value?: any ){
    let data_length = this.getInstructionLength(OP_CONST);
    if(type == NWCompileDataTypes.S) data_length += value.length - 2;

    const buffer = allocBuffer(data_length);
    buffer.writeInt8(OP_CONST, 0);
    buffer.writeInt8(type, 1);
    switch(type){
      case NWCompileDataTypes.I: //INT
        buffer.writeInt32BE(value, 2);
      break;
      case NWCompileDataTypes.F: //Float
        buffer.writeFloatBE(value, 2);
      break;
      case NWCompileDataTypes.S: //String
        buffer.writeInt16BE(value.length, 2);
        for(let i = 0; i < value.length; i++){
          buffer.writeInt8(value.charCodeAt(i), 4 + i);
        }
      break;
      case NWCompileDataTypes.O: //Object
        buffer.writeInt32BE(value, 2);
      break;
    }
    this.stackPointer += 4; //The value of SP is increased by the size of the type reserved. (Always 4)
    this.opcodeDebug('OP_CONST', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;
  }

  writeACTION( type = 0x00, routineNumber = 0, numArguments = 0, returnSize = 4, nArgumentDataSize: number = 0 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_ACTION));
    buffer.writeInt8(OP_ACTION, 0);
    buffer.writeInt8(0x00, 1);
    buffer.writeUInt16BE(routineNumber, 2);
    buffer.writeInt8(numArguments, 4);
    this.stackPointer += returnSize;//Increase by size of return value
    this.stackPointer -= nArgumentDataSize;//Decrease by the size of the arguments;
    this.opcodeDebug('OP_ACTION', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;
  }

  writeLOGANDII( ){
    const buffer = allocBuffer(this.getInstructionLength(OP_LOGANDII));
    buffer.writeInt8(OP_LOGANDII, 0);
    buffer.writeInt8(0x20, 1);
    this.stackPointer += 4;//Increase by size of return value
    this.stackPointer -= (4 * 2);//Decrease by size of both operands
    this.opcodeDebug('OP_LOGANDII', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer; 
  }

  writeLOGORII( ){
    const buffer = allocBuffer(this.getInstructionLength(OP_LOGORII));
    buffer.writeInt8(OP_LOGORII, 0);
    buffer.writeInt8(0x20, 1);
    this.stackPointer += 4;//Increase by size of return value
    this.stackPointer -= (4 * 2);//Decrease by size of both operands
    this.opcodeDebug('OP_LOGORII', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer; 
  }

  writeINCORII( ){
    const buffer = allocBuffer(this.getInstructionLength(OP_INCORII));
    buffer.writeInt8(OP_INCORII, 0);
    buffer.writeInt8(0x20, 1);
    this.stackPointer += 4;//Increase by size of return value
    this.stackPointer -= (4 * 2);//Decrease by size of both operands
    this.opcodeDebug('OP_INCORII', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer; 
  }

  writeEXCORII( ){
    const buffer = allocBuffer(this.getInstructionLength(OP_EXCORII));
    buffer.writeInt8(OP_EXCORII, 0);
    buffer.writeInt8(0x20, 1);
    this.stackPointer += 4;//Increase by size of return value
    this.stackPointer -= (4 * 2);//Decrease by size of both operands
    this.opcodeDebug('OP_EXCORII', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer; 
  }

  writeBOOLANDII( ){
    const buffer = allocBuffer(this.getInstructionLength(OP_BOOLANDII));
    buffer.writeInt8(OP_BOOLANDII, 0);
    buffer.writeInt8(0x20, 1);
    this.stackPointer += 4;//Increase by size of return value
    this.stackPointer -= (4 * 2);//Decrease by size of both operands
    this.opcodeDebug('OP_BOOLANDII', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer; 
  }

  /** EQUAL: typed compare; `TT` (vector/struct) carries a 16-bit operand size after the type byte. */
  writeEQUAL( type = 0x20, structSize = 0 ){
    return this.writeEqualityOp(OP_EQUAL, 'OP_EQUAL', type, structSize);
  }

  /** NEQUAL: typed compare; `TT` (vector/struct) carries a 16-bit operand size after the type byte. */
  writeNEQUAL( type = 0x20, structSize = 0 ){
    return this.writeEqualityOp(OP_NEQUAL, 'OP_NEQUAL', type, structSize);
  }

  private writeEqualityOp( opcode: number, debugName: string, type: number, structSize: number ){
    const isTT = type == NWCompileDataTypes.TT;
    const buffer = allocBuffer(this.getInstructionLength(opcode) + (isTT ? 2 : 0));
    buffer.writeInt8(opcode, 0);
    buffer.writeInt8(type, 1);
    if(isTT){
      buffer.writeUInt16BE(structSize, 2);
    }
    const operandBytes = isTT ? structSize : 4;
    this.stackPointer += 4;//Increase by size of return value
    this.stackPointer -= (operandBytes * 2);//Decrease by size of both operands
    this.opcodeDebug(debugName, buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;
  }

  private reportUnsupportedCompare( opName: string, statement: any ){
    this.errors.push({
      type: 'compile',
      message: `Unsupported ${opName} operand types`,
      statement,
      offender: statement?.right,
    });
  }

  writeGEQ( type = 0x20 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_GEQ));
    buffer.writeInt8(OP_GEQ, 0);
    buffer.writeInt8(type, 1);
    this.stackPointer += 4;//Increase by size of return value
    this.stackPointer -= (4 * 2);//Decrease by size of both operands
    this.opcodeDebug('OP_GEQ', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer; 
  }

  writeGT( type = 0x20 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_GT));
    buffer.writeInt8(OP_GT, 0);
    buffer.writeInt8(type, 1);
    this.stackPointer += 4;//Increase by size of return value
    this.stackPointer -= (4 * 2);//Decrease by size of both operands
    this.opcodeDebug('OP_GT', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer; 
  }

  writeLT( type = 0x20 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_LT));
    buffer.writeInt8(OP_LT, 0);
    buffer.writeInt8(type, 1);
    this.stackPointer += 4;//Increase by size of return value
    this.stackPointer -= (4 * 2);//Decrease by size of both operands
    this.opcodeDebug('OP_LT', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer; 
  }

  writeLEQ( type = 0x20 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_LEQ));
    buffer.writeInt8(OP_LEQ, 0);
    buffer.writeInt8(type, 1);
    this.stackPointer += 4;//Increase by size of return value
    this.stackPointer -= (4 * 2);//Decrease by size of both operands
    this.opcodeDebug('OP_LEQ', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer; 
  }

  writeSHLEFTII( ){
    const buffer = allocBuffer(this.getInstructionLength(OP_SHLEFTII));
    buffer.writeInt8(OP_SHLEFTII, 0);
    buffer.writeInt8(0x20, 1);
    this.stackPointer += 4;//Increase by size of return value
    this.stackPointer -= (4 * 2);//Decrease by size of both operands
    this.opcodeDebug('OP_SHLEFTII', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer; 
  }

  writeSHRIGHTII( ){
    const buffer = allocBuffer(this.getInstructionLength(OP_SHRIGHTII));
    buffer.writeInt8(OP_SHRIGHTII, 0);
    buffer.writeInt8(0x20, 1);
    this.stackPointer += 4;//Increase by size of return value
    this.stackPointer -= (4 * 2);//Decrease by size of both operands
    this.opcodeDebug('OP_SHRIGHTII', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer; 
  }

  writeUSHRIGHTII( ){
    const buffer = allocBuffer(this.getInstructionLength(OP_USHRIGHTII));
    buffer.writeInt8(OP_USHRIGHTII, 0);
    buffer.writeInt8(0x20, 1);
    this.stackPointer += 4;//Increase by size of return value
    this.stackPointer -= (4 * 2);//Decrease by size of both operands
    this.opcodeDebug('OP_USHRIGHTII', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer; 
  }

  writeADD( type = 0x20 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_ADD));
    buffer.writeInt8(OP_ADD, 0);
    buffer.writeInt8(type, 1);

    //Increase by size of return value && Decrease by size of both operands
    if(type == NWCompileDataTypes.II){ this.stackPointer += 4; this.stackPointer -= (4 * 2); }
    if(type == NWCompileDataTypes.IF){ this.stackPointer += 4; this.stackPointer -= (4 * 2); }
    if(type == NWCompileDataTypes.FI){ this.stackPointer += 4; this.stackPointer -= (4 * 2); }
    if(type == NWCompileDataTypes.FF){ this.stackPointer += 4; this.stackPointer -= (4 * 2); }
    if(type == NWCompileDataTypes.SS){ this.stackPointer += 4; this.stackPointer -= (4 * 2); }
    if(type == NWCompileDataTypes.VV){ this.stackPointer += 12; this.stackPointer -= (12 * 2); }
    this.opcodeDebug('OP_ADD', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;
  }

  writeSUB( type = 0x20 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_SUB));
    buffer.writeInt8(OP_SUB, 0);
    buffer.writeInt8(type, 1);

    //Increase by size of return value && Decrease by size of both operands
    if(type == NWCompileDataTypes.II){ this.stackPointer += 4; this.stackPointer -= (4 * 2); }
    if(type == NWCompileDataTypes.IF){ this.stackPointer += 4; this.stackPointer -= (4 * 2); }
    if(type == NWCompileDataTypes.FI){ this.stackPointer += 4; this.stackPointer -= (4 * 2); }
    if(type == NWCompileDataTypes.FF){ this.stackPointer += 4; this.stackPointer -= (4 * 2); }
    if(type == NWCompileDataTypes.VV){ this.stackPointer += 12; this.stackPointer -= (12 * 2); }
    this.opcodeDebug('OP_SUB', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;
  }

  writeMUL( type = 0x20 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_MUL));
    buffer.writeInt8(OP_MUL, 0);
    buffer.writeInt8(type, 1);

    //Increase by size of return value && Decrease by size of both operands
    if(type == NWCompileDataTypes.II){ this.stackPointer += 4;  this.stackPointer -=  (4 * 2);  }
    if(type == NWCompileDataTypes.IF){ this.stackPointer += 4;  this.stackPointer -=  (4 * 2);  }
    if(type == NWCompileDataTypes.FI){ this.stackPointer += 4;  this.stackPointer -=  (4 * 2);  }
    if(type == NWCompileDataTypes.FF){ this.stackPointer += 4;  this.stackPointer -=  (4 * 2);  }
    if(type == NWCompileDataTypes.VF){ this.stackPointer += 12; this.stackPointer -= (12 + 4);  }
    if(type == NWCompileDataTypes.FV){ this.stackPointer += 12; this.stackPointer -= (4  + 12); }
    this.opcodeDebug('OP_MUL', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;
  }

  writeDIV( type = 0x20 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_DIV));
    buffer.writeInt8(OP_DIV, 0);
    buffer.writeInt8(type, 1);

    //Increase by size of return value && Decrease by size of both operands
    if(type == NWCompileDataTypes.II){ this.stackPointer += 4;  this.stackPointer -=  (4 * 2);  }
    if(type == NWCompileDataTypes.IF){ this.stackPointer += 4;  this.stackPointer -=  (4 * 2);  }
    if(type == NWCompileDataTypes.FI){ this.stackPointer += 4;  this.stackPointer -=  (4 * 2);  }
    if(type == NWCompileDataTypes.FF){ this.stackPointer += 4;  this.stackPointer -=  (4 * 2);  }
    if(type == NWCompileDataTypes.VF){ this.stackPointer += 12; this.stackPointer -= (12 + 4);  }
    if(type == NWCompileDataTypes.FV){ this.stackPointer += 12; this.stackPointer -= (4  + 12); }
    this.opcodeDebug('OP_DIV', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;
  }

  writeMODII( ){
    const buffer = allocBuffer(this.getInstructionLength(OP_MODII));
    buffer.writeInt8(OP_MODII, 0);
    buffer.writeInt8(NWCompileDataTypes.II, 1);
    this.stackPointer += 4;//Increase by size of return value
    this.stackPointer -= (4 * 2);//Decrease by size of both operands
    this.opcodeDebug('OP_MODII', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;
  }

  writeNEG( type = 0x03 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_NEG));
    buffer.writeInt8(OP_NEG, 0);
    buffer.writeInt8(type, 1);
    //SP remains unchanged because both the return value and the operand cosumed are of the same length
    this.opcodeDebug('OP_NEG', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;
  }

  writeCOMPI( ){
    const buffer = allocBuffer(this.getInstructionLength(OP_COMPI));
    buffer.writeInt8(OP_COMPI, 0);
    buffer.writeInt8(0x03, 1);
    //SP remains unchanged because both the return value and the operand cosumed are of the same length
    this.opcodeDebug('OP_COMPI', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;
  }

  writeMOVSP( nSize = 0, ignoreStackPointer = false ){
    const buffer = allocBuffer(this.getInstructionLength(OP_MOVSP));
    buffer.writeInt8(OP_MOVSP, 0);
    buffer.writeInt8(0x00, 1);
    buffer.writeInt32BE(nSize, 2);
    if(!ignoreStackPointer){
      this.stackPointer += nSize;//Increase by size of return value; This should be a negative value so the stackPointer will actually go down
    }
    this.opcodeDebug('OP_MOVSP', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;
  }

  writeSTORE_STATEALL( nSize = 0 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_STORE_STATEALL));
    buffer.writeInt8(OP_STORE_STATEALL, 0);
    buffer.writeInt8(nSize, 1);
    //SP remains unchanged
    this.opcodeDebug('OP_STORE_STATEALL', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;  
  }

  writeJMP( nOffset = 0 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_JMP));
    buffer.writeInt8(OP_JMP, 0);
    buffer.writeInt8(0x00, 1);
    buffer.writeInt32BE(nOffset, 2);
    //SP remains unchanged.
    this.opcodeDebug('OP_JMP', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;  
  }

  writeJSR( nOffset = 0 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_JSR));
    buffer.writeInt8(OP_JSR, 0);
    buffer.writeInt8(0x00, 1);
    buffer.writeInt32BE(nOffset, 2);
    //SP remains unchanged. The return value is NOT placed on the stack.
    this.opcodeDebug('OP_JSR', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;  
  }

  writeJZ( nOffset = 0 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_JZ));
    buffer.writeInt8(OP_JZ, 0);
    buffer.writeInt8(0x00, 1);
    buffer.writeInt32BE(nOffset, 2);
    this.stackPointer -= 4;
    this.opcodeDebug('OP_JZ', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;  
  }

  writeRETN( ){
    const buffer = allocBuffer(this.getInstructionLength(OP_RETN));
    buffer.writeInt8(OP_RETN, 0);
    buffer.writeInt8(0x00, 1);
    //SP remains unchanged. The return value is NOT placed on the stack.
    this.opcodeDebug('OP_RETN', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;  
  }

  writeDESTRUCT( nTotalSizeToDestory = 0, nOffsetOfElementToKeep = 0, nSizeOfElementToKeep = 4 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_DESTRUCT));
    buffer.writeInt8(OP_DESTRUCT, 0);
    buffer.writeInt8(0x01, 1);
    buffer.writeInt16BE(nTotalSizeToDestory, 2); //total size of structure properties
    buffer.writeInt16BE(nOffsetOfElementToKeep, 4);  //offset of structure property to keep on stack
    buffer.writeInt16BE(nSizeOfElementToKeep, 6); //size of structure property to keep on stack
    this.stackPointer -= (nTotalSizeToDestory - nSizeOfElementToKeep);
    this.opcodeDebug('OP_DESTRUCT', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;  
  }

  writeNOTI( ){
    const buffer = allocBuffer(this.getInstructionLength(OP_NOTI));
    buffer.writeInt8(OP_NOTI, 0);
    buffer.writeInt8(0x03, 1);
    //The value of SP remains unchanged since the operand and result are of the same size.
    this.opcodeDebug('OP_NOTI', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;  
  }

  writeDECISP( nOffset = 0 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_DECISP));
    buffer.writeInt8(OP_DECISP, 0);
    buffer.writeInt8(0x03, 1);
    buffer.writeInt32BE(nOffset, 2);
    //The value of SP remains unchanged.
    this.opcodeDebug('OP_DECISP', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;  
  }

  writeINCISP( nOffset = 0 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_INCISP));
    buffer.writeInt8(OP_INCISP, 0);
    buffer.writeInt8(0x03, 1);
    buffer.writeInt32BE(nOffset, 2);
    //The value of SP remains unchanged.
    this.opcodeDebug('OP_INCISP', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;  
  }

  writeJNZ( nOffset = 0 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_JNZ));
    buffer.writeInt8(OP_JNZ, 0);
    buffer.writeInt8(0x00, 1);
    buffer.writeInt32BE(nOffset, 2);
    this.stackPointer -= 4; //The value of SP is decremented by the size of the integer.
    this.opcodeDebug('OP_JNZ', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;  
  }

  writeCPDOWNBP( nOffset = 0, nSize = 0 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_CPDOWNBP));
    buffer.writeInt8(OP_CPDOWNBP, 0);
    buffer.writeInt8(0x01, 1);
    buffer.writeInt32BE(nOffset, 2);
    buffer.writeInt16BE(nSize, 6);
    //The value of SP remains unchanged.
    this.opcodeDebug('OP_CPDOWNBP', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;
  }

  writeCPTOPBP( nOffset = 0, nSize = 0 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_CPTOPBP));
    buffer.writeInt8(OP_CPTOPBP, 0);
    buffer.writeInt8(0x01, 1);
    buffer.writeInt32BE(nOffset, 2);
    buffer.writeInt16BE(nSize, 6);
    this.stackPointer += nSize; //The value of SP is increased by the number of copied bytes.
    this.opcodeDebug('OP_CPTOPBP', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;
  }

  writeDECIBP( nOffset = 0 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_DECIBP));
    buffer.writeInt8(OP_DECIBP, 0);
    buffer.writeInt8(0x03, 1);
    buffer.writeInt32BE(nOffset, 2);
    //The value of SP remains unchanged.
    this.opcodeDebug('OP_DECIBP', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;  
  }

  writeINCIBP( nOffset = 0 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_INCIBP));
    buffer.writeInt8(OP_INCIBP, 0);
    buffer.writeInt8(0x03, 1);
    buffer.writeInt32BE(nOffset, 2);
    //The value of SP remains unchanged.
    this.opcodeDebug('OP_INCIBP', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;  
  }

  writeSAVEBP( ){
    const buffer = allocBuffer(this.getInstructionLength(OP_SAVEBP));
    buffer.writeInt8(OP_SAVEBP, 0);
    buffer.writeInt8(0x00, 1);
    //The value of SP remains unchanged.
    this.opcodeDebug('OP_SAVEBP', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.basePointer = this.stackPointer;
    this.stackPointer = 0;
    this.basePointerWriting = false;
    this.addBytesWritten(buffer.length);
    return buffer;  
  }

  writeRESTOREBP( ){
    const buffer = allocBuffer(this.getInstructionLength(OP_RESTOREBP));
    buffer.writeInt8(OP_RESTOREBP, 0);
    buffer.writeInt8(0x00, 1);
    //The value of SP remains unchanged.
    this.opcodeDebug('OP_RESTOREBP', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;  
  }

  writeSTORE_STATE( nBStackSize = 0, nStackSize = 0 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_STORE_STATE));
    buffer.writeInt8(OP_STORE_STATE, 0);
    buffer.writeInt8(0x10, 1);
    buffer.writeInt32BE(nBStackSize, 2);
    buffer.writeInt32BE(nStackSize, 6);
    //The value of SP remains unchanged.
    this.opcodeDebug('OP_STORE_STATE', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;  
  }

  writeNOP( ){
    const buffer = allocBuffer(this.getInstructionLength(OP_NOP));
    buffer.writeInt8(OP_NOP, 0);
    buffer.writeInt8(0x00, 1);
    //The value of SP remains unchanged.
    this.opcodeDebug('OP_NOP', buffer);
    this.scopeAddBytesWritten(buffer.length);
    this.addBytesWritten(buffer.length);
    return buffer;
  }

  writeT( nScriptSize = 0 ){
    const buffer = allocBuffer(this.getInstructionLength(OP_T));
    buffer.writeInt8(OP_T, 0);
    buffer.writeInt32BE(nScriptSize, 1);
    //The value of SP remains unchanged.
    //this.opcodeDebug('OP_T', buffer);
    return buffer;
  }

  getInstructionLength( instr = 0x00 ){
    switch(instr){
      case OP_CPDOWNSP: return 8;
      case OP_RSADD: return 2;
      case OP_CPTOPSP: return 8;
      case OP_CONST: return 6;
      case OP_ACTION: return 5;
      case OP_LOGANDII: return 2;
      case OP_LOGORII: return 2;
      case OP_INCORII: return 2;
      case OP_EXCORII: return 2;
      case OP_BOOLANDII: return 2;
      case OP_EQUAL: return 2;
      case OP_NEQUAL: return 2;
      case OP_GEQ: return 2;
      case OP_GT: return 2;
      case OP_LT: return 2;
      case OP_LEQ: return 2;
      case OP_SHLEFTII: return 2;
      case OP_SHRIGHTII: return 2;
      case OP_USHRIGHTII: return 2;
      case OP_ADD: return 2;
      case OP_SUB: return 2;
      case OP_MUL: return 2;
      case OP_DIV: return 2;
      case OP_MODII: return 2;
      case OP_NEG: return 2;
      case OP_COMPI: return 2;
      case OP_MOVSP: return 6;
      case OP_STORE_STATEALL: return 2;
      case OP_JMP: return 6;
      case OP_JSR: return 6;
      case OP_JZ: return 6;
      case OP_RETN: return 2;
      case OP_DESTRUCT: return 8;
      case OP_NOTI: return 2;
      case OP_DECISP: return 6;
      case OP_INCISP: return 6;
      case OP_JNZ: return 6;
      case OP_CPDOWNBP: return 8;
      case OP_CPTOPBP: return 8;
      case OP_DECIBP: return 6;
      case OP_INCIBP: return 6;
      case OP_SAVEBP: return 2;
      case OP_RESTOREBP: return 2;
      case OP_STORE_STATE: return 10;
      case OP_NOP : return 2;
      case OP_T: return 5;
    }
    return -1;
  }

  getInstructionLabel( instr = 0x00 ){
    switch(instr){
      case OP_CPDOWNSP: return 'CPDOWNSP';
      case OP_RSADD: return 'RSADD';
      case OP_CPTOPSP: return 'CPTOPSP';
      case OP_CONST: return 'CONST';
      case OP_ACTION: return 'ACTION';
      case OP_LOGANDII: return 'LOGANDII';
      case OP_LOGORII: return 'LOGORII';
      case OP_INCORII: return 'INCORII';
      case OP_EXCORII: return 'EXCORII';
      case OP_BOOLANDII: return 'BOOLANDII';
      case OP_EQUAL: return 'EQUAL';
      case OP_NEQUAL: return 'NEQUAL';
      case OP_GEQ: return 'GEQ';
      case OP_GT: return 'GT';
      case OP_LT: return 'LT';
      case OP_LEQ: return 'LEQ';
      case OP_SHLEFTII: return 'SHIFTII';
      case OP_SHRIGHTII: return 'SHRIGHTII';
      case OP_USHRIGHTII: return 'USHRIGHTII';
      case OP_ADD: return 'ADD';
      case OP_SUB: return 'SUB';
      case OP_MUL: return 'MUL';
      case OP_DIV: return 'DIV';
      case OP_MODII: return 'MODII';
      case OP_NEG: return 'NEG';
      case OP_COMPI: return 'COMPI';
      case OP_MOVSP: return 'MOVSP';
      case OP_STORE_STATEALL: return 'STORE_STATEALL';
      case OP_JMP: return 'JMP';
      case OP_JSR: return 'JSR';
      case OP_JZ: return 'JZ';
      case OP_RETN: return 'RETN';
      case OP_DESTRUCT: return 'DESTRUCT';
      case OP_NOTI: return 'NOTI';
      case OP_DECISP: return 'DECISP';
      case OP_INCISP: return 'INCISP';
      case OP_JNZ: return 'JNZ';
      case OP_CPDOWNBP: return 'CPDOWNBP';
      case OP_CPTOPBP: return 'CPTOPBP';
      case OP_DECIBP: return 'DECIBP';
      case OP_INCIBP: return 'INCIBP';
      case OP_SAVEBP: return 'SAVEBP';
      case OP_RESTOREBP: return 'RESTOREBP';
      case OP_STORE_STATE: return 'STORE_STATE';
      case OP_NOP : return 'NOP';
      case OP_T: return 'T';
    }
    return -1;
  }

}

class NWScriptScope {
  is_global = false;
  bytes_written = 0;
  nested_states: NWScriptNestedState[] = [];
  block: any;
  consumingValue = false;

  constructor( ){
    
  }

  addNestedState( state: NWScriptNestedState ){
    if(state instanceof NWScriptNestedState){
      this.nested_states.push(state);
    }
  }

  removeNestedState( state: NWScriptNestedState ){
    const idx = this.nested_states.indexOf( state );
    if(idx >= 0) this.nested_states.splice(idx, 1);
  }

  getTopContinueableNestedState( ){
    return this.nested_states.slice(0).reverse().find( s => { return (s.statement.type == 'for' || s.statement.type == 'while' || s.statement.type == 'do') } );
  }

  /** Break resolves to the nearest enclosing loop or switch (NWScript semantics). */
  getTopBreakableLoopOrSwitch( ){
    return this.nested_states.slice(0).reverse().find( s =>
      s.statement.type == 'for' || s.statement.type == 'while' || s.statement.type == 'do' || s.statement.type == 'switch'
    );
  }

  getTopBreakableNestedState( ){
    return this.nested_states.slice(0).reverse().find( s => s.statement.type == 'if' );
  }

  popped(){
    //
  }

}

class NWScriptNestedState {

  statement: any;
  constructor( statement: any ){
    this.statement = statement;
  }

}

