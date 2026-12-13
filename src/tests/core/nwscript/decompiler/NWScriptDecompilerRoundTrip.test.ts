/**
 * Decompiler round trips: compile a script, decompile the bytecode, recompile the decompiled
 * source and expect the same bytes. Byte equality proves the decompiled source means the same
 * thing as the original, statement for statement.
 */
import { beforeAll, describe, expect, jest, test } from '@jest/globals';
import { NWScriptParser } from '@core/nwscript/compiler/NWScriptParser';
import { NWScriptCompiler } from '@core/nwscript/compiler/NWScriptCompiler';
import { NCSProgram } from '@core/nwscript/NCSProgram';
import { NWScriptDecompiler } from '@core/nwscript/decompiler/NWScriptDecompiler';
import { NWScriptDataType } from '@core/enums/nwscript/NWScriptDataType';

const ACTION_TABLE = [
  'int TRUE = 1;',
  'int FALSE = 0;',
  'object OBJECT_SELF = 0x7fffffff;',
  'object OBJECT_INVALID = 0x7f000000;',
  'void PrintInteger(int nInteger);',
  'void PrintString(string sString);',
  'int Random(int nMaxInteger);',
  'object GetFirstPC();',
  'object GetNextPC();',
  'int GetIsObjectValid(object oObject);',
  'string GetTag(object oObject);',
  'int FindSubString(string sString, string sSubString);',
  'void DelayCommand(float fSeconds, action aActionToDelay);',
  'void AssignCommand(object oActionSubject, action aActionToAssign);',
  'void ClearAllActions();',
  'object GetObjectByTag(string sTag, int nNth=0);',
  'int GetLevel(int nClass, object oCreature=OBJECT_SELF);',
].join('\n');

const TYPE: Record<string, NWScriptDataType> = {
  void: NWScriptDataType.VOID, int: NWScriptDataType.INTEGER, float: NWScriptDataType.FLOAT,
  string: NWScriptDataType.STRING, object: NWScriptDataType.OBJECT, action: NWScriptDataType.ACTION,
};

let actionTable: NWScriptParser;
let actionsMap: Record<number, { comment: string; name: string; type: NWScriptDataType; args: NWScriptDataType[] }>;

beforeAll(() => {
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  actionTable = new NWScriptParser(ACTION_TABLE);
  log.mockRestore();
  actionsMap = {};
  for (const action of actionTable.engine_actions as any[]) {
    actionsMap[action.index] = {
      comment: '',
      name: action.name,
      type: TYPE[action.returntype.value],
      args: action.arguments.map((argument: any) => TYPE[argument.datatype.value]),
    };
  }
});

function compile(source: string): Uint8Array {
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  try {
    const parser = actionTable.clone();
    parser.parseScript(source);
    expect(parser.errors.map((e) => e.message)).toEqual([]);
    const compiler = new NWScriptCompiler(parser.program as any);
    const ncs = compiler.compile() as Uint8Array;
    expect(compiler.errors.map((e) => e.message)).toEqual([]);
    return ncs;
  } finally {
    log.mockRestore();
  }
}

function decompile(ncs: Uint8Array): string {
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    return new NWScriptDecompiler(new NCSProgram(ncs, { actionsMap }) as any).decompile();
  } finally {
    log.mockRestore();
    warn.mockRestore();
  }
}

/** Decompiles the compiled source, checks the recompiled bytes match, returns the decompiled text. */
function roundTrip(source: string): string {
  const original = compile(source);
  const nss = decompile(original);
  expect(Buffer.from(compile(nss))).toEqual(Buffer.from(original));
  return nss;
}

describe('decompiler round trips', () => {
  test('a return inside a loop body is kept', () => {
    const nss = roundTrip(`int StartingConditional(){
      int i;
      for(i = 1; i < 3; i++){ if(GetLevel(i) > 0){ return FALSE; } }
      return TRUE;
    }`);
    expect(nss).toMatch(/return 0;/);
  });

  test('an if with no else at the end of a loop body is not a continue', () => {
    const nss = roundTrip(`void main(){
      object o = GetFirstPC();
      while(GetIsObjectValid(o)){ if(Random(2)){ PrintInteger(1); } o = GetNextPC(); }
    }`);
    expect(nss).not.toMatch(/continue/);
  });

  test('the jump over an else that lands on the loop latch is not a continue', () => {
    const nss = roundTrip(`void main(){
      int n = 0;
      object o = GetFirstPC();
      while(GetIsObjectValid(o)){
        if(Random(2)){ PrintInteger(1); } else { PrintInteger(2); }
        n++;
        o = GetNextPC();
      }
    }`);
    expect(nss).not.toMatch(/continue/);
  });

  test('a delayed command inside a loop keeps the loop body', () => {
    const nss = roundTrip(`void main(){
      int n = 0;
      object o = GetObjectByTag("G", n);
      while(GetIsObjectValid(o)){ DelayCommand(2.0, AssignCommand(o, ClearAllActions())); n++; o = GetObjectByTag("G", n); }
    }`);
    expect(nss).not.toMatch(/continue/);
    expect(nss).toMatch(/DelayCommand/);
  });

  test('the break that ends the last case of a switch is kept', () => {
    roundTrip(`void main(){
      int n = Random(3);
      switch(n){ case 0: { PrintInteger(0); break; } case 1: { PrintInteger(1); break; } }
    }`);
  });

  test('an assignment used as a value', () => {
    const nss = roundTrip(`void main(){
      int i; int a; int b;
      string s = GetTag(OBJECT_SELF);
      if((i = FindSubString(s, "[")) >= 0){ PrintInteger(i); }
      a = b = 5;
      PrintInteger(a + b);
    }`);
    expect(nss).toMatch(/if \(\(\(\w+ = FindSubString\(\w+, "\["\)\) >= 0\)\)/);
    expect(nss.match(/FindSubString/g)).toHaveLength(1);
  });

  test('parameters can be assigned and incremented', () => {
    const nss = roundTrip(`void F(int n, string s){
        n = n + 1; s = s + "x";
        while(n > 0){ PrintInteger(n); n--; }
        if((n = Random(5)) > 2){ PrintString(s); }
      }
      void main(){ F(3, "a"); }`);
    expect(nss).not.toMatch(/sp_/);
  });

  test('increments used as values keep prefix and postfix order', () => {
    const nss = roundTrip(`int g = 3;
      void main(){
        int n = 3;
        PrintInteger(n++); PrintInteger(++n); ++n; n--;
        PrintInteger(g++); g++; PrintInteger(--g);
      }`);
    expect(nss).toMatch(/PrintInteger\(\w+\+\+\)/);
    expect(nss).toMatch(/PrintInteger\(\+\+\w+\)/);
    expect(nss).not.toMatch(/g_bp_/);
  });

  test('a for loop whose body shares a block with its increment', () => {
    const nss = roundTrip(`void main(){ int i; for(i = 0; i < 3; i++){ PrintInteger(i); PrintInteger(i * 2); } }`);
    expect(nss).toMatch(/for \(.*; \w+\+\+\)/);
  });
});
