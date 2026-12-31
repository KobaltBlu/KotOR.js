import type { NWScriptInstruction } from "@core/nwscript/NWScriptInstruction";
import { OP_CONST, OP_CPTOPBP, OP_CPTOPSP, OP_GEQ, OP_GT, OP_LEQ, OP_LT } from "@core/nwscript/nwscriptOpcodes";
import { NWScriptTypes } from "@core/enums/nwscript/NWScriptTypes";
import type { NWScriptStack } from "@engine/nwscript/NWScriptStack";

const COMPARISONS = [OP_GEQ, OP_GT, OP_LEQ, OP_LT];
const compares = (instruction: NWScriptInstruction | undefined) =>
  !!instruction && instruction.type === NWScriptTypes.FF && COMPARISONS.includes(instruction.code);

/**
 * The distance a script is about to hold a measured one against, read from
 * what it does next. `stack` has the measured distance on top. Undefined when
 * the script keeps it for later or works on it first.
 */
export function comparedDistance(measuring: NWScriptInstruction, stack: NWScriptStack): number | undefined {
  const next = measuring.nextInstr;
  if (!next) return undefined;
  let value: unknown;
  if (compares(next)) {
    value = stack.copyAtPointer(-8, 4)[0]?.value;
  } else if (compares(next.nextInstr)) {
    if (next.code === OP_CONST) value = next.float;
    else if (next.code === OP_CPTOPBP) value = stack.copyAtBasePointer(next.offset, 4)[0]?.value;
    else if (next.code === OP_CPTOPSP) value = stack.copyAtPointer(next.offset, 4)[0]?.value;
  }
  return typeof value === 'number' ? value : undefined;
}
