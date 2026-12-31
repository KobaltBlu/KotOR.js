import type { NssSites } from "@apps/forge/helpers/nssSource";
import type { NWScriptInstruction } from "@core/nwscript/NWScriptInstruction";
import { OP_ACTION, OP_JMP, OP_JNZ, OP_JSR, OP_JZ } from "@core/nwscript/nwscriptOpcodes";

/** A compiled script: its file, and its instructions by address. */
export interface CompiledNcs {
  bytes: Uint8Array;
  instructions: ReadonlyMap<number, NWScriptInstruction>;
}

/** Bytes before a compiled script's first instruction. */
const HEADER = 13;
const JUMPS = [OP_JMP, OP_JSR, OP_JZ, OP_JNZ];
/** This many instructions the same in a row, and two scripts are at the same place again. */
const SAME_AGAIN = 12;
const FURTHEST = 600;

interface Step {
  address: number;
  is: string;
}

/** Each instruction with what it does. How far a jump goes is left out: it changes with whatever is in between. */
function stepsOf({ bytes, instructions }: CompiledNcs): Step[] {
  const all = [...instructions.values()];
  return all.map(({ address, code }, i) => {
    const end = JUMPS.includes(code) ? address + 2 : all[i + 1]?.address ?? bytes.length - HEADER;
    return { address, is: bytes.slice(HEADER + address, HEADER + end).join() };
  });
}

/** How much of each to pass over, the least there can be, to be at the same place again. */
function nextSame(a: Step[], i: number, b: Step[], j: number): [number, number] | undefined {
  for (let skipped = 1; skipped <= FURTHEST; skipped++) {
    for (let fromA = 0; fromA <= skipped; fromA++) {
      const x = i + fromA;
      const y = j + skipped - fromA;
      let same = 0;
      while (same < SAME_AGAIN && a[x + same] && a[x + same].is === b[y + same]?.is) same++;
      if (same === SAME_AGAIN) return [x, y];
    }
  }
  return undefined;
}

/**
 * The places of a source's calls in the script the game plays. Sources that
 * came with the games are not always the version that was compiled, so only
 * what is the same in both has a place, and `partial` says there is more.
 */
export function fitSites(sites: NssSites, made: CompiledNcs, played: CompiledNcs): NssSites | undefined {
  const a = stepsOf(made);
  const b = stepsOf(played);
  const places = new Map<number, number>();
  let partial = false;
  // How many were the same up to here, without a break.
  let run = Infinity;
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i].is === b[j].is) {
      // A call is the same only with all that it is given, each at least one instruction.
      const { code, argCount } = made.instructions.get(a[i].address)!;
      const given = code === OP_ACTION ? argCount : code === OP_JSR ? 1 : 0;
      if (run >= given) places.set(a[i].address, b[j].address);
      i++;
      j++;
      run++;
      continue;
    }
    partial = true;
    run = 0;
    const next = nextSame(a, i, b, j);
    if (!next) break;
    [i, j] = next;
  }
  if (a.length !== b.length) partial = true;

  const calls: NssSites['calls'] = new Map();
  for (const [address, site] of sites.calls) {
    const place = places.get(address);
    if (place === undefined) continue;
    // A call of a function has to be of the same one.
    const jump = made.instructions.get(address)!;
    if (jump.code === OP_JSR && places.get(address + jump.offset) !== place + played.instructions.get(place)!.offset) continue;
    calls.set(place, site);
  }
  if (!calls.size && sites.calls.size) return undefined;

  // A function that has no match has no name, rather than the name of the one before it.
  const names = new Map<number, string>();
  for (const { address, code, offset } of played.instructions.values()) if (code === OP_JSR) names.set(address + offset, '');
  for (const { address, name } of sites.functions) {
    const place = places.get(address);
    if (place !== undefined) names.set(place, name);
  }
  return {
    ...sites, calls, partial,
    functions: [...names].map(([address, name]) => ({ address, name })).sort((x, y) => x.address - y.address),
  };
}
