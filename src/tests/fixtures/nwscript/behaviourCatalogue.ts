/**
 * Scripts and what they must do when run. Expected values are worked out by hand from the language
 * and the retail VM's rules (see miniNcsVm), never copied from a run.
 *
 * Output lines are what each Print* call printed: `i:` PrintInteger, `f:` PrintFloat (a 32-bit
 * float), `s:` PrintString, `v:` PrintVector, `o:` PrintObject. Deferred commands (DelayCommand,
 * AssignCommand) run after main, in the order they were queued, and their output follows main's.
 * OBJECT_SELF is object 0x1000.
 */
import type { NWScriptCompilerQuirks } from '@core/nwscript/compiler/NWScriptCompileTarget';
import type { MiniVmErrorCode } from '@/tests/helpers/miniNcsVm';

export interface BehaviourOutcome {
  output?: string[];
  /** Cells left after main returns: nothing for `void main`, the result for StartingConditional. */
  stack?: unknown[];
  /** The retail VM stops the script with this error; output up to that point still counts, and the
   * stack is not checked. */
  error?: MiniVmErrorCode;
}

export interface Behaviour extends BehaviourOutcome {
  name: string;
  source: string;
  /** The compiler quirk that makes the targets behave differently, with each target's outcome. */
  quirk?: keyof NWScriptCompilerQuirks;
  targets?: Partial<Record<'retail' | 'enhanced', BehaviourOutcome>>;
}

const i = (n: number) => `i:${n}`;
const f = (x: number) => `f:${Math.fround(x)}`;
const s = (text: string) => `s:${text}`;
const v = (x: number, y: number, z: number) => `v:${[x, y, z].map((c) => Math.fround(c)).join(',')}`;
const o = (id: number) => `o:${id}`;

const SELF = 0x1000;
const INVALID = 0x7f000000;
const fromBits = (bits: number) => new Float32Array(new Int32Array([bits]).buffer)[0];
const main = (body: string) => `void main() {\n${body}\n}\n`;

export const BEHAVIOUR_CATALOGUE: Behaviour[] = [
  // ---- int ----
  {
    name: 'int + - *',
    source: main('int a = 7;\nint b = 3;\nPrintInteger(a + b);\nPrintInteger(a - b);\nPrintInteger(a * b);\nPrintInteger(b - a);'),
    output: [i(10), i(4), i(21), i(-4)],
  },
  {
    name: 'int / truncates toward zero',
    source: main('int a = 7;\nint b = 2;\nint n = -7;\nPrintInteger(a / b);\nPrintInteger(n / b);\nPrintInteger(a / n);'),
    output: [i(3), i(-3), i(-1)],
  },
  {
    name: 'int % takes the sign of the left side',
    source: main('int a = 7;\nint m = -7;\nint t = 3;\nint u = -3;\nPrintInteger(a % t);\nPrintInteger(m % t);\nPrintInteger(a % u);\nPrintInteger(m % u);'),
    output: [i(1), i(-1), i(1), i(-1)],
  },
  {
    name: 'int arithmetic wraps at 32 bits',
    source: main('int big = 2147483647;\nint one = 1;\nint min = big + one;\nPrintInteger(min);\nPrintInteger(big * 2);\nPrintInteger(0 - big - 2);\nPrintInteger(-min);'),
    output: [i(-2147483648), i(-2), i(2147483647), i(-2147483648)],
  },
  {
    name: 'bitwise & | ^ ~',
    source: main('int x = 12;\nint y = 10;\nPrintInteger(x & y);\nPrintInteger(x | y);\nPrintInteger(x ^ y);\nPrintInteger(~x);'),
    output: [i(8), i(14), i(6), i(-13)],
  },
  {
    name: '<< uses the low five bits of the count',
    source: main('int one = 1;\nPrintInteger(one << 4);\nPrintInteger(one << 33);\nPrintInteger(one << 31);'),
    output: [i(16), i(2), i(-2147483648)],
  },
  {
    name: '>> rounds negative numbers toward zero',
    source: main('int p = 5;\nint m5 = -5;\nint m1 = -1;\nint m7 = -7;\nint m8 = -8;\nPrintInteger(p >> 1);\nPrintInteger(m5 >> 1);\nPrintInteger(m1 >> 1);\nPrintInteger(m7 >> 1);\nPrintInteger(m8 >> 2);'),
    output: [i(2), i(-2), i(0), i(-3), i(-2)],
  },
  {
    name: '>>> is a signed shift',
    source: main('int p = 8;\nint m8 = -8;\nint m1 = -1;\nint m7 = -7;\nPrintInteger(p >>> 1);\nPrintInteger(m8 >>> 1);\nPrintInteger(m1 >>> 31);\nPrintInteger(m7 >>> 1);'),
    output: [i(4), i(-4), i(-1), i(-4)],
  },
  {
    name: '&& || ! give 0 or 1',
    source: main('int a = 2;\nint b = 3;\nint z = 0;\nPrintInteger(a && b);\nPrintInteger(a && z);\nPrintInteger(z || b);\nPrintInteger(z || z);\nPrintInteger(!z);\nPrintInteger(!a);'),
    output: [i(1), i(0), i(1), i(0), i(1), i(0)],
  },
  {
    name: 'int comparisons',
    source: main('int a = 3;\nint b = 5;\nPrintInteger(a < b);\nPrintInteger(b < a);\nPrintInteger(a <= a);\nPrintInteger(a >= b);\nPrintInteger(b > a);\nPrintInteger(a == a);\nPrintInteger(a != a);'),
    output: [i(1), i(0), i(1), i(0), i(1), i(1), i(0)],
  },
  {
    name: '++ and -- before and after',
    source: main('int n = 5;\nPrintInteger(n++);\nPrintInteger(n);\nPrintInteger(++n);\nPrintInteger(n--);\nPrintInteger(--n);'),
    output: [i(5), i(6), i(7), i(7), i(5)],
  },
  {
    name: 'int compound assignment',
    source: main('int n = 10;\nn += 5;\nPrintInteger(n);\nn -= 3;\nPrintInteger(n);\nn *= 2;\nPrintInteger(n);\nn /= 5;\nPrintInteger(n);\nn %= 3;\nPrintInteger(n);'),
    output: [i(15), i(12), i(24), i(4), i(1)],
  },
  {
    name: 'int unary minus',
    source: main('int x = 5;\nPrintInteger(-x);\nPrintInteger(-(-x));'),
    output: [i(-5), i(5)],
  },
  {
    name: 'int / by zero stops the script',
    source: main('PrintInteger(1);\nint z = 0;\nint q = 5 / z;\nPrintInteger(2);'),
    output: [i(1)],
    error: 'ZERO_DIVISION_ERROR',
  },
  {
    name: 'int % by zero stops the script',
    source: main('PrintInteger(1);\nint z = 0;\nint q = 5 % z;\nPrintInteger(2);'),
    output: [i(1)],
    error: 'ZERO_DIVISION_ERROR',
  },

  // ---- float ----
  {
    name: 'float + - * /',
    source: main('float a = 1.5;\nfloat b = 0.25;\nPrintFloat(a + b);\nPrintFloat(a - b);\nPrintFloat(a * b);\nPrintFloat(a / b);'),
    output: [f(1.75), f(1.25), f(0.375), f(6)],
  },
  {
    name: 'float results are 32-bit',
    source: main('float one = 1.0;\nfloat three = 3.0;\nfloat third = one / three;\nPrintFloat(third);\nPrintFloat(third * three);'),
    output: [f(1 / 3), f(Math.fround(1 / 3) * 3)],
  },
  {
    name: 'int and float mixed either way give a float',
    source: main('int n = 3;\nfloat x = 0.5;\nPrintFloat(n + x);\nPrintFloat(x + n);\nPrintFloat(n - x);\nPrintFloat(x - n);\nPrintFloat(n * x);\nPrintFloat(x * n);\nPrintFloat(n / x);\nPrintFloat(x / n);'),
    output: [f(3.5), f(3.5), f(2.5), f(-2.5), f(1.5), f(1.5), f(6), f(0.5 / 3)],
  },
  {
    name: 'float comparisons',
    source: main('float a = 1.5;\nfloat b = 2.0;\nPrintInteger(a < b);\nPrintInteger(b <= b);\nPrintInteger(a > b);\nPrintInteger(b >= b);\nPrintInteger(a == a);\nPrintInteger(a != b);'),
    output: [i(1), i(1), i(0), i(1), i(1), i(1)],
  },
  {
    name: 'float == compares bit patterns, so 0.0 and -0.0 differ',
    source: main('float z = 0.0;\nfloat nz = -z;\nPrintInteger(z == nz);\nPrintInteger(z != nz);\nPrintInteger(nz < z);\nPrintInteger(nz <= z);'),
    output: [i(0), i(1), i(0), i(1)],
  },
  {
    name: 'float compound assignment and unary minus',
    source: main('float x = 1.0;\nx += 0.5;\nPrintFloat(x);\nx *= 4.0;\nPrintFloat(x);\nx -= 1.0;\nPrintFloat(x);\nx /= 2.0;\nPrintFloat(x);\nPrintFloat(-x);'),
    output: [f(1.5), f(6), f(5), f(2.5), f(-2.5)],
  },
  {
    name: 'float / by zero stops the script',
    source: main('PrintFloat(1.0);\nfloat z = 0.0;\nfloat q = 1.0 / z;\nPrintFloat(2.0);'),
    output: [f(1)],
    error: 'ZERO_DIVISION_ERROR',
  },
  {
    name: 'float / by -0.0 stops the script too',
    source: main('float z = 0.0;\nfloat nz = -z;\nfloat q = 1.0 / nz;\nPrintFloat(2.0);'),
    output: [],
    error: 'ZERO_DIVISION_ERROR',
  },
  {
    name: 'float literals: retail builds them digit by digit',
    source: main('PrintFloat(3.67);\nPrintFloat(0.5);'),
    quirk: 'digitByDigitFloats',
    targets: {
      retail: { output: [f(fromBits(0x406ae147)), f(0.5)] },
      enhanced: { output: [f(fromBits(0x406ae148)), f(0.5)] },
    },
  },

  // ---- string ----
  {
    name: 'string + joins',
    source: main('string a = "ab";\nstring b = "cd";\nPrintString(a + b);\nPrintString(a + "");\nPrintString("" + "");'),
    output: [s('abcd'), s('ab'), s('')],
  },
  {
    name: 'string == ignores case',
    source: main('string a = "ABC";\nstring b = "abc";\nPrintInteger(a == b);\nPrintInteger(a != b);\nPrintInteger(a == "abd");'),
    output: [i(1), i(0), i(0)],
  },
  {
    name: 'an unset string is empty',
    source: main('string t;\nPrintString(t);\nPrintInteger(GetStringLength(t));'),
    output: [s(''), i(0)],
  },
  {
    name: 'string escapes: retail only knows \\n',
    source: main('PrintString("a\\tb");\nPrintString("a\\nb");'),
    quirk: 'onlyNewlineEscape',
    targets: {
      retail: { output: [s('atb'), s('a\nb')] },
      enhanced: { output: [s('a\tb'), s('a\nb')] },
    },
  },

  // ---- vector ----
  {
    name: 'vector + and -',
    source: main('vector a = Vector(1.0, 2.0, 3.0);\nvector b = Vector(0.5, 0.5, 0.5);\nPrintVector(a + b, FALSE);\nPrintVector(a - b, FALSE);'),
    output: [v(1.5, 2.5, 3.5), v(0.5, 1.5, 2.5)],
  },
  {
    name: 'vector * and / by a float scale the vector',
    source: main('vector a = Vector(1.0, 2.0, 3.0);\nPrintVector(a * 2.0, FALSE);\nPrintVector(2.0 * a, FALSE);\nPrintVector(a / 2.0, FALSE);'),
    output: [v(2, 4, 6), v(2, 4, 6), v(0.5, 1, 1.5)],
  },
  {
    name: 'vector == compares all three components',
    source: main('vector a = Vector(1.0, 2.0, 3.0);\nvector b = Vector(1.0, 2.0, 4.0);\nPrintInteger(a == a);\nPrintInteger(a == b);\nPrintInteger(a != b);'),
    output: [i(1), i(0), i(1)],
  },
  {
    name: 'vector components read and write',
    source: main('vector a = Vector(1.0, 2.0, 3.0);\nPrintFloat(a.x);\na.y = 9.0;\nPrintVector(a, FALSE);\nPrintFloat(a.z + a.y);'),
    output: [f(1), v(1, 9, 3), f(12)],
  },
  {
    name: 'vector / by zero stops the script',
    source: main('vector a = Vector(1.0, 2.0, 3.0);\nfloat z = 0.0;\nvector q = a / z;\nPrintInteger(1);'),
    output: [],
    error: 'ZERO_DIVISION_ERROR',
  },

  // ---- object ----
  {
    name: 'OBJECT_SELF, OBJECT_INVALID and an unset object',
    source: main('object unset;\nPrintObject(OBJECT_SELF);\nPrintObject(OBJECT_INVALID);\nPrintObject(unset);\nPrintInteger(OBJECT_SELF == OBJECT_SELF);\nPrintInteger(unset == OBJECT_INVALID);\nPrintInteger(unset != OBJECT_SELF);\nPrintInteger(GetIsObjectValid(unset));\nPrintInteger(GetIsObjectValid(OBJECT_SELF));'),
    output: [o(SELF), o(INVALID), o(INVALID), i(1), i(1), i(1), i(0), i(1)],
  },

  // ---- engine structures ----
  {
    name: 'effect == and !=',
    source: main('effect unset;\neffect a = EffectHeal(5);\neffect b = EffectHeal(5);\neffect c = EffectHeal(6);\nPrintInteger(a == b);\nPrintInteger(a == c);\nPrintInteger(a != c);'),
    output: [i(1), i(0), i(1)],
  },
  {
    name: 'event == and !=',
    source: main('event unset;\nevent a = EventUserDefined(1);\nevent b = EventUserDefined(2);\nPrintInteger(a == a);\nPrintInteger(a != b);'),
    output: [i(1), i(1)],
  },
  {
    name: 'location == and !=',
    source: main('location unset;\nlocation a = Location(Vector(1.0, 2.0, 3.0), 90.0);\nlocation b = Location(Vector(1.0, 2.0, 3.0), 90.0);\nlocation c = Location(Vector(1.0, 2.0, 3.0), 0.0);\nPrintInteger(a == b);\nPrintInteger(a != c);'),
    output: [i(1), i(1)],
  },
  {
    name: 'talent == and !=',
    source: main('talent unset;\ntalent a = TalentFeat(1);\ntalent b = TalentFeat(2);\nPrintInteger(a == a);\nPrintInteger(a == b);\nPrintInteger(a != b);'),
    output: [i(1), i(0), i(1)],
  },

  // ---- control flow ----
  {
    name: 'if / else if / else',
    source: 'void Sign(int n) {\n  if (n < 0) PrintString("neg");\n  else if (n == 0) PrintString("zero");\n  else PrintString("pos");\n}\n' +
      main('Sign(-4);\nSign(0);\nSign(9);'),
    output: [s('neg'), s('zero'), s('pos')],
  },
  {
    name: 'while',
    source: main('int n = 1;\nint sum = 0;\nwhile (n <= 10) {\n  sum += n;\n  n++;\n}\nPrintInteger(sum);'),
    output: [i(55)],
  },
  {
    name: 'do while runs its body at least once',
    source: main('int n = 10;\ndo {\n  PrintInteger(n);\n  n++;\n} while (n < 3);'),
    output: [i(10)],
  },
  {
    name: 'for with break and continue',
    source: main('int n;\nfor (n = 0; n < 10; n++) {\n  if (n == 2) continue;\n  if (n == 5) break;\n  PrintInteger(n);\n}\nPrintInteger(n);'),
    output: [i(0), i(1), i(3), i(4), i(5)],
  },
  {
    name: 'nested loops',
    source: main('int a;\nint b;\nfor (a = 0; a < 3; a++) {\n  for (b = 0; b < 2; b++) {\n    PrintInteger(a * 10 + b);\n  }\n}'),
    output: [i(0), i(1), i(10), i(11), i(20), i(21)],
  },
  {
    name: 'switch: matching case, fall-through, default',
    source: 'void Pick(int n) {\n  switch (n) {\n    case 1: PrintInteger(1);\n    case 2: PrintInteger(2); break;\n    case 3: PrintInteger(3); break;\n    default: PrintInteger(99);\n  }\n}\n' +
      main('Pick(1);\nPick(2);\nPick(3);\nPick(7);'),
    output: [i(1), i(2), i(2), i(3), i(99)],
  },
  {
    name: 'switch: a default between cases falls through to the next case',
    source: 'void Pick(int n) {\n  switch (n) {\n    case 1: PrintInteger(1); break;\n    default: PrintInteger(0);\n    case 2: PrintInteger(2); break;\n  }\n}\n' +
      main('Pick(5);\nPick(2);\nPick(1);'),
    output: [i(0), i(2), i(2), i(1)],
  },
  {
    name: 'switch: no match and no default runs nothing',
    source: main('int n = 4;\nswitch (n) {\n  case 1: PrintInteger(1); break;\n  case 2: PrintInteger(2); break;\n}\nPrintInteger(0);'),
    output: [i(0)],
  },
  {
    name: 'switch: negative and named-constant labels',
    source: 'void Pick(int n) {\n  switch (n) {\n    case -1: PrintString("minus one"); break;\n    case TRUE: PrintString("true"); break;\n    case FALSE: PrintString("false"); break;\n  }\n}\n' +
      main('Pick(-1);\nPick(1);\nPick(0);'),
    output: [s('minus one'), s('true'), s('false')],
  },
  {
    name: '?: picks one side',
    source: main('int a = 3;\nint b = 8;\nPrintInteger(a > b ? a : b);\nPrintString(a < b ? "less" : "more");\nPrintInteger(a == 3 ? (b == 8 ? 1 : 2) : 3);'),
    output: [i(8), s('less'), i(1)],
  },
  {
    name: 'return from inside a loop',
    source: 'int FirstOver(int limit) {\n  int n;\n  for (n = 0; n < 100; n++) {\n    if (n * n > limit) return n;\n  }\n  return -1;\n}\n' +
      main('PrintInteger(FirstOver(50));\nPrintInteger(FirstOver(100000));'),
    output: [i(8), i(-1)],
  },
  {
    name: '|| evaluates its right side even when the left is true on retail',
    source: 'int Note(int n) {\n  PrintInteger(n);\n  return n;\n}\n' + main('int r = Note(1) || Note(2);\nPrintInteger(r);\nint q = Note(0) && Note(5);\nPrintInteger(q);'),
    quirk: 'logicalOrDeadJz',
    targets: {
      retail: { output: [i(1), i(2), i(1), i(0), i(0)] },
      enhanced: { output: [i(1), i(1), i(0), i(0)] },
    },
  },

  // ---- functions ----
  {
    name: 'a prototype allows a call before the definition',
    source: 'int Twice(int n);\n' + main('PrintInteger(Twice(21));') + 'int Twice(int n) {\n  return n * 2;\n}\n',
    output: [i(42)],
  },
  {
    name: 'recursion',
    source: 'int Factorial(int n) {\n  if (n <= 1) return 1;\n  return n * Factorial(n - 1);\n}\nint Fib(int n) {\n  if (n < 2) return n;\n  return Fib(n - 1) + Fib(n - 2);\n}\n' +
      main('PrintInteger(Factorial(10));\nPrintInteger(Fib(15));'),
    output: [i(3628800), i(610)],
  },
  {
    name: 'mutual recursion through prototypes',
    source: 'int IsEven(int n);\nint IsOdd(int n);\nint IsEven(int n) {\n  if (n == 0) return TRUE;\n  return IsOdd(n - 1);\n}\nint IsOdd(int n) {\n  if (n == 0) return FALSE;\n  return IsEven(n - 1);\n}\n' +
      main('PrintInteger(IsEven(7));\nPrintInteger(IsOdd(7));'),
    output: [i(0), i(1)],
  },
  {
    name: 'arguments are passed by value',
    source: 'void Bump(int n) {\n  n = n + 1;\n  PrintInteger(n);\n}\n' + main('int x = 5;\nBump(x);\nPrintInteger(x);'),
    output: [i(6), i(5)],
  },
  {
    name: 'functions return float, string, vector and object',
    source: 'float Half(float x) {\n  return x / 2.0;\n}\nstring Greet(string name) {\n  return "hi " + name;\n}\nvector Up(vector a) {\n  return a + Vector(0.0, 0.0, 1.0);\n}\nobject Me() {\n  return OBJECT_SELF;\n}\n' +
      main('PrintFloat(Half(5.0));\nPrintString(Greet("bob"));\nPrintVector(Up(Vector(1.0, 2.0, 3.0)), FALSE);\nPrintObject(Me());'),
    output: [f(2.5), s('hi bob'), v(1, 2, 4), o(SELF)],
  },
  {
    name: 'default argument values',
    source: 'int Add(int a, int b = 10) {\n  return a + b;\n}\n' + main('PrintInteger(Add(1));\nPrintInteger(Add(1, 2));'),
    output: [i(11), i(3)],
  },
  {
    name: 'arguments of every type arrive in order',
    source: 'void Show(int n, float x, string t, vector a, object who) {\n  PrintInteger(n);\n  PrintFloat(x);\n  PrintString(t);\n  PrintVector(a, FALSE);\n  PrintObject(who);\n}\n' +
      main('Show(4, 2.5, "t", Vector(7.0, 8.0, 9.0), OBJECT_SELF);'),
    output: [i(4), f(2.5), s('t'), v(7, 8, 9), o(SELF)],
  },

  // ---- structs ----
  {
    name: 'struct fields, copies and ==',
    source: 'struct Pair {\n  int a;\n  string b;\n};\n' +
      main('struct Pair p;\np.a = 3;\np.b = "x";\nstruct Pair q = p;\nq.a = 4;\nPrintInteger(p.a);\nPrintInteger(q.a);\nPrintString(q.b);\nPrintInteger(p == q);\nq.a = 3;\nq.b = "X";\nPrintInteger(p == q);\nPrintInteger(p != q);'),
    output: [i(3), i(4), s('x'), i(0), i(1), i(0)],
  },
  {
    name: 'structs as arguments and return values',
    source: 'struct Pair {\n  int a;\n  float b;\n};\nstruct Pair Make(int a, float b) {\n  struct Pair p;\n  p.a = a;\n  p.b = b;\n  return p;\n}\nfloat Total(struct Pair p) {\n  return p.a + p.b;\n}\n' +
      main('struct Pair p = Make(2, 0.5);\nPrintInteger(p.a);\nPrintFloat(Total(p));'),
    output: [i(2), f(2.5)],
  },

  // ---- globals ----
  {
    name: 'globals are set before main and shared with functions',
    source: 'int g = 5;\nvoid Up() {\n  g++;\n}\nvoid Down() {\n  g--;\n}\n' + main('Up();\nUp();\nDown();\nPrintInteger(g);\ng += 10;\nPrintInteger(g);'),
    output: [i(6), i(16)],
  },
  {
    name: 'a StartingConditional returns its result, with globals',
    source: 'int g = 2;\nint StartingConditional() {\n  PrintInteger(g);\n  return g * 3;\n}\n',
    output: [i(2)],
    stack: [6],
  },
  {
    name: 'a StartingConditional returns its result, without globals',
    source: 'int StartingConditional() {\n  return 1;\n}\n',
    stack: [1],
  },

  // ---- deferred commands ----
  {
    name: 'DelayCommand runs later with the values it captured',
    source: main('int x = 1;\nDelayCommand(1.0, PrintInteger(x));\nx = 2;\nPrintInteger(x);'),
    output: [i(2), i(1)],
  },
  {
    name: 'AssignCommand runs its action later',
    source: main('AssignCommand(OBJECT_SELF, PrintString("later"));\nPrintString("now");'),
    output: [s('now'), s('later')],
  },
  {
    name: 'a delayed function call keeps its arguments and the globals as they were',
    source: 'int g = 3;\nvoid Show(int n) {\n  PrintInteger(g + n);\n}\n' + main('DelayCommand(0.5, Show(4));\ng = 10;\nPrintInteger(g);'),
    output: [i(10), i(7)],
  },
  {
    name: 'a delayed command can queue another',
    source: 'void Later(int n) {\n  PrintInteger(n);\n  if (n < 3) DelayCommand(1.0, Later(n + 1));\n}\n' + main('DelayCommand(1.0, Later(1));'),
    output: [i(1), i(2), i(3)],
  },

  // ---- limits ----
  {
    name: 'a long loop finishes',
    source: main('int n;\nint sum = 0;\nfor (n = 0; n < 5000; n++) {\n  sum += 2;\n}\nPrintInteger(sum);'),
    output: [i(10000)],
  },
  {
    name: 'a script stops after 131071 instructions',
    source: main('PrintInteger(1);\nwhile (TRUE) {\n}'),
    output: [i(1)],
    error: 'TOO_MANY_INSTRUCTIONS',
  },
];
