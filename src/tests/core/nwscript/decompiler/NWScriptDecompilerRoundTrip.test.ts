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
  'int NPC_PLAYER = -1;',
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
  'float IntToFloat(int nInteger);',
  'void RevealMap(vector vPoint=[0.0,0.0,0.0], int nRadius=-1);',
  'string GetModuleName();',
  'int GetGlobalBoolean(string sIdentifier);',
  'object GetNearestCreature(int nFirstCriteriaType, int nFirstCriteriaValue, object oTarget=OBJECT_SELF, int nNth=1, int nSecondCriteriaType=-1, int nSecondCriteriaValue=-1);',
  'string IntToString(int nInteger);',
  'vector GetPosition(object oTarget);',
  'void PrintFloat(float fFloat, int nWidth=18, int nDecimals=9);',
  'void PrintVector(vector vVector, int bPrepend);',
  'void PrintObject(object oObject);',
  'int GetGlobalNumber(string sIdentifier);',
  'int GetPartyMemberCount();',
  'vector Vector(float x=0.0f, float y=0.0f, float z=0.0f);',
].join('\n');

const TYPE: Record<string, NWScriptDataType> = {
  void: NWScriptDataType.VOID, int: NWScriptDataType.INTEGER, float: NWScriptDataType.FLOAT,
  string: NWScriptDataType.STRING, object: NWScriptDataType.OBJECT, action: NWScriptDataType.ACTION,
  vector: NWScriptDataType.VECTOR,
};

let actionTable: NWScriptParser;
let actionsMap: Record<number, { comment: string; name: string; type: NWScriptDataType; args: NWScriptDataType[]; defaults: (number | number[] | null)[] }>;

/** Literal default of a parsed argument (`-1` parses as a negation of 1). */
function defaultValue(node: any): number | number[] | null {
  if (node === undefined) return null;
  if (node.type === 'neg') return -((defaultValue(node.value) as number) ?? 0);
  if (node.type === 'array_literal') return node.elements.map((element: any) => defaultValue(element));
  return typeof node.value === 'number' ? node.value : null;
}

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
      defaults: action.arguments.map((argument: any) => defaultValue(argument.value)),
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

  test('early returns from a void function', () => {
    roundTrip(`void main(){ if(Random(2)){ return; } PrintInteger(1); }`);
    roundTrip(`void main(){ int n = Random(3); if(n == 1){ PrintInteger(5); return; } PrintInteger(n); }`);
    const nss = roundTrip(`void main(){
      int n = Random(3);
      if(n == 1){ if(Random(2)){ return; } PrintInteger(2); } else { PrintInteger(3); }
    }`);
    expect(nss.match(/return;/g)).toHaveLength(1);
  });

  test('an early return from a void function with parameters', () => {
    const nss = roundTrip(`void F(object o, int n){
        if(n > 0){ DelayCommand(IntToFloat(n), F(o, 0)); return; }
        int k = 15;
        PrintInteger(k + n);
      }
      void main(){ F(OBJECT_SELF, 2); }`);
    expect(nss).toMatch(/return;/);
  });

  test('locals are declared where they are reserved', () => {
    const nss = roundTrip(`void main(){
      object o = GetFirstPC();
      if(GetIsObjectValid(o)){
        int n = 1;
        while(GetIsObjectValid(o) && n < 9){
          float f1 = 3.0 + IntToFloat(Random(3));
          float f2 = f1 + 1.0;
          if(Random(2)){ DelayCommand(f1, ClearAllActions()); DelayCommand(f2, ClearAllActions()); }
          n++;
          o = GetNextPC();
        }
      }
    }`);
    expect(nss).toMatch(/while[^\n]*\n\s*\{\s*float \w+ = /);
  });

  test('a local declared in the else of an if whose then returns', () => {
    roundTrip(`object F(){
      if(Random(2)){ object a = GetFirstPC(); if(GetIsObjectValid(a)){ return a; } return OBJECT_INVALID; }
      else { float f = IntToFloat(Random(4)); if(f < 2.0){ return OBJECT_SELF; } }
      return OBJECT_INVALID;
    }
    void main(){ F(); }`);
  });

  test('a switch with a single case', () => {
    roundTrip(`void main(){ int n = Random(3); switch(n){ case 0: { int z = 5; PrintInteger(z); break; } default: PrintInteger(1); } }`);
    const nss = roundTrip(`void main(){ int n = Random(3); switch(n){ case 7: { int z = Random(5); PrintInteger(z); } break; } }`);
    expect(nss).toMatch(/switch/);
  });

  test('case labels written together keep their shared body', () => {
    const nss = roundTrip(`void main(){
      int x; int n = Random(9);
      switch(n){ case 1: case 2: x = 1; break; case 3: case 4: x = 2; break; }
      PrintInteger(x);
    }`);
    expect(nss).toMatch(/case 1:\s*case 2:\s*\w+ = 1;/);
  });

  test('trailing default arguments are left out', () => {
    const nss = roundTrip(`void main(){
      object a = GetNearestCreature(3, 1);
      object b = GetNearestCreature(3, 1, OBJECT_SELF, 2, 7);
      object c = GetNearestCreature(3, 1, OBJECT_SELF, 1, -1, 4);
      PrintString(GetTag(a) + GetTag(b) + GetTag(c));
    }`);
    expect(nss).toMatch(/GetNearestCreature\(3, 1\)/);
    expect(nss).toMatch(/GetNearestCreature\(3, 1, OBJECT_SELF, 2, 7\)/);
  });

  test('an argument pushed where a local later lives is not a local', () => {
    const nss = roundTrip(`void F(string sTag){
        if(sTag == "") sTag = GetTag(OBJECT_SELF);
        int n = 0;
        object o = GetObjectByTag(sTag, n);
        while(GetIsObjectValid(o)){ n++; o = GetObjectByTag(sTag, n); }
      }
      void main(){ F("a"); }`);
    expect(nss).not.toMatch(/object \w+ = OBJECT_SELF/);
  });

  test('a variable on its own is kept, as a for loop init', () => {
    const nss = roundTrip(`void main(){ int i = 1; for(i; i < 4; i++){ PrintInteger(i); } }`);
    expect(nss).toMatch(/for \((\w+); \(\1 < 4\)/);
  });

  test('a constant vector is a literal, not a Vector() call', () => {
    const nss = roundTrip(`void main(){ RevealMap([1.0, 2.0, 3.0], -1); RevealMap(); }`);
    expect(nss).toMatch(/RevealMap\(\[1\.0f, 2\.0f, 3\.0f\], -1\)/);
  });

  test('an else-if chain where every branch returns', () => {
    const nss = roundTrip(`int StartingConditional(){
      string s = GetModuleName();
      if(s == "a"){ return GetGlobalBoolean("A"); }
      else if(s == "b"){ return GetGlobalBoolean("B"); }
      else { return 0; }
    }`);
    expect(nss).toMatch(/else/);
  });

  test('a return inside a switch case', () => {
    roundTrip(`void main(){ int n = Random(3); switch(n){ case 1: PrintInteger(9); return; case 2: PrintInteger(2); break; } PrintInteger(1); }`);
    const nss = roundTrip(`void main(){
      int n = Random(3);
      switch(n){ case 1: if(!Random(2)){ PrintInteger(9); return; } break; case 2: break; default: PrintInteger(7); break; }
      PrintInteger(1);
    }`);
    expect(nss).toMatch(/default:/);
  });

  test('a break left after a return in a case', () => {
    const nss = roundTrip(`int StartingConditional(){
      int n = Random(3);
      switch(n){ case 1: return !Random(2); break; case 2: return 3; break; }
      return 0;
    }`);
    expect(nss.match(/break;/g)).toHaveLength(2);
  });

  test('a function that calls itself is not a loop', () => {
    const nss = roundTrip(`string F(int nType){ string s = ""; if(nType == 0){ s = F(100); } else { s = "x"; } return s; }
      void main(){ PrintString(F(0)); }`);
    expect(nss).not.toMatch(/while/);
  });

  test('a switch on a call does not repeat the call', () => {
    const nss = roundTrip(`void main(){ switch(Random(3)){ case 4: PrintInteger(4); break; case 5: PrintInteger(5); break; } PrintInteger(0); }`);
    expect(nss.match(/Random/g)).toHaveLength(1);
  });

  test('an assignment used as a condition is written once', () => {
    const nss = roundTrip(`void main(){ int n = Random(3); if(n = 0){ n = 1; } PrintInteger(n); }`);
    expect(nss.match(/= 0\)/g)).toHaveLength(1);
  });

  test('a routine called only inside another call keeps its return type', () => {
    const nss = roundTrip(`string S(int n){ return IntToString(n); }
      int B(int n){ return n > 0; }
      void main(){ PrintString("a" + S(B(5))); }`);
    expect(nss).toMatch(/^string sub\d\(int nParam1\)$/m);
    expect(nss).not.toMatch(/string sLocal/);
  });

  test('an unused comparison written as a statement is kept and popped', () => {
    const source = `void main(){ int n = Random(3); if(Random(9) == 5){ n == 1; } PrintInteger(n); }`;
    // EQ II, then MOVSP -4 straight after it.
    expect(Buffer.from(compile(source)).includes(Buffer.from([0x0b, 0x20, 0x1b, 0x00, 0xff, 0xff, 0xff, 0xfc]))).toBe(true);
    expect(roundTrip(source)).toMatch(/== 1\);/);
  });

  test('a return written after an if/else whose arms both return is kept', () => {
    const nss = roundTrip(`int F(int n){ int t = 5; if(n == 4){ return 1; } else { return 2; } return t; }
      void main(){ PrintInteger(F(Random(5))); }`);
    expect(nss.match(/return /g)).toHaveLength(3);
  });

  test('no return is invented after an if/else whose arms both return', () => {
    const nss = roundTrip(`int F(int n){ if(n == 4){ int k = Random(3); if(k > 0){ return k; } else { return 0; } } else { PrintInteger(3); return 2; } }
      void main(){ PrintInteger(F(Random(5))); }`);
    expect(nss.match(/return /g)).toHaveLength(3);
  });

  test('a named -1 constant and a written -1 stay apart', () => {
    const nss = roundTrip(`void main(){ int n = -1; int m = NPC_PLAYER; if(m == NPC_PLAYER){ n = m; } PrintInteger(n); }`);
    expect(nss).toMatch(/= -1;/);
    expect(nss.match(/NPC_PLAYER/g)).toHaveLength(2);
  });

  test('an if that returns inside a loop with an || test is not the loop test', () => {
    const nss = roundTrip(`int F(){ int n = 1; while(Random(2) || Random(3)){ if(Random(4) == 1){ return 1; } n++; } return 0; }
      void main(){ PrintInteger(F()); }`);
    expect(nss).toMatch(/\(Random\(2\) \|\| Random\(3\)\);/);
  });

  test('an object passed on unused to another routine keeps its type in both', () => {
    const nss = roundTrip(`void B(object o, int n){ PrintInteger(n); }
      void A(object o, int n){ B(o, n); }
      void main(){ A(OBJECT_SELF, Random(4) - 2); }`);
    expect(nss.match(/^void sub\d\(object oParam1, int nParam2\)$/gm)).toHaveLength(2);
  });

  test('an object local passed to an unused parameter types it, even inside a switch', () => {
    const nss = roundTrip(`int D(object n, int k){ return k; }
      void main(){ object o = GetObjectByTag("x", 1); int h; switch(Random(3)){ case 1: h = D(o, 3); break; case 2: h = D(o, 4); break; } PrintInteger(h); }`);
    expect(nss).toMatch(/^int sub1\(object oParam1, int nParam2\)$/m);
  });

  test('a switch whose other arms return ends at its one break', () => {
    const nss = roundTrip(`int F(int n, int k){ int a = 0; switch(k){ case 2: a = Random(n); break; default: return 0; }
      if(Random(3)){ int x = (a * 30) / 100; a = a + x; } return a; }
      void main(){ PrintInteger(F(1, 2)); }`);
    expect(nss).toMatch(/}\s*if \(Random\(3\)\)/);
  });

  test('a local declared after a switch with a returning case is declared', () => {
    roundTrip(`int F(int n, int k){ int a = 0; switch(k){ case 2: return 2; }
      if(Random(3)){ int x = (a * 30) / 100; a = a + x; } return a; }
      void main(){ PrintInteger(F(1, 2)); }`);
  });

  test('a return written as the last statement of a void routine is kept', () => {
    expect(roundTrip(`void main(){ PrintInteger(2); return; }`)).toMatch(/return;/);
    expect(roundTrip(`void F(int n){ int q = 2; PrintInteger(q); return; }
      void main(){ F(1); }`)).toMatch(/return;/);
    expect(roundTrip(`void main(){ if(Random(2)){ PrintInteger(1); } }`)).not.toMatch(/return;/);
  });

  test('a return inside a switch on a call does not repeat the call', () => {
    const nss = roundTrip(`void main(){ switch(Random(3)){ case 1: { int a = Random(2); if(a){ return; } PrintInteger(a); } break; } PrintInteger(9); }`);
    expect(nss.match(/Random\(3\)/g)).toHaveLength(1);
  });

  test('a default written together with a case shares its body', () => {
    expect(roundTrip(`void main(){ switch(Random(4)){ case 1: PrintInteger(1); break; case 2: default: PrintInteger(2); break; } }`))
      .toMatch(/case 2:\s*default:/);
    expect(roundTrip(`void main(){ switch(Random(4)){ case 2: default: PrintInteger(2); break; case 1: PrintInteger(1); break; } }`))
      .toMatch(/case 2:\s*default:[\s\S]*case 1:/);
  });

  test('statements written after a return are kept', () => {
    expect(roundTrip(`int f(int a){ int b = a; if(a == 2) return 3; PrintInteger(b); int t; return t; return t; } void main(){ f(1); }`))
      .toMatch(/return (\w+);\s*return \1;/);
    expect(roundTrip(`void f(int a){ int b = a; PrintInteger(b); return; return; } void main(){ f(1); }`))
      .toMatch(/return;\s*return;/);
  });

  test('a returned value is not repeated as a statement when an else follows', () => {
    const nss = roundTrip(`int StartingConditional(){ int n = Random(3); if(n == 1){ return Random(5); } else { return 0; } return 0; }`);
    expect(nss.match(/Random\(5\)/g)).toHaveLength(1);
  });

  test('a do/while body keeps the code it starts with', () => {
    expect(roundTrip(`void main(){ int b = 0; int t = Random(3); do { switch(t){ case 1: b = 1; break; case 2: b = 2; break; } } while(!b); }`))
      .toMatch(/do\s*\{\s*switch/);
    expect(roundTrip(`void main(){ int b = 0; do { int x = Random(3); PrintInteger(x); if(x == 1){ b = 1; } } while(!b); }`))
      .toMatch(/do\s*\{\s*int \w+ = Random\(3\);[\s\S]*if/);
    expect(roundTrip(`void main(){ int b = 0; int t = Random(3); do { if(t == 1){ b = 1; } else { b = 2; } } while(!b); }`))
      .toMatch(/do\s*\{\s*if[\s\S]*else/);
  });

  test('a called routine that is a single block lends the caller no locals', () => {
    const nss = roundTrip(`void f(int a){ object o = GetFirstPC(); } void main(){ f(64); }`);
    expect(nss.match(/object \w+/g)).toHaveLength(1);
  });

  test('a float no rounded decimal reads back to is still written exactly', () => {
    roundTrip(`void main(){ DelayCommand(0.93000004, PrintString("a")); DelayCommand(0.0009999999, PrintString("b")); }`);
  });

  test('a return after a call with no result inside a switch on a call does not repeat the call', () => {
    const nss = roundTrip(`void main(){ switch(Random(3)){ case 1: { object o = GetFirstPC(); if(!GetIsObjectValid(o)){ PrintString("x"); return; } PrintString("y"); } break; } }`);
    expect(nss.match(/Random\(3\)/g)).toHaveLength(1);
  });

  test('an if that ends the last case is not given a break', () => {
    const nss = roundTrip(`void main(){ int n = Random(9); switch(n){ case 1: PrintInteger(9); break; case 2: if(Random(3) >= 2){ object o = GetFirstPC(); PrintInteger(2); } } }`);
    expect(nss.match(/break;/g)).toHaveLength(1);
  });

  test('a component read straight off a vector call is kept', () => {
    const nss = roundTrip(`void main(){ float f = GetPosition(OBJECT_SELF).y; PrintFloat(f + GetPosition(GetFirstPC()).z); }`);
    expect(nss).toMatch(/GetPosition\(OBJECT_SELF\)\.y/);
    // The call's vector is reduced to its component in place, as the retail compiler does.
    const ncs = Buffer.from(compile(`void main(){ PrintFloat(GetPosition(OBJECT_SELF).y); }`));
    const destruct = ncs.indexOf(Buffer.from([0x21, 0x01, 0x00, 0x0c, 0x00, 0x04, 0x00, 0x04]));
    expect(destruct).toBeGreaterThan(5);
    expect(ncs[destruct - 5]).toBe(0x05);
  });

  test('locals after a retail || keep their slots', () => {
    const nss = roundTrip(`void main(){ float s = 1.0; int n; float a; float b; vector v; if(GetIsObjectValid(OBJECT_SELF) || n <= 0){ n = 1; } v = GetPosition(OBJECT_SELF); v.y = 0.0; PrintVector(v, 0); n = 2; a = 1.0; b = 2.0; PrintFloat(a + b + s); }`);
    expect(nss).not.toMatch(/\bstruct \w+/);
  });

  test('a nested scope written inside a body keeps its braces', () => {
    expect(roundTrip(`void main(){ int i = Random(3); { string s = IntToString(i); PrintString(s); } PrintInteger(i); }`))
      .toMatch(/\{\s*string \w+ = IntToString\(\w+\);\s*PrintString\(\w+\);\s*\}\s*PrintInteger/);
    expect(roundTrip(`void main(){ int i; while(i < 23){ { string s = IntToString(i); PrintString(s); } i = i + 2; } }`))
      .toMatch(/while[^{]*\{\s*\{\s*string/);
    roundTrip(`void main(){ int i = Random(3); { int a = i + 1; { float f = IntToFloat(a); PrintFloat(f); } PrintInteger(a); } PrintInteger(i); }`);
    roundTrip(`void main(){ int i = Random(3); { int a = i + 1; PrintInteger(a); } { vector v = GetPosition(OBJECT_SELF); PrintVector(v, 0); } while(i < 5){ i++; } }`);
    roundTrip(`int F(int n){ int r = n; { int t = n * 2; r = r + t; } return r; } void main(){ PrintInteger(F(3)); }`);
  });

  test('locals at the end of a loop body are not taken for a nested scope', () => {
    const nss = roundTrip(`int StartingConditional(){ int n = Random(3) + 1; int i; int t = 0; for(i = 2; i <= n; i++){ int p = Random(i); switch(p){ case 0: t = t + 1; break; case 1: t = t + 2; break; } } if(t > 0){ return 1; } return 0; }`);
    // A brace opening after a plain statement would be a nested scope.
    expect(nss).not.toMatch(/;\s*\n\s*\{/);
    roundTrip(`void main(){ int i; do { int a = Random(3); PrintInteger(a); i++; } while(i < 4); PrintInteger(i); }`);
  });

  test('a nested scope that ends a body is released apart from the body', () => {
    expect(roundTrip(`void main(){ object o = GetFirstPC(); if(o != OBJECT_SELF){ return; } { object g = GetObjectByTag("G"); PrintObject(g); } }`))
      .toMatch(/\{\s*object \w+ = GetObjectByTag\("G"\);\s*PrintObject\(\w+\);\s*\}\s*\}/);
    roundTrip(`void main(){ int i = Random(3); if(i > 1){ int a = i; { int b = a + 1; PrintInteger(b); } } else { int c = i; { int d = c + 1; PrintInteger(d); } } PrintInteger(i); }`);
    roundTrip(`void main(){ int i; while(i < 3){ i++; int a = i; { int b = a + 1; PrintInteger(b); } } }`);
    // A routine's last release before returning drops its parameters, not a scope.
    expect(roundTrip(`void f(object o){ PrintObject(o); int a = Random(4); if(!a){ a = 25; } int b = a; PrintInteger(b); } void main(){ f(OBJECT_SELF); }`))
      .not.toMatch(/;\s*\n\s*\{/);
  });

  test('a loop whose update is written inside its body scope stays a while', () => {
    const nss = roundTrip(`void main(){ object o = GetFirstPC(); int n = 1; while(GetIsObjectValid(o)){ { float f = IntToFloat(n); PrintFloat(f); n++; o = GetNextPC(); } } }`);
    expect(nss).toMatch(/while/);
    expect(nss).not.toMatch(/for \(/);
  });

  test('the last component of a vector set right after it is declared is kept', () => {
    expect(roundTrip(`void main(){ vector v; v.z = 30.0; PrintVector(v, 0); }`)).toMatch(/\.z = 30\.0f?;/);
    roundTrip(`void main(){ int i = 2; vector v; v.z = 30.0; v.x = 1.0; PrintVector(v, i); }`);
  });

  test('statements written after a case break are kept', () => {
    expect(roundTrip(`void main(){ int a = 2; int b = 6; int n = Random(3); int c; switch(n){ case 1: c = a; break; case 2: c = b; break; c = a; } PrintInteger(c); }`))
      .toMatch(/break;\s*\w+ = \w+;\s*\}/);
    roundTrip(`void main(){ int n = Random(3); switch(n){ case 1: PrintInteger(1); break; PrintInteger(9); case 2: PrintInteger(2); break; } }`);
    roundTrip(`void main(){ int n = Random(3); switch(n){ case 1: Random(2); break; PrintInteger(9); } }`);
  });

  test('a case that returns does not take in the routine epilogue', () => {
    const nss = roundTrip(`int StartingConditional(){ int n = Random(9); switch(n){ case 1: if(GetGlobalNumber("A") == 1){ return 1; } case 3: if(GetGlobalNumber("B") == 1){ return 1; } case 4: if(GetGlobalNumber("C") == 1){ return 1; } } return 0; }`);
    expect(nss).not.toMatch(/return;/);
  });

  test('a nested scope opening just before an if takes the whole if in', () => {
    expect(roundTrip(`int StartingConditional(){ object o = GetFirstPC(); PrintObject(o); { int n = 100; if(GetIsObjectValid(o) == 0){ int k = n + 1; PrintInteger(k); } PrintInteger(2); } return 0; }`))
      .toMatch(/\{\s*int \w+ = 100;\s*if/);
  });

  test('a second break written in a case is kept', () => {
    expect(roundTrip(`void main(){ int n = Random(4); if(n > 0){ switch(n){ case 1: PrintInteger(1); break; case 3: PrintInteger(3); break; break; } } }`))
      .toMatch(/break;\s*break;/);
    roundTrip(`void main(){ int n = Random(4); switch(n){ case 1: PrintInteger(1); break; break; case 3: PrintInteger(3); break; } PrintInteger(n); }`);
  });

  test('a parameter the routine never reads takes the type its callers pass', () => {
    expect(roundTrip(`void F(object o, string s){ PrintObject(o); } void main(){ object a = GetFirstPC(); string t = GetTag(a); DelayCommand(1.0, F(a, t)); F(a, t); }`))
      .toMatch(/void \w+\(object \w+, string \w+\);/);
  });

  test('a default written before cases keeps its place', () => {
    expect(roundTrip(`void main(){ int n = Random(3); switch(n){ default: PrintInteger(2); break; case 1: PrintInteger(1); break; } }`))
      .toMatch(/default:[\s\S]*case 1:/);
    roundTrip(`void main(){ int n = Random(3); switch(n){ case 0: PrintInteger(0); break; default: PrintInteger(2); break; case 1: PrintInteger(1); break; } }`);
    roundTrip(`void main(){ int n = Random(3); switch(n){ default: PrintInteger(2); case 1: PrintInteger(1); break; } }`);
    roundTrip(`void main(){ int n = Random(3); switch(n){ case 3: PrintInteger(3); default: PrintInteger(2); case 1: PrintInteger(1); break; } }`);
  });

  test('a parameter set in dead code after a return is not a return', () => {
    expect(roundTrip(`int F(int n){ return n; n = 2; return n; } void main(){ PrintInteger(F(3)); }`))
      .toMatch(/return \w+;\s*\w+ = 2;\s*return \w+;/);
  });

  test('a case scope ends at its break, before dead code', () => {
    expect(roundTrip(`void main(){ int n = Random(3); switch(n){ case 1: { int k = n + 1; PrintInteger(k); } break; PrintInteger(9); } PrintInteger(n); }`))
      .toMatch(/\}\s*break;\s*PrintInteger\(9\);/);
  });

  test('ifs and loops written after a return keep their structure', () => {
    expect(roundTrip(`void main(){ int n = Random(3); return; if (n > 0) { n = n - 6; PrintInteger(n); } PrintInteger(1); }`))
      .toMatch(/return;\s*if \([^)]*\)\)?\s*\{\s*\w+ = /);
    roundTrip(`void main(){ int n = Random(3); return; if (n > 0) { PrintInteger(2); } else { PrintInteger(3); } PrintInteger(1); }`);
    roundTrip(`void main(){ int n = Random(3); int c; return; if (n > 0) { n = n - 6; if (n <= 0) { c = 0; while (c < GetPartyMemberCount()) { PrintInteger(c); c++; } } PrintInteger(n); } }`);
  });

  test('locals declared after a return', () => {
    expect(roundTrip(`void main(){ int n = Random(3); return; int k = n + 5; PrintInteger(k); }`))
      .toMatch(/return;\s*int \w+ = /);
    roundTrip(`void main(){ object o = GetFirstPC(); return; vector v = GetPosition(o); PrintVector(v, 0); }`);
    roundTrip(`int StartingConditional(){ object o = GetFirstPC(); PrintObject(o); return 0; vector v = GetPosition(o); if (v.x > 6000.0) { return 0; } float f = 1.1; v = v + Vector(f, 0.0, 0.0); PrintVector(v, 0); return 0; }`);
  });

  test('a loop whose body always returns is still a loop', () => {
    expect(roundTrip(`void main(){ int a = Random(4); while (a < 5) { PrintInteger(a); return; } PrintInteger(9); }`))
      .toMatch(/while \(/);
    expect(roundTrip(`void main(){ int a; for (a = 0; a < 5; a++) { PrintInteger(a); return; } PrintInteger(9); }`))
      .toMatch(/return;\s*\w+\+\+;/);
    expect(roundTrip(`void main(){ int n = Random(3); int a; int b = 50; for (a = 0; a <= b; a++) { object o = GetObjectByTag("x", a); if (GetIsObjectValid(o)) { PrintObject(o); } return; } }`))
      .toMatch(/return;\s*\}\s*\w+\+\+;/);
  });
});
