/**
 * NCS interpreter for compiler tests: runs compiled bytecode with no game state, so a test can
 * check what a script does, not just which bytes it compiles to.
 *
 * It follows the retail K1 and TSL virtual machine, which behave the same:
 * - Every stack cell has a type; a pop of the wrong type stops the script.
 * - Integers are 32-bit and wrap. `/` truncates toward zero; `/` and `%` by zero stop the script.
 * - Floats are 32-bit. Dividing by 0.0 (or -0.0) stops the script.
 * - `>>` on a negative number shifts its magnitude, so it rounds toward zero (`-5 >> 1` is -2).
 * - `>>>` is a signed shift, the same as C's `>>` (`-8 >>> 1` is -4).
 * - `==` compares each cell by its own type: ints, floats and objects by their 32-bit pattern (so
 *   `0.0 == -0.0` is false), strings ignoring case, engine structures through a callback.
 * - `vector * float`, `float * vector`, `vector / float` and `float / vector` all scale the
 *   vector: the last divides the vector by the float.
 * - OBJECT_SELF is the caller; any other object constant is OBJECT_INVALID.
 * - ++/-- on a cell that is not an int does nothing.
 * - A run stops after 131071 instructions.
 * A stop is thrown as a {@link MiniVmError} carrying the retail error name.
 */

export type MiniVmValue = number | string | null;

/** Stack cell types, as the VM tags them (engine structures are 0x10 + their index). */
export const CELL_INT = 0x03;
export const CELL_FLOAT = 0x04;
export const CELL_STRING = 0x05;
export const CELL_OBJECT = 0x06;
export const CELL_ENGINE = 0x10;

export const OBJECT_INVALID = 0x7f000000;
/** The object id OBJECT_SELF stands for unless a run says otherwise. */
export const DEFAULT_OBJECT_SELF = 0x00001000;
/** The most instructions one retail run may execute. */
export const RETAIL_INSTRUCTION_LIMIT = 0x1ffff;

/** A STORE_STATE snapshot: the deferred code an action argument (DelayCommand etc.) runs later. */
export interface MiniVmStoredState {
  resumePc: number;
  /** Cells saved from below BP (script globals). */
  globals: MiniVmValue[];
  globalTypes: number[];
  /** Cells saved from the top of the stack (the current function's frame). */
  frame: MiniVmValue[];
  frameTypes: number[];
}

/** One argument as an action receives it: a vector is [x, y, z]; an `action` is the stored state. */
export type MiniVmArgument = MiniVmValue | [number, number, number] | MiniVmStoredState;

export type MiniVmDataType =
  | 'void' | 'int' | 'float' | 'string' | 'object' | 'vector' | 'action'
  | 'effect' | 'event' | 'location' | 'talent';

export interface MiniVmActionSignature {
  name: string;
  returnType: MiniVmDataType;
  argTypes: MiniVmDataType[];
}

export interface MiniVmCall {
  id: number;
  name: string;
  /** Arguments, first argument first. */
  args: MiniVmArgument[];
  /** The deferred code passed as this call's `action` argument, if it has one. */
  state?: MiniVmStoredState;
}

/**
 * Runs an engine action. Return its result (a vector as [x, y, z]), or undefined for a void
 * action or to return the type's empty value (0, 0.0, "", OBJECT_INVALID, [0,0,0], or null for an
 * engine structure).
 */
export type MiniVmActionHandler = (call: MiniVmCall) => MiniVmValue | [number, number, number] | undefined;

export interface MiniVmOptions {
  /** Action signatures by action number, normally {@link actionSignatures} of the parsed header. */
  actions: readonly MiniVmActionSignature[];
  handler?: MiniVmActionHandler;
  objectSelf?: number;
  maxInstructions?: number;
  /** `==` on two engine structures of the same type (default: same handle). */
  engineStructuresEqual?: (structure: number, a: MiniVmValue, b: MiniVmValue) => boolean;
  /** Records each instruction run as `opcode << 8 | type`. */
  coverage?: Set<number>;
}

export interface MiniVmResult {
  /** Stack cells left when the entry routine returned (empty for a balanced `void main`). */
  stack: MiniVmValue[];
  types: number[];
  /** Engine action calls in order. */
  calls: MiniVmCall[];
  steps: number;
}

export type MiniVmErrorCode =
  | 'STACK_POP_ERROR'
  | 'STACK_PUSH_ERROR'
  | 'INVALID_INSTRUCTION_TYPE'
  | 'INVALID_COMPARISON_TYPE'
  | 'UNKNOWN_INSTRUCTION'
  | 'ZERO_DIVISION_ERROR'
  | 'TOO_MANY_INSTRUCTIONS'
  | 'INSTRUCTION_POINTER_OUT_OF_RANGE'
  /** INT_MIN / -1 and INT_MIN % -1 fault the processor in retail; the game does not survive it. */
  | 'INTEGER_DIVIDE_FAULT';

export class MiniVmError extends Error {
  constructor(readonly code: MiniVmErrorCode, readonly pc: number, readonly result: MiniVmResult) {
    super(`miniNcsVm: ${code} at ${pc}`);
  }
}

const ENGINE_TYPES: MiniVmDataType[] = ['effect', 'event', 'location', 'talent'];

/** Signatures for every action a parsed header declares, by action number. */
export function actionSignatures(
  engineActions: ReadonlyArray<{ name: string; returntype: { value: string }; arguments: ReadonlyArray<{ datatype: { value: string } }> }>,
): MiniVmActionSignature[] {
  return engineActions.map((a) => ({
    name: a.name,
    returnType: a.returntype.value as MiniVmDataType,
    argTypes: a.arguments.map((arg) => arg.datatype.value as MiniVmDataType),
  }));
}

const HEADER_SIZE = 13;

export function runNcs(ncs: Uint8Array, options: MiniVmOptions): MiniVmResult {
  return execute(ncs, [], [], 0, HEADER_SIZE, options);
}

/**
 * Runs the deferred code saved by a STORE_STATE, the way the engine does when a delayed or
 * assigned command fires: globals below BP, then the saved frame, resuming after the STORE_STATE.
 * Returns once that code's RETN is reached.
 */
export function runStoredState(ncs: Uint8Array, state: MiniVmStoredState, options: MiniVmOptions): MiniVmResult {
  const stack = [...state.globals, 0, ...state.frame];
  const types = [...state.globalTypes, CELL_INT, ...state.frameTypes];
  return execute(ncs, stack, types, state.globals.length, state.resumePc, options);
}

const f32 = new Float32Array(1);
const i32 = new Int32Array(f32.buffer);
const floatBits = (v: number): number => {
  f32[0] = v;
  return i32[0];
};

function engineIndex(type: MiniVmDataType): number {
  return ENGINE_TYPES.indexOf(type);
}

function execute(
  ncs: Uint8Array,
  stack: MiniVmValue[],
  types: number[],
  startBp: number,
  startPc: number,
  options: MiniVmOptions,
): MiniVmResult {
  const view = new DataView(ncs.buffer, ncs.byteOffset, ncs.byteLength);
  const handler = options.handler ?? (() => undefined);
  const objectSelf = options.objectSelf ?? DEFAULT_OBJECT_SELF;
  const limit = options.maxInstructions ?? RETAIL_INSTRUCTION_LIMIT;
  const engineEqual = options.engineStructuresEqual ?? ((_s, a, b) => a === b);
  const callStack: number[] = [];
  const calls: MiniVmCall[] = [];
  let bp = startBp;
  let pc = startPc;
  let steps = 0;
  let pendingState: MiniVmStoredState | undefined;

  const result = (): MiniVmResult => ({ stack, types, calls, steps });
  const fail = (code: MiniVmErrorCode, at = pc): never => {
    throw new MiniVmError(code, at, result());
  };

  const push = (type: number, value: MiniVmValue) => {
    stack.push(value);
    types.push(type);
  };
  const pushInt = (v: number) => push(CELL_INT, v | 0);
  const pushFloat = (v: number) => push(CELL_FLOAT, Math.fround(v));
  const pushVector = (x: number, y: number, z: number) => {
    pushFloat(x);
    pushFloat(y);
    pushFloat(z);
  };
  const popTyped = (type: number): MiniVmValue => {
    if (!stack.length || types[types.length - 1] !== type) fail('STACK_POP_ERROR');
    types.pop();
    return stack.pop() as MiniVmValue;
  };
  const popInt = () => popTyped(CELL_INT) as number;
  const popFloat = () => popTyped(CELL_FLOAT) as number;
  const popString = () => popTyped(CELL_STRING) as string;
  const popVector = (): [number, number, number] => {
    const z = popFloat();
    const y = popFloat();
    const x = popFloat();
    return [x, y, z];
  };
  const setSp = (sp: number) => {
    if (sp < 0) fail('STACK_POP_ERROR');
    while (stack.length < sp) push(CELL_INT, 0);
    stack.length = sp;
    types.length = sp;
  };
  /** `cells` cells relative to SP or BP, as a stack index. */
  const slot = (base: number, byteOffset: number): number => base - (-byteOffset >> 2);
  const copy = (from: number, to: number) => {
    stack[to] = stack[from];
    types[to] = types[from];
  };

  const i32At = (at: number) => view.getInt32(at);
  const i16At = (at: number) => view.getInt16(at);

  for (;;) {
    if (pc + 1 >= ncs.length) fail('INSTRUCTION_POINTER_OUT_OF_RANGE');
    if (++steps > limit) fail('TOO_MANY_INSTRUCTIONS');
    const at = pc;
    const op = view.getUint8(pc);
    const type = view.getUint8(pc + 1);
    options.coverage?.add((op << 8) | type);
    let next = pc + 2;
    switch (op) {
      case 0x01: // CPDOWNSP
      case 0x26: { // CPDOWNBP
        const target = slot(op === 0x01 ? stack.length : bp, i32At(pc + 2));
        if (target < 0) fail('STACK_POP_ERROR');
        const size = i16At(pc + 6) >> 2;
        for (let i = 0; i < size; i++) copy(stack.length - size + i, target + i);
        next = pc + 8;
        break;
      }
      case 0x02: // RSADDx
        if (type === CELL_INT) pushInt(0);
        else if (type === CELL_FLOAT) pushFloat(0);
        else if (type === CELL_STRING) push(CELL_STRING, '');
        else if (type === CELL_OBJECT) push(CELL_OBJECT, OBJECT_INVALID);
        else if (type >= 0x10 && type <= 0x19) push(type, null);
        else fail('INVALID_INSTRUCTION_TYPE');
        break;
      case 0x03: // CPTOPSP
      case 0x27: { // CPTOPBP
        const from = slot(op === 0x03 ? stack.length : bp, i32At(pc + 2));
        if (from < 0) fail('STACK_POP_ERROR');
        const size = i16At(pc + 6) >> 2;
        const top = stack.length;
        for (let i = 0; i < size; i++) {
          stack.push(undefined as unknown as MiniVmValue);
          types.push(0);
          copy(from + i, top + i);
        }
        next = pc + 8;
        break;
      }
      case 0x04: // CONSTx
        if (type === CELL_INT) {
          pushInt(i32At(pc + 2));
          next = pc + 6;
        } else if (type === CELL_FLOAT) {
          pushFloat(view.getFloat32(pc + 2));
          next = pc + 6;
        } else if (type === CELL_STRING) {
          const len = view.getUint16(pc + 2);
          push(CELL_STRING, new TextDecoder('latin1').decode(ncs.subarray(pc + 4, pc + 4 + len)));
          next = pc + 4 + len;
        } else if (type === CELL_OBJECT) {
          push(CELL_OBJECT, i32At(pc + 2) === 0 ? objectSelf : OBJECT_INVALID);
          next = pc + 6;
        } else {
          fail('INVALID_INSTRUCTION_TYPE');
        }
        break;
      case 0x05: { // ACTION
        const id = view.getUint16(pc + 2);
        const signature = options.actions[id];
        if (!signature) throw new Error(`miniNcsVm: no signature for action ${id} at ${at}`);
        const args: MiniVmArgument[] = [];
        let state: MiniVmStoredState | undefined;
        for (const argType of signature.argTypes) {
          if (argType === 'int') args.push(popInt());
          else if (argType === 'float') args.push(popFloat());
          else if (argType === 'string') args.push(popString());
          else if (argType === 'object') args.push(popTyped(CELL_OBJECT));
          else if (argType === 'vector') args.push(popVector());
          else if (argType === 'action') {
            if (!pendingState) throw new Error(`miniNcsVm: ${signature.name} takes an action but none was stored, at ${at}`);
            state = pendingState;
            args.push(state);
          } else if (engineIndex(argType) >= 0) args.push(popTyped(CELL_ENGINE + engineIndex(argType)));
          else throw new Error(`miniNcsVm: ${signature.name} has an argument of type ${argType}`);
        }
        pendingState = undefined;
        const call: MiniVmCall = state ? { id, name: signature.name, args, state } : { id, name: signature.name, args };
        calls.push(call);
        const value = handler(call);
        const ret = signature.returnType;
        if (ret === 'void') {
          if (value !== undefined) throw new Error(`miniNcsVm: handler returned a value for void ${signature.name}`);
        } else if (ret === 'int') pushInt((value ?? 0) as number);
        else if (ret === 'float') pushFloat((value ?? 0) as number);
        else if (ret === 'string') push(CELL_STRING, (value ?? '') as string);
        else if (ret === 'object') push(CELL_OBJECT, (value ?? OBJECT_INVALID) as number);
        else if (ret === 'vector') pushVector(...((value ?? [0, 0, 0]) as [number, number, number]));
        else if (engineIndex(ret) >= 0) push(CELL_ENGINE + engineIndex(ret), (value ?? null) as MiniVmValue);
        else throw new Error(`miniNcsVm: ${signature.name} returns ${ret}`);
        next = pc + 5;
        break;
      }
      case 0x06: case 0x07: case 0x08: case 0x09: case 0x0a: { // LOGANDII LOGORII INCORII EXCORII BOOLANDII
        if (type !== 0x20) fail('INVALID_INSTRUCTION_TYPE');
        const r = popInt();
        const l = popInt();
        pushInt(op === 0x06 ? Number(l !== 0 && r !== 0)
          : op === 0x07 ? Number(l !== 0 || r !== 0)
          : op === 0x08 ? l | r
          : op === 0x09 ? l ^ r
          : l & r);
        break;
      }
      case 0x0b: case 0x0c: { // EQUALxx NEQUALxx
        if (!(type >= 0x20 && type <= 0x24) && !(type >= 0x30 && type <= 0x39)) fail('INVALID_INSTRUCTION_TYPE');
        const size = type === 0x24 ? view.getInt16(pc + 2) >> 2 : 1;
        if (stack.length < size * 2) fail('STACK_POP_ERROR');
        let equal = true;
        for (let i = 1; i <= size; i++) {
          const ri = stack.length - i;
          const li = ri - size;
          const cellType = types[ri];
          const l = stack[li];
          const r = stack[ri];
          if (cellType === CELL_INT || cellType === CELL_OBJECT) equal &&= (l as number | 0) === (r as number | 0);
          else if (cellType === CELL_FLOAT) equal &&= floatBits(l as number) === floatBits(r as number);
          else if (cellType === CELL_STRING) equal &&= (l as string).toLowerCase() === (r as string).toLowerCase();
          else if (cellType >= 0x10 && cellType <= 0x19) equal &&= engineEqual(cellType - 0x10, l, r);
          else fail('INVALID_COMPARISON_TYPE');
        }
        setSp(stack.length - size * 2);
        pushInt(Number(op === 0x0b ? equal : !equal));
        next = pc + (type === 0x24 ? 4 : 2);
        break;
      }
      case 0x0d: case 0x0e: case 0x0f: case 0x10: { // GEQxx GTxx LTxx LEQxx
        let r: number;
        let l: number;
        if (type === 0x20) {
          r = popInt();
          l = popInt();
        } else if (type === 0x21) {
          r = popFloat();
          l = popFloat();
        } else {
          fail('INVALID_INSTRUCTION_TYPE');
        }
        pushInt(Number(op === 0x0d ? l! >= r! : op === 0x0e ? l! > r! : op === 0x0f ? l! < r! : l! <= r!));
        break;
      }
      case 0x11: case 0x12: case 0x13: { // SHLEFTII SHRIGHTII USHRIGHTII
        if (type !== 0x20) fail('INVALID_INSTRUCTION_TYPE');
        const r = popInt() & 0x1f;
        const l = popInt();
        if (op === 0x11) pushInt(l << r);
        else if (op === 0x12 && l < 0) pushInt(-((-l | 0) >> r));
        else pushInt(l >> r);
        break;
      }
      case 0x14: case 0x15: case 0x16: case 0x17: // ADDxx SUBxx MULxx DIVxx
        arithmetic(op, type);
        break;
      case 0x18: { // MODII
        if (type !== 0x20) fail('INVALID_INSTRUCTION_TYPE');
        const r = popInt();
        const l = popInt();
        if (r === 0) fail('ZERO_DIVISION_ERROR', at);
        if (l === -0x80000000 && r === -1) fail('INTEGER_DIVIDE_FAULT', at);
        pushInt(l % r);
        break;
      }
      case 0x19: // NEGx
        if (type === CELL_INT) pushInt(-popInt());
        else if (type === CELL_FLOAT) pushFloat(-popFloat());
        else fail('INVALID_INSTRUCTION_TYPE');
        break;
      case 0x1a: // COMPI
        if (type !== CELL_INT) fail('INVALID_INSTRUCTION_TYPE');
        pushInt(~popInt());
        break;
      case 0x1b: // MOVSP
        setSp(slot(stack.length, i32At(pc + 2)));
        next = pc + 6;
        break;
      case 0x1c: // STORE_STATEALL: saves no globals and no locals
        pendingState = { resumePc: pc + type, globals: [], globalTypes: [], frame: [], frameTypes: [] };
        break;
      case 0x1d: // JMP
        next = pc + i32At(pc + 2);
        break;
      case 0x1e: // JSR
        callStack.push(pc + 6);
        next = pc + i32At(pc + 2);
        break;
      case 0x1f: // JZ
        next = popInt() === 0 ? pc + i32At(pc + 2) : pc + 6;
        break;
      case 0x20: // RETN
        if (!callStack.length) return result();
        next = callStack.pop() as number;
        break;
      case 0x21: { // DESTRUCT: drop `size` bytes from the top, keeping `keep` bytes at `offset`
        const size = i16At(pc + 2) >> 2;
        const offset = i16At(pc + 4) >> 2;
        const keep = i16At(pc + 6) >> 2;
        const start = stack.length - size;
        const kept = stack.slice(start + offset, start + offset + keep);
        const keptTypes = types.slice(start + offset, start + offset + keep);
        setSp(start);
        kept.forEach((v, i) => push(keptTypes[i], v));
        next = pc + 8;
        break;
      }
      case 0x22: // NOTI
        if (type !== CELL_INT) fail('INVALID_INSTRUCTION_TYPE');
        pushInt(Number(popInt() === 0));
        break;
      case 0x23: case 0x24: case 0x28: case 0x29: { // DECISP INCISP DECIBP INCIBP
        if (type === CELL_INT) {
          const idx = slot(op === 0x23 || op === 0x24 ? stack.length : bp, i32At(pc + 2));
          if (idx < 0) fail('STACK_POP_ERROR');
          if (types[idx] === CELL_INT) stack[idx] = ((stack[idx] as number) + (op === 0x24 || op === 0x29 ? 1 : -1)) | 0;
        }
        next = pc + 6;
        break;
      }
      case 0x25: // JNZ
        next = popInt() !== 0 ? pc + i32At(pc + 2) : pc + 6;
        break;
      case 0x2a: { // SAVEBP: BP becomes the index of the saved-BP cell, so globals sit below it
        const sp = stack.length;
        pushInt(bp);
        bp = sp;
        break;
      }
      case 0x2b: // RESTOREBP
        bp = popInt();
        break;
      case 0x2c: { // STORE_STATE: type byte is the resume offset, then BP bytes and SP bytes to save
        const globalCells = i32At(pc + 2) >> 2;
        const frameCells = i32At(pc + 6) >> 2;
        if (frameCells > stack.length || globalCells > bp) fail('STACK_POP_ERROR');
        pendingState = {
          resumePc: pc + type,
          globals: stack.slice(bp - globalCells, bp),
          globalTypes: types.slice(bp - globalCells, bp),
          frame: stack.slice(stack.length - frameCells),
          frameTypes: types.slice(stack.length - frameCells),
        };
        next = pc + 10;
        break;
      }
      // NOP (0x2d) has no handler in either game's interpreter, so it stops the script like any
      // other unknown opcode.
      default:
        fail('UNKNOWN_INSTRUCTION');
    }
    pc = next;
  }

  function arithmetic(op: number, type: number) {
    const add = op === 0x14;
    const sub = op === 0x15;
    const mul = op === 0x16;
    if (type === 0x20) { // II
      const r = popInt();
      const l = popInt();
      if (add) pushInt(l + r);
      else if (sub) pushInt(l - r);
      else if (mul) pushInt(Math.imul(l, r));
      else {
        if (r === 0) fail('ZERO_DIVISION_ERROR');
        if (l === -0x80000000 && r === -1) fail('INTEGER_DIVIDE_FAULT');
        pushInt(Math.trunc(l / r));
      }
    } else if (type === 0x21 || type === 0x25 || type === 0x26) { // FF IF FI
      const r = type === 0x26 ? popInt() : popFloat();
      const l = type === 0x25 ? popInt() : popFloat();
      if (add) pushFloat(Math.fround(l) + Math.fround(r));
      else if (sub) pushFloat(Math.fround(l) - Math.fround(r));
      else if (mul) pushFloat(Math.fround(l) * Math.fround(r));
      else {
        if (Math.fround(r) === 0) fail('ZERO_DIVISION_ERROR');
        pushFloat(Math.fround(l) / Math.fround(r));
      }
    } else if (type === 0x23) { // SS: only + pushes a result
      const r = popString();
      const l = popString();
      if (add) push(CELL_STRING, l + r);
    } else if (type === 0x3a) { // VV: only + and - push a result
      const r = popVector();
      const l = popVector();
      if (add) pushVector(l[0] + r[0], l[1] + r[1], l[2] + r[2]);
      else if (sub) pushVector(l[0] - r[0], l[1] - r[1], l[2] - r[2]);
    } else if (type === 0x3b || type === 0x3c) { // VF FV: only * and / push a result, both on the vector
      let v: [number, number, number];
      let f: number;
      if (type === 0x3b) {
        f = popFloat();
        v = popVector();
      } else {
        v = popVector();
        f = popFloat();
      }
      if (mul) pushVector(v[0] * f, v[1] * f, v[2] * f);
      else if (!add && !sub) {
        if (f === 0) fail('ZERO_DIVISION_ERROR');
        pushVector(v[0] / f, v[1] / f, v[2] / f);
      }
    } else {
      fail('INVALID_INSTRUCTION_TYPE');
    }
  }
}
