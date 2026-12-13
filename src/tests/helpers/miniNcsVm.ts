/**
 * Minimal NCS interpreter for compiler tests: runs compiled bytecode with no game state so a test
 * can check what a script does, not just which bytes it compiles to. Every stack cell is 4 bytes.
 * Covers the opcodes plain int/float/string/vector/struct scripts use; anything else throws.
 */

export type MiniVmValue = number | string;

/** A STORE_STATE snapshot: the deferred code an action argument (DelayCommand etc.) runs later. */
export interface MiniVmStoredState {
  resumePc: number;
  /** Cells saved from below BP (script globals). */
  globals: MiniVmValue[];
  /** Cells saved from the top of the stack (the current function's frame). */
  frame: MiniVmValue[];
}

export interface MiniVmResult {
  /** Stack cells left when the entry routine returned (0 for a balanced `void main`). */
  stack: MiniVmValue[];
  /** Engine action calls in order, with their arguments (first argument first). */
  calls: Array<{ id: number; args: MiniVmValue[]; state?: MiniVmStoredState }>;
  steps: number;
}

/**
 * Engine action handler. `args` holds one cell per argument (scripts under test should only pass
 * single-cell arguments). Return undefined for a void action, a value for a one-cell return, or an
 * array of cells (e.g. a vector).
 */
export type MiniVmActionHandler = (id: number, args: MiniVmValue[]) => MiniVmValue | MiniVmValue[] | undefined;

const HEADER_SIZE = 13;

type ArgCells = (id: number, argCount: number) => number;
const DEFAULT_ARG_CELLS: ArgCells = (_id, argCount) => argCount;

export function runNcs(
  ncs: Uint8Array,
  actions: MiniVmActionHandler,
  actionArgCells: ArgCells = DEFAULT_ARG_CELLS,
  maxSteps = 100000,
): MiniVmResult {
  return execute(ncs, [], 0, HEADER_SIZE, actions, actionArgCells, maxSteps);
}

/**
 * Runs the deferred code saved by a STORE_STATE, the way the engine does when a delayed or
 * assigned command fires: globals below BP, then the saved frame, resuming after the STORE_STATE.
 * Returns once that code's RETN is reached.
 */
export function runStoredState(
  ncs: Uint8Array,
  state: MiniVmStoredState,
  actions: MiniVmActionHandler,
  actionArgCells: ArgCells = DEFAULT_ARG_CELLS,
  maxSteps = 100000,
): MiniVmResult {
  const stack = [...state.globals, 0, ...state.frame];
  return execute(ncs, stack, state.globals.length, state.resumePc, actions, actionArgCells, maxSteps);
}

function execute(
  ncs: Uint8Array,
  stack: MiniVmValue[],
  startBp: number,
  startPc: number,
  actions: MiniVmActionHandler,
  actionArgCells: ArgCells,
  maxSteps: number,
): MiniVmResult {
  const view = new DataView(ncs.buffer, ncs.byteOffset, ncs.byteLength);
  const callStack: number[] = [];
  const calls: MiniVmResult['calls'] = [];
  let bp = startBp;
  let pc = startPc;
  let steps = 0;
  let pendingState: MiniVmStoredState | undefined;

  const cell = (byteOffset: number): number => {
    if (byteOffset % 4 !== 0) throw new Error(`unaligned stack offset ${byteOffset} at ${pc}`);
    return byteOffset / 4;
  };
  const popInt = (): number => Number(stack.pop());
  const pop = (): MiniVmValue => {
    if (!stack.length) throw new Error(`stack underflow at ${pc}`);
    return stack.pop() as MiniVmValue;
  };

  while (steps++ < maxSteps) {
    const at = pc;
    const op = view.getUint8(pc);
    const type = view.getUint8(pc + 1);
    switch (op) {
      case 0x02: // RSADD
        stack.push(type === 0x05 ? '' : 0);
        pc += 2;
        break;
      case 0x04: { // CONST
        if (type === 0x03 || type === 0x06) {
          stack.push(view.getInt32(pc + 2));
          pc += 6;
        } else if (type === 0x04) {
          stack.push(view.getFloat32(pc + 2));
          pc += 6;
        } else if (type === 0x05) {
          const len = view.getUint16(pc + 2);
          stack.push(new TextDecoder().decode(ncs.subarray(pc + 4, pc + 4 + len)));
          pc += 4 + len;
        } else {
          throw new Error(`CONST type 0x${type.toString(16)} at ${at}`);
        }
        break;
      }
      case 0x03: // CPTOPSP
      case 0x27: { // CPTOPBP
        const off = cell(view.getInt32(pc + 2));
        const size = cell(view.getUint16(pc + 6));
        const base = (op === 0x03 ? stack.length : bp) + off;
        for (let i = 0; i < size; i++) stack.push(stack[base + i]);
        pc += 8;
        break;
      }
      case 0x01: // CPDOWNSP
      case 0x26: { // CPDOWNBP
        const off = cell(view.getInt32(pc + 2));
        const size = cell(view.getUint16(pc + 6));
        const base = (op === 0x01 ? stack.length : bp) + off;
        for (let i = 0; i < size; i++) stack[base + i] = stack[stack.length - size + i];
        pc += 8;
        break;
      }
      case 0x1b: { // MOVSP
        const n = -cell(view.getInt32(pc + 2));
        if (n > stack.length) throw new Error(`MOVSP past bottom at ${at}`);
        stack.length -= n;
        pc += 6;
        break;
      }
      case 0x1d: // JMP
        pc += view.getInt32(pc + 2);
        break;
      case 0x1e: // JSR
        callStack.push(pc + 6);
        pc += view.getInt32(pc + 2);
        break;
      case 0x1f: // JZ
        pc = popInt() === 0 ? pc + view.getInt32(pc + 2) : pc + 6;
        break;
      case 0x25: // JNZ
        pc = popInt() !== 0 ? pc + view.getInt32(pc + 2) : pc + 6;
        break;
      case 0x20: // RETN
        if (!callStack.length) return { stack, calls, steps };
        pc = callStack.pop() as number;
        break;
      case 0x05: { // ACTION
        const id = view.getUint16(pc + 2);
        const argc = view.getUint8(pc + 4);
        const args: MiniVmValue[] = [];
        for (let i = 0; i < actionArgCells(id, argc); i++) args.push(pop());
        calls.push(pendingState ? { id, args, state: pendingState } : { id, args });
        pendingState = undefined;
        const result = actions(id, args);
        if (Array.isArray(result)) stack.push(...result);
        else if (result !== undefined) stack.push(result);
        pc += 5;
        break;
      }
      case 0x06: case 0x07: case 0x08: case 0x09: case 0x0a: { // LOGAND LOGOR INCOR EXCOR BOOLAND
        const r = popInt();
        const l = popInt();
        const v = op === 0x06 ? Number(!!l && !!r)
          : op === 0x07 ? Number(!!l || !!r)
          : op === 0x08 ? (l | r)
          : op === 0x09 ? (l ^ r)
          : (l & r);
        stack.push(v);
        pc += 2;
        break;
      }
      case 0x0b: case 0x0c: { // EQUAL NEQUAL
        let equal: boolean;
        if (type === 0x24) {
          const size = cell(view.getUint16(pc + 2));
          const right = stack.splice(stack.length - size, size);
          const left = stack.splice(stack.length - size, size);
          equal = left.every((v, i) => v === right[i]);
          pc += 4;
        } else {
          const r = pop();
          const l = pop();
          equal = l === r;
          pc += 2;
        }
        stack.push(Number(op === 0x0b ? equal : !equal));
        break;
      }
      case 0x0d: case 0x0e: case 0x0f: case 0x10: { // GEQ GT LT LEQ
        const r = Number(pop());
        const l = Number(pop());
        stack.push(Number(op === 0x0d ? l >= r : op === 0x0e ? l > r : op === 0x0f ? l < r : l <= r));
        pc += 2;
        break;
      }
      case 0x14: case 0x15: case 0x16: { // ADD SUB MUL (scalars)
        const r = pop();
        const l = pop();
        if (op === 0x14 && typeof l === 'string') stack.push(l + String(r));
        else if (op === 0x14) stack.push(Number(l) + Number(r));
        else if (op === 0x15) stack.push(Number(l) - Number(r));
        else stack.push(Number(l) * Number(r));
        if (type === 0x20) stack[stack.length - 1] = Number(stack[stack.length - 1]) | 0;
        pc += 2;
        break;
      }
      case 0x17: case 0x18: { // DIV MOD (scalars)
        const r = Number(pop());
        const l = Number(pop());
        if (op === 0x18) stack.push(l % r | 0);
        else stack.push(type === 0x20 ? (l / r) | 0 : l / r);
        pc += 2;
        break;
      }
      case 0x11: case 0x12: case 0x13: { // SHLEFT SHRIGHT USHRIGHT
        const r = popInt();
        const l = popInt();
        stack.push(op === 0x11 ? l << r : op === 0x12 ? l >> r : (l >>> r) | 0);
        pc += 2;
        break;
      }
      case 0x21: { // DESTRUCT: drop `size` bytes from the top, keeping `keep` bytes at `offset`
        const size = cell(view.getInt16(pc + 2));
        const offset = cell(view.getInt16(pc + 4));
        const keep = cell(view.getInt16(pc + 6));
        const removed = stack.splice(stack.length - size, size);
        stack.push(...removed.slice(offset, offset + keep));
        pc += 8;
        break;
      }
      case 0x22: // NOTI
        stack.push(Number(!popInt()));
        pc += 2;
        break;
      case 0x19: // NEG
        stack.push(-Number(pop()));
        pc += 2;
        break;
      case 0x23: case 0x24: { // DECISP INCISP
        const idx = stack.length + cell(view.getInt32(pc + 2));
        stack[idx] = Number(stack[idx]) + (op === 0x24 ? 1 : -1);
        pc += 6;
        break;
      }
      case 0x28: case 0x29: { // DECIBP INCIBP
        const idx = bp + cell(view.getInt32(pc + 2));
        stack[idx] = Number(stack[idx]) + (op === 0x29 ? 1 : -1);
        pc += 6;
        break;
      }
      case 0x2a: // SAVEBP: BP addresses the saved-BP cell, so globals sit at BP - size
        stack.push(bp);
        bp = stack.length - 1;
        pc += 2;
        break;
      case 0x2b: // RESTOREBP
        bp = popInt();
        pc += 2;
        break;
      case 0x2c: { // STORE_STATE: type byte is the resume offset, then BP bytes and SP bytes to save
        const bpCells = cell(view.getInt32(pc + 2));
        const spCells = cell(view.getInt32(pc + 6));
        if (spCells > stack.length) throw new Error(`STORE_STATE saves past bottom at ${at}`);
        pendingState = {
          resumePc: pc + type,
          globals: stack.slice(bp - bpCells, bp),
          frame: stack.slice(stack.length - spCells),
        };
        pc += 10;
        break;
      }
      case 0x2d: // NOP
        pc += 2;
        break;
      case 0x42: // T (program size header)
        pc += 5;
        break;
      default:
        throw new Error(`miniNcsVm: unsupported opcode 0x${op.toString(16)} at ${at}`);
    }
  }
  throw new Error(`miniNcsVm: step limit ${maxSteps} reached`);
}
