/**
 * Scripts the compiler's retail target must compile to the same bytes as a known good compiler
 * (nwnnsscomp, -c -g 1, against K1's nwscript.nss). Their expected bytes are frozen in
 * oracle-k1.json; refresh them with `npm run nwscript:refresh-oracle`.
 */
export interface NWScriptOracleFixture {
  /** File-safe id, the key of the frozen bytes. */
  name: string;
  /** What the script checks. */
  title: string;
  source: string;
}

export const NWSCRIPT_ORACLE_FIXTURES: readonly NWScriptOracleFixture[] = [
  {
    name: 'empty_main',
    title: 'empty main',
    source: 'void main() {\n}\n',
  },
  {
    name: 'starting_conditional',
    title: 'StartingConditional returns 1',
    source: 'int StartingConditional() {\n  return 1;\n}\n',
  },
  {
    name: 'global_int',
    title: 'global int + main read',
    source: 'int g_n = 7;\nvoid main() {\n  g_n = g_n + 1;\n}\n',
  },
  {
    name: 'local_assign',
    title: 'local assign and return via StartingConditional',
    source: 'int StartingConditional() {\n  int n = 3;\n  n = n + 2;\n  return n;\n}\n',
  },
  {
    name: 'if_else',
    title: 'if / else',
    source: 'void main() {\n  int n = 1;\n  if (n) {\n    n = 2;\n  } else {\n    n = 3;\n  }\n}\n',
  },
  {
    name: 'while_loop',
    title: 'while loop',
    source: 'void main() {\n  int n = 0;\n  while (n < 3) {\n    n = n + 1;\n  }\n}\n',
  },
  {
    name: 'for_loop',
    title: 'for loop',
    source: 'void main() {\n  int i;\n  for (i = 0; i < 3; i++) {\n  }\n}\n',
  },
  {
    name: 'do_while',
    title: 'do while',
    source: 'void main() {\n  int n = 0;\n  do {\n    n = n + 1;\n  } while (n < 2);\n}\n',
  },
  {
    name: 'switch_default',
    title: 'switch with default',
    source: 'void main() {\n  int n = 1;\n  switch (n) {\n    case 0: n = 10; break;\n    case 1: n = 20; break;\n    default: n = 30; break;\n  }\n}\n',
  },
  {
    name: 'sub_call',
    title: 'subroutine call order',
    source: 'void helper() {\n}\nvoid main() {\n  helper();\n}\n',
  },
  {
    name: 'vector_assign',
    title: 'vector local assign',
    source: 'void main() {\n  vector v = Vector(1.0, 2.0, 3.0);\n  v = Vector(4.0, 5.0, 6.0);\n}\n',
  },
  {
    name: 'struct_field',
    title: 'struct field assign (single slot)',
    source: 'struct S { int a; };\nvoid main() {\n  struct S s;\n  s.a = 9;\n}\n',
  },
  /** Class A target: multi-slot struct field store (vector = 12 bytes). */
  {
    name: 'struct_vector_field',
    title: 'struct vector field assign',
    source: 'struct S { vector v; };\nvoid main() {\n  struct S s;\n  s.v = Vector(1.0, 2.0, 3.0);\n}\n',
  },
  {
    name: 'action_print',
    title: 'engine action PrintString',
    source: 'void main() {\n  PrintString("hi");\n}\n',
  },
  /** Exercises STORE_STATE (0x2C/0x10), the JMP past the deferred code, and the deferred action itself. */
  {
    name: 'store_state_delay',
    title: 'DelayCommand action callback (STORE_STATE)',
    source: 'void main() {\n  DelayCommand(1.0, PrintString("x"));\n}\n',
  },
  /**
   * Retail quirk (kept on the retail target): `||` emits `CPTOPSP; JZ rhs; CPTOPSP; JZ join`.
   * The second JZ tests a copy of a true value, so it is dead and rhs always runs.
   */
  {
    name: 'logical_or',
    title: 'logical || keeps the retail dead JZ',
    source: 'void main() {\n  int a = 1;\n  int b = 0;\n  int c = a || b;\n}\n',
  },
  {
    name: 'logical_or_if',
    title: 'logical || as an if condition',
    source: 'void main() {\n  int a = 1;\n  int b = 0;\n  if (a || b) {\n    a = 2;\n  }\n}\n',
  },
  {
    name: 'logical_and',
    title: 'logical && short-circuit',
    source: 'void main() {\n  int a = 1;\n  int b = 0;\n  int c = a && b;\n}\n',
  },
  /** Retail quirk (kept on the retail target): the initializer's `n` is the new local, not the parameter. */
  {
    name: 'shadowed_initializer',
    title: 'initializer that shadows a parameter reads the new local',
    source: 'int Sub(int n) {\n  int n = n + 1;\n  return n;\n}\nvoid main() {\n  int r = Sub(3);\n}\n',
  },
  {
    name: 'vector_equality',
    title: 'vector == and != use EQUALTT/NEQUALTT size 12',
    source: 'void main() {\n  vector a = Vector(1.0, 2.0, 3.0);\n  vector b = Vector(1.0, 2.0, 3.0);\n  int c = a == b;\n  int d = a != b;\n}\n',
  },
  {
    name: 'struct_equality',
    title: 'struct == and != copy the whole struct and use EQUALTT/NEQUALTT',
    source: 'struct S { int x; float y; };\nvoid main() {\n  struct S a;\n  struct S b;\n  int c = a == b;\n  int d = a != b;\n}\n',
  },
  {
    name: 'location_equality',
    title: 'engine type == stays a typed compare',
    source: 'void main() {\n  location a = GetStartingLocation();\n  location b = GetStartingLocation();\n  int c = a == b;\n}\n',
  },
  {
    name: 'starting_conditional_global',
    title: 'StartingConditional with a global copies its result out of the globals frame',
    source: 'int g = 0;\nint StartingConditional() {\n  return 1;\n}\n',
  },
  {
    name: 'starting_conditional_globals_read',
    title: 'StartingConditional reading globals of mixed size',
    source: 'int g = 0;\nint h = 2;\nvector v;\nint StartingConditional() {\n  return g + h;\n}\n',
  },
  {
    name: 'parameter_assign',
    title: 'assignment to a parameter from inside a nested block',
    source: 'void Sub(int nNumber) {\n  object o = OBJECT_SELF;\n  if (nNumber > 0) {\n    int s = 7;\n    nNumber = s - nNumber;\n    PrintInteger(nNumber);\n  }\n}\nvoid main() {\n  Sub(3);\n}\n',
  },
  {
    name: 'parameter_compound',
    title: 'compound assignment, ++ and -- on parameters',
    source: 'void Sub(int n, float f) {\n  int a = 1;\n  n += a;\n  f *= 2.0;\n  n++;\n  --n;\n  PrintInteger(n);\n}\nvoid main() {\n  Sub(3, 1.0);\n}\n',
  },
  {
    name: 'switch_last_break',
    title: 'every break emits its JMP, including the last one in the switch',
    source: 'void main() {\n  int n = 1;\n  int k = 0;\n  switch (n) {\n    case 0: k = 1; break;\n    case 1: { k = 2; } break;\n  }\n}\n',
  },
  {
    name: 'switch_case_local',
    title: 'a local declared in a case is popped once, after the last case, and breaks jump past it',
    source: 'void main() {\n  int n = 1;\n  int k = 0;\n  switch (n) {\n    case 0: k = 1; break;\n    case 1:\n      int t = 5;\n      k = t;\n    break;\n  }\n}\n',
  },
  {
    name: 'switch_break_in_block',
    title: 'break out of blocks with locals is a bare JMP',
    source: 'void main() {\n  int n = 1;\n  int k = 0;\n  switch (n) {\n    case 0: if (k == 0) { break; } k = 1; break;\n    case 1: if (k == 0) { int z = 1; break; } k = 2; break;\n  }\n}\n',
  },
  {
    name: 'switch_default_middle',
    title: 'a default written between cases is laid out in source order',
    source: 'void main() {\n  int n = 1;\n  int k = 0;\n  switch (n) {\n    case 0: k = 1; break;\n    default: k = 9; break;\n    case 1: k = 2; break;\n  }\n}\n',
  },
  {
    name: 'loop_break_continue_locals',
    title: 'loop break and continue leave block locals on the stack',
    source: 'void main() {\n  int k = 0;\n  while (k < 3) {\n    int t = 1;\n    k = k + t;\n    if (k == 1) { int z = 2; continue; }\n    if (k == 2) { int y = 3; break; }\n  }\n}\n',
  },
  {
    name: 'discard_in_if',
    title: 'an unused action result is popped straight away inside if and else bodies',
    source: 'void main() {\n  int a = 1;\n  if (a || a) {\n    CreateItemOnObject("x", GetFirstPC());\n    AwardStealthXP(GetFirstPC());\n  } else {\n    SetPartyLeader(-1);\n    SetPartyLeader(-1);\n  }\n}\n',
  },
  {
    name: 'discard_in_switch',
    title: 'an unused action result is popped straight away inside case and default bodies',
    source: 'void main() {\n  int n = 1;\n  switch (n) {\n    case 1:\n      SetPartyLeader(-1);\n      SetPartyLeader(-1);\n    break;\n    default:\n      SetPartyLeader(-1);\n      SetPartyLeader(-1);\n    break;\n  }\n}\n',
  },
  {
    name: 'store_state_frame',
    title: 'STORE_STATE counts the return slot, arguments and locals of the current function',
    source: 'void W() {\n}\nint F(int a) {\n  int c = 2;\n  DelayCommand(1.0, W());\n  return c;\n}\nvoid main() {\n  int r = F(1);\n}\n',
  },
  {
    name: 'store_state_sc_globals',
    title: 'STORE_STATE in a StartingConditional with globals saves only the globals below BP',
    source: 'int g = 1;\nvector v;\nvoid W() {\n}\nint Sub(int a) {\n  object o = OBJECT_SELF;\n  if (a) {\n    AssignCommand(o, W());\n  }\n  return a;\n}\nint StartingConditional() {\n  int x = Sub(2);\n  DelayCommand(1.0, W());\n  return x;\n}\n',
  },
  {
    name: 'signature_comment',
    title: 'a comment may sit between a function signature and its body',
    source: 'int F()\n// explains F\n{\n  return 2;\n}\nvoid main()\n/* entry */\n{\n  int n = F();\n}\n',
  },
  {
    name: 'empty_statements',
    title: 'empty statements compile to nothing',
    source: 'void main() {\n  int n = 1;;\n  ;\n  if (n) ;\n  n = 2;\n}\n',
  },
  {
    name: 'shadowed_local',
    title: 'a declaration in an inner block shadows the outer one',
    source: 'void main() {\n  int n = 1;\n  object o = OBJECT_SELF;\n  if (n) {\n    object o = GetFirstPC();\n    int n = 5;\n    PrintInteger(n);\n  }\n  PrintInteger(n);\n}\n',
  },
  {
    name: 'shadowed_global',
    title: 'a local may shadow a global',
    source: 'int g = 3;\nvoid main() {\n  int g = 4;\n  PrintInteger(g);\n}\n',
  },
  {
    name: 'vector_components',
    title: 'vector components read and write',
    source: 'vector g;\nvoid F(vector a) {\n  PrintFloat(a.y);\n}\nvoid main() {\n  vector v = Vector(1.0, 2.0, 3.0);\n  v.z = v.x + 2.0;\n  g.y = v.z;\n  F(v);\n}\n',
  },
  {
    name: 'vector_scale',
    title: 'vectors scaled by floats',
    source: 'void main() {\n  vector v = Vector(1.0, 2.0, 3.0);\n  vector a = v * 2.0;\n  vector b = 0.5 * v;\n  vector c = v / 4.0;\n}\n',
  },
  {
    name: 'vector_literal_argument',
    title: 'a vector literal passed to a function',
    source: 'void main() {\n  PrintVector([1.0, 2.0, 3.0], FALSE);\n}\n',
  },
  {
    name: 'constant_alias',
    title: 'a constant defined as another constant',
    source: 'void main() {\n  int n = PLAYER_CHAR_NOT_PC;\n  int m = PLAYER_CHAR_IS_PC;\n}\n',
  },
  {
    name: 'case_constant_labels',
    title: 'named constants as case labels',
    source: 'void main() {\n  int n = 1;\n  switch (n) {\n    case TRUE: n = 5; break;\n    case FALSE: n = 6; break;\n  }\n}\n',
  },
  {
    name: 'assign_as_operand',
    title: 'an assignment used as an operand keeps its value',
    source: 'void main() {\n  int j;\n  if ((j = Random(5)) >= 0) {\n    PrintInteger(j);\n  }\n  int a;\n  int b = a = 7;\n  int i = 1;\n  int k = i++;\n}\n',
  },
  {
    name: 'negative_in_delayed_command',
    title: 'negative literals inside delayed commands',
    source: 'void main() {\n  int n = Random(2);\n  if (n) {\n    DelayCommand(1.0, PrintFloat(-1.0));\n    AssignCommand(OBJECT_SELF, PrintFloat(-2.0));\n  }\n  PrintInteger(n);\n}\n',
  },
  {
    name: 'call_in_argument_layout',
    title: 'a function called in an argument is laid out before its caller',
    source: 'int A() {\n  return 1;\n}\nvoid B(int x) {\n  PrintInteger(x);\n}\nvoid main() {\n  B(A());\n}\n',
  },
];
