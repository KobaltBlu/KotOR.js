/**
 * The compiler's note of where each call ended up matches the script it wrote.
 * @jest-environment node
 */
import { describe, expect, test } from '@jest/globals';
import { NCSProgram } from '@core/nwscript/NCSProgram';
import { OP_ACTION, OP_JSR } from '@core/nwscript/nwscriptOpcodes';
import { NWScriptCompiler } from '@core/nwscript/compiler/NWScriptCompiler';
import { nwscriptActions, nwscriptHeaderParser } from '@/tests/helpers/nwscriptHeader';

/** Each call has its line in its first argument. */
const SOURCE = `int nTop = 5;
void Later(int n) {
  PrintInteger(3); if (n > 1) { PrintInteger(3); }
}
int Count(int n) {
  switch (n) {
    case 1: PrintInteger(7); break;
    case 2: PrintInteger(8); return 2;
    default: PrintInteger(9);
  }
  return n;
}
void main() {
  int i;
  for (i = 0; i < nTop; i++) {
    PrintInteger(16);
    if (i == 2) continue;
    else if (Count(i) == 2) { PrintInteger(18); break; }
    while (i > 9) { PrintInteger(19); i--; }
    do { PrintInteger(20); } while (i > 9 && nTop < 2);
  }
  DelayCommand(1.0, Later(i));
  DelayCommand(1.0, PrintInteger(23));
}`;

function compile(target: 'retail' | 'enhanced') {
  const parser = nwscriptHeaderParser('k1');
  parser.target = target;
  parser.parseScript(SOURCE);
  expect(parser.errors).toEqual([]);
  const compiler = new NWScriptCompiler(parser.program as any, { target });
  const ncs = compiler.compile() as Uint8Array;
  expect(compiler.errors).toEqual([]);
  return { compiler, program: new NCSProgram(ncs, { actionsMap: nwscriptActions('k1') }) };
}

describe.each(['retail', 'enhanced'] as const)('call sites (%s)', (target) => {
  const { compiler, program } = compile(target);
  const instructions = [...program.instructions.values()];
  const { calls, functions } = compiler.sites;

  const isEngineCall = (address: number) => program.instructions.get(address)!.code === OP_ACTION;

  test('there is one for every engine call', () => {
    const written = instructions.filter((each) => each.code === OP_ACTION).map((each) => each.address);
    expect(calls.map((each) => each.address).filter(isEngineCall).sort((a, b) => a - b)).toEqual(written);
  });

  test('there is one for every call of a function, on its line', () => {
    const inside = calls.filter(({ address }) => !isEngineCall(address)).map(({ address, line }) => {
      const jump = program.instructions.get(address)!;
      expect(jump.code).toBe(OP_JSR);
      return [functions.find((each) => each.address === address + jump.offset)?.name, line];
    });
    expect(inside).toEqual([['Count', 18], ['Later', 22]]);
  });

  test('each has the line the call is on', () => {
    const lines = SOURCE.split('\n');
    for (const { address, line } of calls.filter((each) => isEngineCall(each.address))) {
      const call = program.instructions.get(address)!;
      const { name } = nwscriptActions('k1')[call.action];
      expect(lines[line - 1]).toContain(name);
      if (name === 'PrintInteger') expect(call.prevInstr.integer).toBe(line);
    }
  });

  test('functions begin where they are called', () => {
    expect(functions.map((each) => each.name).sort()).toEqual(['Count', 'Later', 'main']);
    for (const { address } of functions) expect(program.instructions.has(address)).toBe(true);
  });
});
