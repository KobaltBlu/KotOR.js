import { beforeAll, describe, expect, jest, test } from '@jest/globals';
import { NWScriptParser } from '@core/nwscript/compiler/NWScriptParser';
import { NWScriptCompiler } from '@core/nwscript/compiler/NWScriptCompiler';
import { formatNcsDisassembly, inspectNcs } from '@core/nwscript/inspect/ncsInspection';

/** Actions the scripts call, at their K1 action numbers. Every other slot is a placeholder. */
const ACTIONS: Record<number, string> = {
  42: 'int GetIsObjectValid(object oObject);',
  548: 'object GetFirstPC();',
};

function buildActionTable(): string {
  const lines = ['int TRUE = 1;', 'int FALSE = 0;'];
  const last = Math.max(...Object.keys(ACTIONS).map(Number));
  for (let i = 0; i <= last; i++) {
    lines.push(ACTIONS[i] ?? `void UnusedAction${i}();`);
  }
  return lines.join('\n');
}

let actionTable: NWScriptParser;

function compile(source: string): { parseErrors: unknown[]; compileErrors: unknown[]; asm: string } {
  const parser = actionTable.clone();
  parser.parseScript(source);
  if (parser.errors.length) {
    return { parseErrors: parser.errors, compileErrors: [], asm: '' };
  }
  const compiler = new NWScriptCompiler(parser.program as any);
  const ncs = compiler.compile();
  return {
    parseErrors: [],
    compileErrors: compiler.errors,
    asm: compiler.errors.length ? '' : formatNcsDisassembly(inspectNcs(ncs as Uint8Array)),
  };
}

describe('function prototypes and definitions', () => {
  beforeAll(() => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    actionTable = new NWScriptParser(buildActionTable());
    log.mockRestore();
  });

  test('the body uses the definition parameter names when they differ from the prototype', () => {
    const { parseErrors, compileErrors, asm } = compile(`
int IsValid(object oParam1);

int IsValid(object oCaller)
{
  return GetIsObjectValid(oCaller);
}

int StartingConditional()
{
  return IsValid(GetFirstPC());
}
`);
    expect(parseErrors).toEqual([]);
    expect(compileErrors).toEqual([]);
    expect(asm).toContain('ACTION Action_002A(002A), 01'); // GetIsObjectValid
  });

  test('a default value declared only on the prototype still applies', () => {
    const { parseErrors, compileErrors, asm } = compile(`
int Pick(int nValue = 7);

int Pick(int nChosen)
{
  return nChosen;
}

int StartingConditional()
{
  return Pick();
}
`);
    expect(parseErrors).toEqual([]);
    expect(compileErrors).toEqual([]);
    expect(asm).toContain('CONSTI 00000007');
  });
});
