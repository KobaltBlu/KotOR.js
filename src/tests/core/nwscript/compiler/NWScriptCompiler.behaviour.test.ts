/**
 * What compiled scripts do. Each script in the catalogue is compiled against each game's header
 * for both targets, run in miniNcsVm, and its printed output, final stack and any stop are checked.
 * The targets must agree unless an entry names the compiler quirk that makes them differ.
 * @jest-environment node
 */
import { describe, expect, test } from '@jest/globals';
import type { NWScriptCompileTarget } from '@core/nwscript/compiler/NWScriptCompileTarget';
import type { NWScriptHeaderGame } from '@core/nwscript/NWScriptHeaderDeclarations';
import { compileScript, nwscriptHeaderParser } from '@/tests/helpers/nwscriptHeader';
import {
  MiniVmError,
  OBJECT_INVALID,
  actionSignatures,
  runNcs,
  runStoredState,
  type MiniVmActionSignature,
  type MiniVmCall,
  type MiniVmErrorCode,
  type MiniVmOptions,
} from '@/tests/helpers/miniNcsVm';
import { BEHAVIOUR_CATALOGUE, type Behaviour } from '@/tests/fixtures/nwscript/behaviourCatalogue';
import { RETAIL_VM_INSTRUCTIONS, describeInstruction } from '@/tests/fixtures/nwscript/retailVmInstructions';

const GAMES: NWScriptHeaderGame[] = ['k1', 'k2'];
const TARGETS: NWScriptCompileTarget[] = ['retail', 'enhanced'];

const signatures = new Map<NWScriptHeaderGame, MiniVmActionSignature[]>();
function actionsFor(game: NWScriptHeaderGame) {
  let table = signatures.get(game);
  if (!table) {
    table = actionSignatures(nwscriptHeaderParser(game).engine_actions);
    signatures.set(game, table);
  }
  return table;
}

/** What each Print* call printed, as `kind:value`. */
function printed(call: MiniVmCall): string | undefined {
  const [first] = call.args;
  switch (call.name) {
    case 'PrintInteger': return `i:${first}`;
    case 'PrintFloat': return `f:${first}`;
    case 'PrintString': return `s:${first}`;
    case 'PrintObject': return `o:${first}`;
    case 'PrintVector': return `v:${(first as number[]).join(',')}`;
    default: return undefined;
  }
}

/** Engine actions the catalogue uses, run without a game. */
function handleAction(call: MiniVmCall) {
  const { name, args } = call;
  if (name === 'Vector') return args as [number, number, number];
  if (name === 'GetIsObjectValid') return args[0] !== OBJECT_INVALID ? 1 : 0;
  if (name === 'IntToString') return String(args[0]);
  if (name === 'GetStringLength') return (args[0] as string).length;
  // Engine structures: a handle that names what built it, so equal builds compare equal.
  if (/^(Effect|Event|Location|Talent)/.test(name)) return `${name}(${args.map(String).join(',')})`;
  return undefined;
}

const coverage = new Set<number>();

interface Outcome {
  output: string[];
  /** Left out when the script stopped with an error. */
  stack?: unknown[];
  error?: MiniVmErrorCode;
}

/** Runs main, then each deferred command it queued (and any they queue), in order. */
function execute(ncs: Uint8Array, game: NWScriptHeaderGame): Outcome {
  const options: MiniVmOptions = { actions: actionsFor(game), handler: handleAction, coverage };
  const output: string[] = [];
  const record = (calls: MiniVmCall[]) => calls.forEach((c) => {
    const line = printed(c);
    if (line !== undefined) output.push(line);
  });
  try {
    const main = runNcs(ncs, options);
    record(main.calls);
    const queue = main.calls.filter((c) => c.state);
    while (queue.length) {
      const deferred = runStoredState(ncs, queue.shift()!.state!, options);
      record(deferred.calls);
      queue.push(...deferred.calls.filter((c) => c.state));
    }
    return { output, stack: main.stack };
  } catch (e) {
    if (!(e instanceof MiniVmError)) throw e;
    record(e.result.calls);
    return { output, error: e.code };
  }
}

function expected(entry: Behaviour, target: NWScriptCompileTarget): Outcome {
  const perTarget = entry.targets?.[target];
  const output = perTarget?.output ?? entry.output ?? [];
  const error = perTarget?.error ?? entry.error;
  return error ? { output, error } : { output, stack: perTarget?.stack ?? entry.stack ?? [] };
}

describe('behaviour catalogue', () => {
  const cases = BEHAVIOUR_CATALOGUE.flatMap((entry) =>
    GAMES.flatMap((game) => TARGETS.map((target) => ({ entry, game, target }))));

  test.each(cases)('$entry.name [$game, $target]', ({ entry, game, target }) => {
    const { ncs, errors } = compileScript(entry.source, { game, target });
    expect(errors).toEqual([]);
    expect(execute(ncs, game)).toEqual(expected(entry, target));
  });

  test('entries that differ by target name the quirk, and the quirk really changes the result', () => {
    for (const entry of BEHAVIOUR_CATALOGUE.filter((e) => e.targets)) {
      expect(entry.quirk).toBeDefined();
      expect(expected(entry, 'retail')).not.toEqual(expected(entry, 'enhanced'));
    }
  });

  test('every entry has a unique name', () => {
    const names = BEHAVIOUR_CATALOGUE.map((e) => e.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

/** Builds a program from instruction byte lists, behind the 13-byte NCS header. */
function assemble(...code: number[][]): Uint8Array {
  const body = code.flat();
  const size = 13 + body.length;
  return Uint8Array.from([
    ...Array.from('NCS V1.0', (c) => c.charCodeAt(0)), 0x42,
    (size >>> 24) & 0xff, (size >>> 16) & 0xff, (size >>> 8) & 0xff, size & 0xff,
    ...body,
  ]);
}
const be32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const asm = {
  int: (n: number) => [0x04, 0x03, ...be32(n)],
  float: (x: number) => [0x04, 0x04, ...be32(new Int32Array(new Float32Array([x]).buffer)[0])],
  string: (s: string) => [0x04, 0x05, (s.length >> 8) & 0xff, s.length & 0xff, ...Array.from(s, (c) => c.charCodeAt(0))],
  vector: (x: number, y: number, z: number) => [...asm.float(x), ...asm.float(y), ...asm.float(z)],
  op: (op: number, type: number) => [op, type],
  action: (name: string, argc: number) => {
    const id = actionsFor('k1').findIndex((a) => a.name === name);
    if (id < 0) throw new Error(`no action ${name}`);
    return [0x05, 0x00, (id >> 8) & 0xff, id & 0xff, argc];
  },
  jmp: (offset: number) => [0x1d, 0x00, ...be32(offset)],
  retn: [0x20, 0x00],
};
const ADD = 0x14, SUB = 0x15, MUL = 0x16, DIV = 0x17;
const SS = 0x23, VV = 0x3a, VF = 0x3b, FV = 0x3c;

// Instruction forms no script compiles to, run from hand-built bytecode. Expected results follow
// the retail rules in miniNcsVm: these forms pop their operands and push nothing.
describe('hand-built bytecode', () => {
  const noResult: [string, number[][]][] = [
    ['string - string', [asm.string('ab'), asm.string('a'), asm.op(SUB, SS)]],
    ['string * string', [asm.string('ab'), asm.string('a'), asm.op(MUL, SS)]],
    ['string / string', [asm.string('ab'), asm.string('a'), asm.op(DIV, SS)]],
    ['vector * vector', [asm.vector(1, 2, 3), asm.vector(4, 5, 6), asm.op(MUL, VV)]],
    ['vector / vector', [asm.vector(1, 2, 3), asm.vector(4, 5, 6), asm.op(DIV, VV)]],
    ['vector + float', [asm.vector(1, 2, 3), asm.float(2), asm.op(ADD, VF)]],
    ['vector - float', [asm.vector(1, 2, 3), asm.float(2), asm.op(SUB, VF)]],
    ['float + vector', [asm.float(2), asm.vector(1, 2, 3), asm.op(ADD, FV)]],
    ['float - vector', [asm.float(2), asm.vector(1, 2, 3), asm.op(SUB, FV)]],
  ];
  test.each(noResult)('%s pops both sides and pushes nothing', (_name, code) => {
    expect(execute(assemble(...code, asm.retn), 'k1')).toEqual({ output: [], stack: [] });
  });

  test('float / vector divides the vector by the float', () => {
    const ncs = assemble(asm.float(2), asm.vector(2, 4, 6), asm.op(DIV, FV), asm.retn);
    expect(execute(ncs, 'k1')).toEqual({ output: [], stack: [1, 2, 3] });
  });

  test('float / vector by zero stops the script', () => {
    const ncs = assemble(asm.float(0), asm.vector(2, 4, 6), asm.op(DIV, FV), asm.retn);
    expect(execute(ncs, 'k1')).toEqual({ output: [], error: 'ZERO_DIVISION_ERROR' });
  });

  test('STORE_STATEALL saves a deferred command with no globals or locals', () => {
    const deferred = [asm.int(7), asm.action('PrintInteger', 1), asm.retn];
    const skip = 6 + deferred.flat().length;
    const ncs = assemble(
      [0x1c, 0x08],          // resume 8 bytes on: just past the JMP
      asm.jmp(skip),
      ...deferred,
      asm.float(1), asm.action('DelayCommand', 2),
      asm.int(3), asm.action('PrintInteger', 1),
      asm.retn,
    );
    expect(execute(ncs, 'k1')).toEqual({ output: ['i:3', 'i:7'], stack: [] });
  });

  test('NOP is an unknown instruction to the retail VM', () => {
    const ncs = assemble(asm.int(1), asm.action('PrintInteger', 1), [0x2d, 0x00], asm.retn);
    expect(execute(ncs, 'k1')).toEqual({ output: ['i:1'], error: 'UNKNOWN_INSTRUCTION' });
  });
});

// Declared last so it runs after everything above has filled `coverage`.
test('every instruction form the retail VM accepts ran at least once', () => {
  const missing = RETAIL_VM_INSTRUCTIONS.filter((key) => !coverage.has(key)).map(describeInstruction);
  expect(missing).toEqual([]);
});
