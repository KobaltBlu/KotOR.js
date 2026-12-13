/**
 * Minimal NCS interpreter for compiler tests: runs compiled bytecode with no game state so a test
 * can check what a script does, not just which bytes it compiles to. Every stack cell is 4 bytes.
 * Covers the opcodes plain int/float/string/vector/struct scripts use; anything else throws.
 */

export type MiniVmValue = number | string;

export interface MiniVmResult {
  /** Stack cells left when the entry routine returned (0 for a balanced `void main`). */
  stack: MiniVmValue[];
  /** Engine action calls in order, with their arguments (first argument first). */
  calls: Array<{ id: number; args: MiniVmValue[] }>;
  steps: number;
}

/**
 * Engine action handler. `args` holds one cell per argument (scripts under test should only pass
 * single-cell arguments). Return undefined for a void action, a value for a one-cell return, or an
 * array of cells (e.g. a vector).
 */
export type MiniVmActionHandler = (id: number, args: MiniVmValue[]) => MiniVmValue | MiniVmValue[] | undefined;

const HEADER_SIZE = 13;

export function runNcs(
  ncs: Uint8Array,
  actions: MiniVmActionHandler,
  actionArgCells: (id: number, argCount: number) => number = (_id, argCount) => argCount,
  maxSteps = 100000,
): MiniVmResult {
  const view = new DataView(ncs.buffer, ncs.byteOffset, ncs.byteLength);
  const stack: MiniVmValue[] = [];
  const callStack: number[] = [];
  const calls: MiniVmResult['calls'] = [];
  let bp = 0;
  let pc = HEADER_SIZE;
  let steps = 0;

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
        calls.push({ id, args });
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
      case 0x2a: // SAVEBP: BP addresses the saved-BP cell, so globals sit at BP - size
        stack.push(bp);
        bp = stack.length - 1;
        pc += 2;
        break;
      case 0x2b: // RESTOREBP
        bp = popInt();
        pc += 2;
        break;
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
