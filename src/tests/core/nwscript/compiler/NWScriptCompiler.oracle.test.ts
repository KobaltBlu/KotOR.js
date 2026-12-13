/**
 * @jest-environment node
 *
 * Golden NCS diff: KotOR.js vs nwnnsscomp.exe (-c -g 1).
 * Run: npx jest --config jest.compiler.config.js --coverage=false
 *
 * Mismatch classes (see plan):
 * A — align KotOR.js to CScriptCompiler / CNsc semantics
 * B — smell-test: keep KotOR.js (oracle/ wrong or intentional)
 * C — undecided / needs more investigation
 *
 * mapping (NWN EE CScriptCompiler, not legacy CNsc* names):
 * InitializeFinalCode → "NCS V1.0", size cursor 0x0d
 * PreVisitGenerateCode node 0x29 → STORE_STATE 0x2C type 0x10 + JMP
 * PreVisitGenerateCode node 0x49 → #globals label
 * GenerateCodeForSwitchLabels → JMP 0x1d + case label symbols
 */
import { describe, expect, test } from '@jest/globals';
import {
  compareFixture,
  compileKotOR,
  hexDump,
} from '../../../compileOracleHarness';

function expectMatch(name: string, source: string) {
  const r = compareFixture(name, source);
  if (!r.equal) {
    throw new Error(
      `${name} NCS mismatch\nKotOR:  ${hexDump(r.kotor)}\nOracle: ${hexDump(r.oracle)}`,
    );
  }
  expect(r.equal).toBe(true);
}

describe('NWScriptCompiler vs nwnnsscomp (K1)', () => {
  test('empty main', () => {
    expectMatch('empty_main', 'void main() {\n}\n');
  });

  test('StartingConditional returns 1', () => {
    expectMatch(
      'starting_conditional',
      'int StartingConditional() {\n  return 1;\n}\n',
    );
  });

  test('global int + main read', () => {
    expectMatch(
      'global_int',
      'int g_n = 7;\nvoid main() {\n  g_n = g_n + 1;\n}\n',
    );
  });

  test('local assign and return via StartingConditional', () => {
    expectMatch(
      'local_assign',
      'int StartingConditional() {\n  int n = 3;\n  n = n + 2;\n  return n;\n}\n',
    );
  });

  test('if / else', () => {
    expectMatch(
      'if_else',
      'void main() {\n  int n = 1;\n  if (n) {\n    n = 2;\n  } else {\n    n = 3;\n  }\n}\n',
    );
  });

  test('while loop', () => {
    expectMatch(
      'while_loop',
      'void main() {\n  int n = 0;\n  while (n < 3) {\n    n = n + 1;\n  }\n}\n',
    );
  });

  test('for loop', () => {
    expectMatch(
      'for_loop',
      'void main() {\n  int i;\n  for (i = 0; i < 3; i++) {\n  }\n}\n',
    );
  });

  test('do while', () => {
    expectMatch(
      'do_while',
      'void main() {\n  int n = 0;\n  do {\n    n = n + 1;\n  } while (n < 2);\n}\n',
    );
  });

  test('switch with default', () => {
    expectMatch(
      'switch_default',
      'void main() {\n  int n = 1;\n  switch (n) {\n    case 0: n = 10; break;\n    case 1: n = 20; break;\n    default: n = 30; break;\n  }\n}\n',
    );
  });

  test('subroutine call order', () => {
    expectMatch(
      'sub_call',
      'void helper() {\n}\nvoid main() {\n  helper();\n}\n',
    );
  });

  /**
   * Class B — nwnnsscomp -g 1 rejects `const` ("Syntax error at const").
   * KotOR.js folds const scalars (no runtime slot), matching BioWare/NWN toolchain
   * comments in NWScriptCompiler. K1 game scripts do not use `const` in nwscript.nss.
   * Smell-test: do not cripple KotOR to match this nwnnsscomp gap.
   */
  test('const int folded at use (KotOR-only; nwnnsscomp K1 lacks const)', () => {
    const source = 'const int C = 5;\nvoid main() {\n  int n = C;\n}\n';
    // `const` is a KotOR.js addition: the retail target has no such keyword.
    expect(compileKotOR(source, 'retail').errors.length).toBeGreaterThan(0);
    const { ncs, errors } = compileKotOR(source, 'enhanced');
    expect(errors.length).toBe(0);
    expect(ncs.length).toBeGreaterThan(13);
    // No global #globals SAVEBP pattern expected for const-only script (no runtime globals).
    // Empty-main-sized or slightly larger (CONSTI + store local) without SAVEBP (0x2A).
    const hasSaveBp = [...ncs].includes(0x2a);
    expect(hasSaveBp).toBe(false);
  });

  test('vector local assign', () => {
    expectMatch(
      'vector_assign',
      'void main() {\n  vector v = Vector(1.0, 2.0, 3.0);\n  v = Vector(4.0, 5.0, 6.0);\n}\n',
    );
  });

  test('struct field assign (single slot)', () => {
    expectMatch(
      'struct_field',
      'struct S { int a; };\nvoid main() {\n  struct S s;\n  s.a = 9;\n}\n',
    );
  });

  /** Class A target: multi-slot struct field store (vector = 12 bytes). */
  test('struct vector field assign', () => {
    expectMatch(
      'struct_vector_field',
      'struct S { vector v; };\nvoid main() {\n  struct S s;\n  s.v = Vector(1.0, 2.0, 3.0);\n}\n',
    );
  });

  test('engine action PrintString', () => {
    expectMatch(
      'action_print',
      'void main() {\n  PrintString("hi");\n}\n',
    );
  });

  /** Exercises STORE_STATE (0x2C/0x10) + JMP + action thunk — PreVisitGenerateCode node 0x29. */
  test('DelayCommand action callback (STORE_STATE)', () => {
    expectMatch(
      'store_state_delay',
      'void main() {\n  DelayCommand(1.0, PrintString("x"));\n}\n',
    );
  });

  /**
   * Retail quirk (kept on the retail target): `||` emits `CPTOPSP; JZ rhs; CPTOPSP; JZ join`.
   * The second JZ tests a copy of a true value, so it is dead and rhs always runs.
   */
  test('logical || keeps the retail dead JZ', () => {
    expectMatch(
      'logical_or',
      'void main() {\n  int a = 1;\n  int b = 0;\n  int c = a || b;\n}\n',
    );
  });

  test('logical || as an if condition', () => {
    expectMatch(
      'logical_or_if',
      'void main() {\n  int a = 1;\n  int b = 0;\n  if (a || b) {\n    a = 2;\n  }\n}\n',
    );
  });

  test('logical && short-circuit', () => {
    expectMatch(
      'logical_and',
      'void main() {\n  int a = 1;\n  int b = 0;\n  int c = a && b;\n}\n',
    );
  });

  /** Retail quirk (kept on the retail target): the initializer's `n` is the new local, not the parameter. */
  test('initializer that shadows a parameter reads the new local', () => {
    expectMatch(
      'shadowed_initializer',
      'int Sub(int n) {\n  int n = n + 1;\n  return n;\n}\nvoid main() {\n  int r = Sub(3);\n}\n',
    );
  });

  test('vector == and != use EQUALTT/NEQUALTT size 12', () => {
    expectMatch(
      'vector_equality',
      'void main() {\n  vector a = Vector(1.0, 2.0, 3.0);\n  vector b = Vector(1.0, 2.0, 3.0);\n  int c = a == b;\n  int d = a != b;\n}\n',
    );
  });

  test('struct == and != copy the whole struct and use EQUALTT/NEQUALTT', () => {
    expectMatch(
      'struct_equality',
      'struct S { int x; float y; };\nvoid main() {\n  struct S a;\n  struct S b;\n  int c = a == b;\n  int d = a != b;\n}\n',
    );
  });

  test('engine type == stays a typed compare', () => {
    expectMatch(
      'location_equality',
      'void main() {\n  location a = GetStartingLocation();\n  location b = GetStartingLocation();\n  int c = a == b;\n}\n',
    );
  });

  test('StartingConditional with a global copies its result out of the globals frame', () => {
    expectMatch(
      'starting_conditional_global',
      'int g = 0;\nint StartingConditional() {\n  return 1;\n}\n',
    );
  });

  test('StartingConditional reading globals of mixed size', () => {
    expectMatch(
      'starting_conditional_globals_read',
      'int g = 0;\nint h = 2;\nvector v;\nint StartingConditional() {\n  return g + h;\n}\n',
    );
  });

  test('assignment to a parameter from inside a nested block', () => {
    expectMatch(
      'parameter_assign',
      'void Sub(int nNumber) {\n  object o = OBJECT_SELF;\n  if (nNumber > 0) {\n    int s = 7;\n    nNumber = s - nNumber;\n    PrintInteger(nNumber);\n  }\n}\nvoid main() {\n  Sub(3);\n}\n',
    );
  });

  test('compound assignment, ++ and -- on parameters', () => {
    expectMatch(
      'parameter_compound',
      'void Sub(int n, float f) {\n  int a = 1;\n  n += a;\n  f *= 2.0;\n  n++;\n  --n;\n  PrintInteger(n);\n}\nvoid main() {\n  Sub(3, 1.0);\n}\n',
    );
  });

  test('every break emits its JMP, including the last one in the switch', () => {
    expectMatch(
      'switch_last_break',
      'void main() {\n  int n = 1;\n  int k = 0;\n  switch (n) {\n    case 0: k = 1; break;\n    case 1: { k = 2; } break;\n  }\n}\n',
    );
  });

  test('a local declared in a case is popped once, after the last case, and breaks jump past it', () => {
    expectMatch(
      'switch_case_local',
      'void main() {\n  int n = 1;\n  int k = 0;\n  switch (n) {\n    case 0: k = 1; break;\n    case 1:\n      int t = 5;\n      k = t;\n    break;\n  }\n}\n',
    );
  });

  test('break out of blocks with locals is a bare JMP', () => {
    expectMatch(
      'switch_break_in_block',
      'void main() {\n  int n = 1;\n  int k = 0;\n  switch (n) {\n    case 0: if (k == 0) { break; } k = 1; break;\n    case 1: if (k == 0) { int z = 1; break; } k = 2; break;\n  }\n}\n',
    );
  });

  test('a default written between cases is laid out in source order', () => {
    expectMatch(
      'switch_default_middle',
      'void main() {\n  int n = 1;\n  int k = 0;\n  switch (n) {\n    case 0: k = 1; break;\n    default: k = 9; break;\n    case 1: k = 2; break;\n  }\n}\n',
    );
  });

  test('loop break and continue leave block locals on the stack', () => {
    expectMatch(
      'loop_break_continue_locals',
      'void main() {\n  int k = 0;\n  while (k < 3) {\n    int t = 1;\n    k = k + t;\n    if (k == 1) { int z = 2; continue; }\n    if (k == 2) { int y = 3; break; }\n  }\n}\n',
    );
  });

  test('an unused action result is popped straight away inside if and else bodies', () => {
    expectMatch(
      'discard_in_if',
      'void main() {\n  int a = 1;\n  if (a || a) {\n    CreateItemOnObject("x", GetFirstPC());\n    AwardStealthXP(GetFirstPC());\n  } else {\n    SetPartyLeader(-1);\n    SetPartyLeader(-1);\n  }\n}\n',
    );
  });

  test('an unused action result is popped straight away inside case and default bodies', () => {
    expectMatch(
      'discard_in_switch',
      'void main() {\n  int n = 1;\n  switch (n) {\n    case 1:\n      SetPartyLeader(-1);\n      SetPartyLeader(-1);\n    break;\n    default:\n      SetPartyLeader(-1);\n      SetPartyLeader(-1);\n    break;\n  }\n}\n',
    );
  });

  test('STORE_STATE counts the return slot, arguments and locals of the current function', () => {
    expectMatch(
      'store_state_frame',
      'void W() {\n}\nint F(int a) {\n  int c = 2;\n  DelayCommand(1.0, W());\n  return c;\n}\nvoid main() {\n  int r = F(1);\n}\n',
    );
  });

  test('STORE_STATE in a StartingConditional with globals saves only the globals below BP', () => {
    expectMatch(
      'store_state_sc_globals',
      'int g = 1;\nvector v;\nvoid W() {\n}\nint Sub(int a) {\n  object o = OBJECT_SELF;\n  if (a) {\n    AssignCommand(o, W());\n  }\n  return a;\n}\nint StartingConditional() {\n  int x = Sub(2);\n  DelayCommand(1.0, W());\n  return x;\n}\n',
    );
  });

  test('a comment may sit between a function signature and its body', () => {
    expectMatch(
      'signature_comment',
      'int F()\n// explains F\n{\n  return 2;\n}\nvoid main()\n/* entry */\n{\n  int n = F();\n}\n',
    );
  });

  test('empty statements compile to nothing', () => {
    expectMatch(
      'empty_statements',
      'void main() {\n  int n = 1;;\n  ;\n  if (n) ;\n  n = 2;\n}\n',
    );
  });

  test('a declaration in an inner block shadows the outer one', () => {
    expectMatch(
      'shadowed_local',
      'void main() {\n  int n = 1;\n  object o = OBJECT_SELF;\n  if (n) {\n    object o = GetFirstPC();\n    int n = 5;\n    PrintInteger(n);\n  }\n  PrintInteger(n);\n}\n',
    );
  });

  test('a local may shadow a global', () => {
    expectMatch(
      'shadowed_global',
      'int g = 3;\nvoid main() {\n  int g = 4;\n  PrintInteger(g);\n}\n',
    );
  });

  test('vector components read and write', () => {
    expectMatch(
      'vector_components',
      'vector g;\nvoid F(vector a) {\n  PrintFloat(a.y);\n}\nvoid main() {\n  vector v = Vector(1.0, 2.0, 3.0);\n  v.z = v.x + 2.0;\n  g.y = v.z;\n  F(v);\n}\n',
    );
  });

  test('vectors scaled by floats', () => {
    expectMatch(
      'vector_scale',
      'void main() {\n  vector v = Vector(1.0, 2.0, 3.0);\n  vector a = v * 2.0;\n  vector b = 0.5 * v;\n  vector c = v / 4.0;\n}\n',
    );
  });

  test('a vector literal passed to a function', () => {
    expectMatch(
      'vector_literal_argument',
      'void main() {\n  PrintVector([1.0, 2.0, 3.0], FALSE);\n}\n',
    );
  });

  test('a constant defined as another constant', () => {
    expectMatch(
      'constant_alias',
      'void main() {\n  int n = PLAYER_CHAR_NOT_PC;\n  int m = PLAYER_CHAR_IS_PC;\n}\n',
    );
  });

  test('named constants as case labels', () => {
    expectMatch(
      'case_constant_labels',
      'void main() {\n  int n = 1;\n  switch (n) {\n    case TRUE: n = 5; break;\n    case FALSE: n = 6; break;\n  }\n}\n',
    );
  });

  test('an assignment used as an operand keeps its value', () => {
    expectMatch(
      'assign_as_operand',
      'void main() {\n  int j;\n  if ((j = Random(5)) >= 0) {\n    PrintInteger(j);\n  }\n  int a;\n  int b = a = 7;\n  int i = 1;\n  int k = i++;\n}\n',
    );
  });

  test('negative literals inside delayed commands', () => {
    expectMatch(
      'negative_in_delayed_command',
      'void main() {\n  int n = Random(2);\n  if (n) {\n    DelayCommand(1.0, PrintFloat(-1.0));\n    AssignCommand(OBJECT_SELF, PrintFloat(-2.0));\n  }\n  PrintInteger(n);\n}\n',
    );
  });

  test('a function called in an argument is laid out before its caller', () => {
    expectMatch(
      'call_in_argument_layout',
      'int A() {\n  return 1;\n}\nvoid B(int x) {\n  PrintInteger(x);\n}\nvoid main() {\n  B(A());\n}\n',
    );
  });
});

/**
 * smell-test notes (living list — prefer annotations over separate md):
 *
 * B1 — NWN EE uses CScriptCompiler, not CNscCodeGenerator symbols. Same NCS
 * conventions; EE may fix legacy BioWare bugs — do not blindly match EE when
 * KotOR shipped NCS / Torlack nwnnsscomp disagree and EE looks like a fix.
 *
 * B2 — nwnnsscomp.exe in exports/ is a community toolchain, not proprietary.
 * Prefer CScriptCompiler semantics when nwnnsscomp and KotOR.js disagree.
 *
 * B3 — PreVisitGenerateCode labels globals via a "#globals" string; some toolchains
 * mis-report that write. Smell-test: ignore the quirk; label name remains "#globals".
 *
 * B4 — nwnnsscomp -g 1 rejects `const` keyword; KotOR.js supports const scalar folding.
 * K1 nwscript.nss never uses `const`. Keep KotOR const support.
 *
 * A1 — Lexer must not case-fold identifiers into keywords (Vector ≠ vector). Exact
 * KEYWORDS match; INT/OBJECT_ID accepted as types via case-insensitive tryParseDataType
 * (K1 nwscript.nss uses those spellings; nwnnsscomp accepts INT).
 *
 * A2 — Struct locals with vector fields must RSADD three floats (12 bytes), not one.
 */
describe('engine smell-test annotations', () => {
  test('documents EE CScriptCompiler vs CNsc naming', () => {
    expect(true).toBe(true);
  });
});
