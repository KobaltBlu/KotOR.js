/**
 * Retail vs enhanced compile targets: retail keeps BioWare's compiler quirks byte for byte, enhanced
 * fixes them using only opcodes the retail VM runs. Scripts are compiled against a small action
 * table and run in a minimal NCS interpreter, so these tests need no game files.
 * @jest-environment node
 */
import { beforeAll, describe, expect, jest, test } from '@jest/globals';
import { NWScriptParser } from '@core/nwscript/compiler/NWScriptParser';
import { NWScriptCompiler } from '@core/nwscript/compiler/NWScriptCompiler';
import {
  DEFAULT_NWSCRIPT_COMPILE_TARGET,
  getNWScriptCompilerQuirks,
  normalizeNWScriptCompileTarget,
  type NWScriptCompileTarget,
} from '@core/nwscript/compiler/NWScriptCompileTarget';
import { NCSProgram } from '@core/nwscript/NCSProgram';
import { NWScriptDecompiler } from '@core/nwscript/decompiler/NWScriptDecompiler';
import { NWScriptDataType } from '@core/enums/nwscript/NWScriptDataType';
import { runNcs, runStoredState, type MiniVmValue } from '@/tests/helpers/miniNcsVm';

const PRINT_INTEGER = 0;
const TOUCH = 1;
const VECTOR = 2;
const DELAY_COMMAND = 3;

const ACTION_TABLE = [
  'int TRUE = 1;',
  'int FALSE = 0;',
  'void PrintInteger(int nInteger);',
  /** Returns its argument and is recorded, so a test can see whether an operand ran. */
  'int Touch(int nValue);',
  'vector Vector(float x=0.0f, float y=0.0f, float z=0.0f);',
  'void DelayCommand(float fSeconds, action aActionToDelay);',
].join('\n');

let actionTable: NWScriptParser;

beforeAll(() => {
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  actionTable = new NWScriptParser(ACTION_TABLE);
  log.mockRestore();
});

function parse(source: string, target: NWScriptCompileTarget): NWScriptParser {
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  try {
    const parser = actionTable.clone();
    parser.target = target;
    parser.parseScript(source);
    return parser;
  } finally {
    log.mockRestore();
  }
}

function compile(source: string, target: NWScriptCompileTarget): Uint8Array {
  const parser = parse(source, target);
  expect(parser.errors.map((e) => e.message)).toEqual([]);
  const compiler = new NWScriptCompiler(parser.program as any, { target });
  const ncs = compiler.compile() as Uint8Array;
  expect(compiler.errors.map((e) => e.message)).toEqual([]);
  return ncs;
}

const handleAction = (id: number, args: MiniVmValue[]): MiniVmValue | MiniVmValue[] | undefined => {
  if (id === TOUCH) return args[0];
  if (id === VECTOR) return [args[0], args[1], args[2]];
  return undefined;
};
/** The action argument of DelayCommand is a stored state, not a stack cell. */
const argCells = (id: number, argc: number) => (id === DELAY_COMMAND ? argc - 1 : argc);

function summarize(result: ReturnType<typeof runNcs>) {
  return {
    ...result,
    printed: result.calls.filter((c) => c.id === PRINT_INTEGER).map((c) => c.args[0]),
    touched: result.calls.filter((c) => c.id === TOUCH).map((c) => c.args[0]),
  };
}

function run(source: string, target: NWScriptCompileTarget) {
  return summarize(runNcs(compile(source, target), handleAction, argCells));
}

/** Runs the script, then every DelayCommand it queued, in order. */
function runWithDelays(source: string, target: NWScriptCompileTarget) {
  const ncs = compile(source, target);
  const main = summarize(runNcs(ncs, handleAction, argCells));
  const delayed = main.calls
    .filter((c) => c.id === DELAY_COMMAND)
    .map((c) => {
      expect(c.state).toBeDefined();
      return summarize(runStoredState(ncs, c.state!, handleAction, argCells));
    });
  return { main, delayed };
}

describe('compile target selection', () => {
  test('retail is the default and unknown values fall back to it', () => {
    expect(DEFAULT_NWSCRIPT_COMPILE_TARGET).toBe('retail');
    expect(normalizeNWScriptCompileTarget(undefined)).toBe('retail');
    expect(normalizeNWScriptCompileTarget('bogus')).toBe('retail');
    expect(normalizeNWScriptCompileTarget('enhanced')).toBe('enhanced');
  });

  test('retail keeps every quirk and enhanced fixes every quirk', () => {
    const retail = getNWScriptCompilerQuirks('retail');
    const enhanced = getNWScriptCompilerQuirks('enhanced');
    for (const key of Object.keys(retail) as Array<keyof typeof retail>) {
      expect(retail[key]).toBe(true);
      expect(enhanced[key]).toBe(false);
    }
  });

  test('parser clones keep the target and stamp it on the program for the compiler', () => {
    const parser = actionTable.clone();
    parser.target = 'enhanced';
    expect(parser.clone().target).toBe('enhanced');
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    parser.parseScript('void main() {\n}\n');
    log.mockRestore();
    expect(parser.program.compileTarget).toBe('enhanced');
    expect(new NWScriptCompiler(parser.program as any).target).toBe('enhanced');
    expect(new NWScriptCompiler(parser.program as any, { target: 'retail' }).target).toBe('retail');
  });
});

describe('|| short-circuit', () => {
  const OR_VALUE = `
void main() {
  int a = Touch(1);
  int c = a || Touch(2);
  PrintInteger(c);
}
`;

  test('retail always evaluates the right-hand side (dead JZ)', () => {
    const r = run(OR_VALUE, 'retail');
    expect(r.touched).toEqual([1, 2]);
    expect(r.printed).toEqual([1]);
    expect(r.stack).toEqual([]);
  });

  test('enhanced skips the right-hand side once the left is true', () => {
    const r = run(OR_VALUE, 'enhanced');
    expect(r.touched).toEqual([1]);
    expect(r.printed).toEqual([1]);
    expect(r.stack).toEqual([]);
  });

  test('both targets evaluate the right-hand side when the left is false', () => {
    const source = OR_VALUE.replace('Touch(1)', 'Touch(0)');
    for (const target of ['retail', 'enhanced'] as const) {
      const r = run(source, target);
      expect(r.touched).toEqual([0, 2]);
      expect(r.printed).toEqual([1]);
      expect(r.stack).toEqual([]);
    }
  });

  test('enhanced only swaps the dead JZ for a JMP: same size and layout', () => {
    const retail = compile(OR_VALUE, 'retail');
    const enhanced = compile(OR_VALUE, 'enhanced');
    expect(enhanced.length).toBe(retail.length);
    const diffs = [...retail].map((b, i) => (b === enhanced[i] ? -1 : i)).filter((i) => i >= 0);
    expect(diffs).toHaveLength(1);
    expect(retail[diffs[0]]).toBe(0x1f); // JZ
    expect(enhanced[diffs[0]]).toBe(0x1d); // JMP
  });

  test('|| as an if condition, chained, and nested inside &&', () => {
    const source = `
void main() {
  int a = Touch(1);
  int b = Touch(0);
  if (a || Touch(10)) {
    PrintInteger(1);
  }
  if (b || Touch(0) || Touch(20)) {
    PrintInteger(2);
  }
  if (a && (b || Touch(30))) {
    PrintInteger(3);
  }
}
`;
    const retail = run(source, 'retail');
    expect(retail.touched).toEqual([1, 0, 10, 0, 20, 30]);
    expect(retail.printed).toEqual([1, 2, 3]);
    expect(retail.stack).toEqual([]);

    const enhanced = run(source, 'enhanced');
    expect(enhanced.touched).toEqual([1, 0, 0, 20, 30]);
    expect(enhanced.printed).toEqual([1, 2, 3]);
    expect(enhanced.stack).toEqual([]);
  });

  test('the decompiler reads both || shapes back as ||', () => {
    const actionsMap = {
      [PRINT_INTEGER]: { comment: '', name: 'PrintInteger', type: NWScriptDataType.VOID, args: [NWScriptDataType.INTEGER] },
      [TOUCH]: { comment: '', name: 'Touch', type: NWScriptDataType.INTEGER, args: [NWScriptDataType.INTEGER] },
    };
    const source = OR_VALUE.replace('  PrintInteger(c);', '  PrintInteger(c);\n  if (a || Touch(3)) {\n    PrintInteger(5);\n  }');
    for (const target of ['retail', 'enhanced'] as const) {
      const log = jest.spyOn(console, 'log').mockImplementation(() => {});
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      let nss: string;
      try {
        nss = new NWScriptDecompiler(new NCSProgram(compile(source, target), { actionsMap }) as any).decompile();
      } finally {
        log.mockRestore();
        warn.mockRestore();
      }
      expect(nss).toMatch(/= \(\w+ \|\| Touch\(2\)\);/);
      expect(nss).toMatch(/if \(\(\w+ \|\| Touch\(3\)\)\)/);
    }
  });

  test('&& short-circuits the same way on both targets', () => {
    const source = `
void main() {
  int a = Touch(0);
  PrintInteger(a && Touch(5));
}
`;
    for (const target of ['retail', 'enhanced'] as const) {
      const r = run(source, target);
      expect(r.touched).toEqual([0]);
      expect(r.printed).toEqual([0]);
      expect(r.stack).toEqual([]);
    }
  });
});

describe('shadowing initializer: int n = n + 1', () => {
  const SHADOW = `
int AddOne(int n) {
  int n = n + 1;
  return n;
}
void main() {
  PrintInteger(AddOne(3));
}
`;

  test('retail reads the new, uninitialised local', () => {
    const r = run(SHADOW, 'retail');
    expect(r.printed).toEqual([1]);
    expect(r.stack).toEqual([]);
  });

  test('enhanced reads the parameter', () => {
    const r = run(SHADOW, 'enhanced');
    expect(r.printed).toEqual([4]);
    expect(r.stack).toEqual([]);
  });

  test('enhanced rejects an initializer that only names the variable being declared', () => {
    const source = 'void main() {\n  int x = x + 1;\n}\n';
    expect(parse(source, 'retail').errors).toEqual([]);
    expect(parse(source, 'enhanced').errors.map((e) => e.message).join('\n')).toMatch(/\[x\].*not in this scope/);
  });

  test('a later declaration still sees earlier locals on both targets', () => {
    const source = 'void main() {\n  int a = 2;\n  int b = a + 1;\n  PrintInteger(b);\n}\n';
    for (const target of ['retail', 'enhanced'] as const) {
      expect(run(source, target).printed).toEqual([3]);
    }
  });
});

describe('vector and struct equality (both targets)', () => {
  const VECTOR_EQ = `
void main() {
  vector a = Vector(1.0, 2.0, 3.0);
  vector b = Vector(1.0, 2.0, 3.0);
  vector c = Vector(1.0, 2.0, 4.0);
  PrintInteger(a == b);
  PrintInteger(a == c);
  PrintInteger(a != b);
  PrintInteger(a != c);
}
`;

  const STRUCT_EQ = `
struct Pair { int x; float y; };
void main() {
  struct Pair a;
  struct Pair b;
  a.x = 1; a.y = 2.0;
  b.x = 1; b.y = 2.0;
  PrintInteger(a == b);
  b.y = 3.0;
  PrintInteger(a == b);
  PrintInteger(a != b);
}
`;

  for (const target of ['retail', 'enhanced'] as const) {
    test(`${target}: vectors compare with EQUALTT/NEQUALTT size 12`, () => {
      const ncs = compile(VECTOR_EQ, target);
      const hex = Buffer.from(ncs).toString('hex');
      expect(hex).toContain('0b24000c');
      expect(hex).toContain('0c24000c');
      const r = run(VECTOR_EQ, target);
      expect(r.printed).toEqual([1, 0, 0, 1]);
      expect(r.stack).toEqual([]);
    });

    test(`${target}: structs copy and compare their full size`, () => {
      const ncs = compile(STRUCT_EQ, target);
      expect(Buffer.from(ncs).toString('hex')).toContain('0b240008');
      const r = run(STRUCT_EQ, target);
      expect(r.printed).toEqual([1, 0, 1]);
      expect(r.stack).toEqual([]);
    });
  }

  test('structs of different types, or a struct and a vector, do not compare', () => {
    const source = `
struct A { int x; };
struct B { int x; };
void main() {
  struct A a;
  struct B b;
  vector v;
  int c = a == b;
  int d = a == v;
}
`;
    const messages = parse(source, 'retail').errors.map((e) => e.message);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatch(/Can't EQUAL types of \[struct A\] and \[struct B\]/);
    expect(messages[1]).toMatch(/Can't EQUAL types of \[struct A\] and \[vector\]/);
  });
});

/** Byte mismatches against retail that changed behaviour; fixed on both targets because retail's own output is correct. */
describe('retail byte fixes (both targets)', () => {
  test('StartingConditional with globals hands its result back to the caller', () => {
    const source = `
int g = 4;
int h = 9;
int StartingConditional() {
  return h - g;
}
`;
    for (const target of ['retail', 'enhanced'] as const) {
      expect(run(source, target).stack).toEqual([5]);
    }
  });

  test('StartingConditional without globals is unchanged', () => {
    for (const target of ['retail', 'enhanced'] as const) {
      expect(run('int StartingConditional() {\n  return 1;\n}\n', target).stack).toEqual([1]);
    }
  });

  test('assignments to a parameter write the parameter, not a local', () => {
    const source = `
void Sub(int nNumber, int nOther) {
  int a = 100;
  if (nNumber > 0) {
    int s = 7;
    nNumber = s - nNumber;
    PrintInteger(nNumber);
    nNumber += 10;
    PrintInteger(nNumber);
    nNumber++;
    --nNumber;
    ++nNumber;
    PrintInteger(nNumber);
    nOther -= 1;
    PrintInteger(nOther);
    PrintInteger(s);
  }
  PrintInteger(a);
}
void main() {
  Sub(3, 50);
}
`;
    for (const target of ['retail', 'enhanced'] as const) {
      const r = run(source, target);
      expect(r.printed).toEqual([4, 14, 15, 49, 7, 100]);
      expect(r.stack).toEqual([]);
    }
  });
});

describe('switch layout (both targets)', () => {
  test('a default written between cases is laid out there and falls through into the next case', () => {
    const source = `
void Run(int n) {
  int k = 0;
  switch (n) {
    case 0: k = 1; break;
    default: k = 9;
    case 1: k = k + 2; break;
  }
  PrintInteger(k);
}
void main() {
  Run(0);
  Run(1);
  Run(5);
}
`;
    for (const target of ['retail', 'enhanced'] as const) {
      const r = run(source, target);
      expect(r.printed).toEqual([1, 2, 11]);
      expect(r.stack).toEqual([]);
    }
  });
});

describe('break / continue out of scopes with locals', () => {
  const CASE_LOCAL = `
void Run(int n) {
  int k = 7;
  switch (n) {
    case 0:
      k = 1;
    break;
    case 1:
      int t = 5;
      k = t;
    break;
  }
  PrintInteger(k);
}
void main() {
  Run(0);
  Run(1);
  PrintInteger(42);
}
`;

  const LOOP_LOCALS = `
void main() {
  int k = 0;
  int n = 100;
  while (k < 5) {
    int t = 1;
    k = k + t;
    if (k == 2) { int z = 3; continue; }
    if (k == 4) { int z = 4; break; }
  }
  PrintInteger(k);
  PrintInteger(n);
}
`;

  test('retail: break and continue are bare jumps and leave the locals on the stack', () => {
    const ncs = Buffer.from(compile(LOOP_LOCALS, 'retail')).toString('hex');
    // `int z = 3; continue;` → RSADDI ... CPDOWNSP, MOVSP -4, then straight to the JMP.
    expect(ncs).toMatch(/0403000000030101fffffff800041b00fffffffc1d00/);
    expect(() => run(CASE_LOCAL, 'retail')).not.toThrow();
  });

  test('enhanced: break pops a case local, and a case without locals pops nothing', () => {
    const r = run(CASE_LOCAL, 'enhanced');
    expect(r.printed).toEqual([1, 5, 42]);
    expect(r.stack).toEqual([]);
  });

  test('enhanced: break and continue pop every local the loop body pushed', () => {
    const r = run(LOOP_LOCALS, 'enhanced');
    expect(r.printed).toEqual([4, 100]);
    expect(r.stack).toEqual([]);
  });

  test('enhanced: continue inside a switch inside a loop pops the switch value too', () => {
    const source = `
void main() {
  int i;
  int k = 0;
  for (i = 0; i < 4; i++) {
    switch (i) {
      case 1: continue;
      default: k = k + 1; break;
    }
  }
  PrintInteger(k);
  PrintInteger(i);
}
`;
    const r = run(source, 'enhanced');
    expect(r.printed).toEqual([3, 4]);
    expect(r.stack).toEqual([]);
  });

  test('enhanced rejects reading a local declared in an earlier case', () => {
    const source = `
void main() {
  int n = 1;
  switch (n) {
    case 0:
      int t = 5;
    break;
    case 1:
      PrintInteger(t);
    break;
  }
}
`;
    const parser = parse(source, 'enhanced');
    expect(parser.errors).toEqual([]);
    const compiler = new NWScriptCompiler(parser.program as any, { target: 'enhanced' });
    compiler.compile();
    expect(compiler.errors.map((e) => e.message).join('\n')).toMatch(/\[t\] is not on the stack here/);
    const retail = new NWScriptCompiler(parse(source, 'retail').program as any, { target: 'retail' });
    retail.compile();
    expect(retail.errors).toEqual([]);
  });
});

describe('unused results and delayed commands (both targets)', () => {
  test('an unused call result inside an if or switch body is dropped without disturbing later reads', () => {
    const source = `
void main() {
  int a = Touch(1);
  int b = 20;
  if (a || Touch(0)) {
    Touch(2);
    Touch(3);
    PrintInteger(b);
  } else {
    Touch(4);
  }
  switch (a) {
    case 1:
      Touch(5);
      PrintInteger(b + 1);
    break;
    default:
      Touch(6);
    break;
  }
  PrintInteger(a);
}
`;
    for (const target of ['retail', 'enhanced'] as const) {
      const r = run(source, target);
      expect(r.printed).toEqual([20, 21, 1]);
      expect(r.stack).toEqual([]);
    }
  });

  test('a delayed command sees the arguments and locals of the function that queued it', () => {
    const source = `
void Report(int a, int c) {
  PrintInteger(a);
  PrintInteger(c);
}
int F(int a) {
  int c = a * 10;
  DelayCommand(1.0, Report(a, c));
  return c;
}
void main() {
  int r = F(4);
  PrintInteger(r);
}
`;
    for (const target of ['retail', 'enhanced'] as const) {
      const { main, delayed } = runWithDelays(source, target);
      expect(main.printed).toEqual([40]);
      expect(main.stack).toEqual([]);
      expect(delayed.map((d) => d.printed)).toEqual([[4, 40]]);
    }
  });

  test('a delayed command in a StartingConditional with globals sees the globals and its locals', () => {
    const source = `
int g = 7;
int h = 2;
void Report(int a, int b) {
  PrintInteger(a);
  PrintInteger(b);
}
int StartingConditional() {
  int x = 5;
  DelayCommand(1.0, Report(g + h, x));
  return x;
}
`;
    for (const target of ['retail', 'enhanced'] as const) {
      const { main, delayed } = runWithDelays(source, target);
      expect(main.stack).toEqual([5]);
      expect(delayed.map((d) => d.printed)).toEqual([[9, 5]]);
    }
  });
});

describe('parsing retail sources (both targets)', () => {
  test('an inner declaration shadows the outer one only inside its block', () => {
    const source = `
int g = 3;
void main() {
  int n = 1;
  if (n) {
    int n = 5;
    int g = 9;
    PrintInteger(n);
    PrintInteger(g);
  }
  PrintInteger(n);
  PrintInteger(g);
}
`;
    for (const target of ['retail', 'enhanced'] as const) {
      const r = run(source, target);
      expect(r.printed).toEqual([5, 9, 1, 3]);
    }
  });

  test('redeclaring a name in the same block is still an error', () => {
    for (const target of ['retail', 'enhanced'] as const) {
      const messages = parse('void main() {\n  int n = 1;\n  int n = 2;\n}\n', target).errors.map((e) => e.message);
      expect(messages.join('\n')).toMatch(/Variable name is already in use/);
    }
  });

  test('comments anywhere and empty statements parse', () => {
    const source = 'int F()\n// note\n{\n  return 2;;\n}\nvoid main() /* entry */ {\n  ;\n  PrintInteger(F());\n}\n';
    for (const target of ['retail', 'enhanced'] as const) {
      expect(run(source, target).printed).toEqual([2]);
    }
  });

  test('a file with no entry point compiles like the shipped include files: globals, then an empty main', () => {
    const hex = (ncs: Uint8Array) => Buffer.from(ncs).toString('hex');
    for (const target of ['retail', 'enhanced'] as const) {
      // No globals: JSR main; RETN; main: RETN (byte-identical to the shipped k_inc_switch.ncs).
      expect(hex(compile('int F() {\n  return 1;\n}\n', target))).toBe('4e43532056312e3042000000171e000000000820002000');
      // Globals still get initialised and popped around the empty main.
      const r = run('int A = 1;\nint B = 2;\nint F() {\n  return A;\n}\n', target);
      expect(r.stack).toEqual([]);
      expect(r.calls).toEqual([]);
    }
  });
});

describe('TSL sources (both targets)', () => {
  test('an assignment or ++ used inside an expression hands its value on', () => {
    const source = `
void main() {
  int j;
  if ((j = Touch(4)) >= 0) {
    PrintInteger(j);
  }
  int a;
  int b = a = 7;
  PrintInteger(b);
  int i = 1;
  int k = i++;
  PrintInteger(k);
  PrintInteger(i);
}
`;
    for (const target of ['retail', 'enhanced'] as const) {
      const r = run(source, target);
      expect(r.printed).toEqual([4, 7, 1, 2]);
      expect(r.stack).toEqual([]);
    }
  });

  test('named constants work as case labels', () => {
    const source = 'void main() {\n  switch (Touch(0)) {\n    case TRUE: PrintInteger(1); break;\n    case FALSE: PrintInteger(2); break;\n  }\n}\n';
    for (const target of ['retail', 'enhanced'] as const) {
      expect(run(source, target).printed).toEqual([2]);
    }
  });

  test('a negative literal inside a delayed command keeps later jumps on target', () => {
    const source = 'void main() {\n  int n = Touch(1);\n  if (n) {\n    DelayCommand(1.0, PrintInteger(-1));\n    DelayCommand(2.0, PrintInteger(-2));\n  }\n  PrintInteger(9);\n}\n';
    for (const target of ['retail', 'enhanced'] as const) {
      const { main, delayed } = runWithDelays(source, target);
      expect(main.printed).toEqual([9]);
      expect(main.stack).toEqual([]);
      expect(delayed.map((d) => d.printed)).toEqual([[-1], [-2]]);
    }
  });
});
