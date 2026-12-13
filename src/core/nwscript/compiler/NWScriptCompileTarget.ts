/**
 * NWScript compile targets.
 *
 * - `retail`: byte-for-byte parity with BioWare's original compiler, including its bugs. Use it
 *   for oracle diffs and for recompiling shipped scripts without changing how they behave.
 * - `enhanced`: compiler-bug fixes. It only uses opcodes the retail VM already runs, so the
 *   output still works in the original games, but scripts can behave differently from their
 *   retail-compiled originals (that difference is the point of each fix).
 *
 * Every behaviour that differs between the targets is a named flag in
 * {@link NWScriptCompilerQuirks}. Never fix a retail quirk in place: add a flag, keep the retail
 * behaviour under `retail`, and put the fix under `enhanced`. Places where KotOR.js emits
 * different bytes from the retail compiler are plain bugs and are fixed for both targets.
 */
export type NWScriptCompileTarget = 'retail' | 'enhanced';

export const NWSCRIPT_COMPILE_TARGETS: readonly NWScriptCompileTarget[] = ['retail', 'enhanced'];

export const DEFAULT_NWSCRIPT_COMPILE_TARGET: NWScriptCompileTarget = 'retail';

export interface NWScriptCompilerQuirks {
  /**
   * `a || b` short-circuit. Retail emits `lhs; CPTOPSP -4; JZ rhs; CPTOPSP -4; JZ join; rhs;
   * LOGORII`. The second JZ tests a copy of a value already known to be true, so it is never
   * taken and `b` is always evaluated. When set, emit that dead JZ (retail). When clear, emit
   * `JMP join` in its place so `b` is skipped once `a` is true (same size, same layout).
   */
  logicalOrDeadJz: boolean;
  /**
   * `int x = f(x);`. Retail reserves the new local (RSADD) and brings its name into scope
   * before the initializer, so the `x` inside the initializer reads the new, uninitialised
   * local even when a parameter or outer variable has the same name. When clear, the
   * initializer is resolved before the new name exists, so `x` refers to the outer binding
   * (and is an error when there is none).
   */
  initializerSeesNewLocal: boolean;
  /**
   * `break` / `continue` out of scopes that hold locals, and locals declared straight in a
   * `case`. Retail compiles `break` and `continue` to a bare JMP that never pops locals, and pops
   * the switch body's locals once after the last case, a pop every exit jumps past. Those locals
   * stay on the stack and later offsets in the function read the wrong slots. When clear, each
   * jump pops what its scope pushed, and every case starts from the switch's own stack depth.
   */
  jumpsLeaveLocals: boolean;
  /**
   * Float literals. Retail builds the value one digit at a time (`v = v*10 + d`, then
   * `p /= 10; v += p*d` after the point), rounding to a float after each digit, so some literals
   * come out one bit off (`3.67` is 0x406ae147, not 0x406ae148). When clear, literals are
   * rounded correctly.
   */
  digitByDigitFloats: boolean;
  /**
   * String escapes. Retail only knows `\n`; any other backslash is dropped and the character after
   * it is read as normal, so `\t` is a `t` and `\"` ends the string. When clear, `\t`, `\r`,
   * `\\` and `\"` are escapes too.
   */
  onlyNewlineEscape: boolean;
  /**
   * Characters that start no token (`@`, `$`, a backtick, `'`). Retail skips them silently. When
   * clear, they are an error.
   */
  skipUnknownCharacters: boolean;
  /**
   * Retail matches `break` on its first four letters only, so any five-letter name that starts
   * with `brea` is the `break` keyword. When clear, only `break` is.
   */
  breakMatchesPrefix: boolean;
  /**
   * Retail has no `const` keyword and no lowercase `true`, `false` or `null` literals; there they
   * are plain names. When clear, the KotOR.js additions are on: `const` declarations and those
   * three literals.
   */
  retailKeywordsOnly: boolean;
}

const QUIRKS: Record<NWScriptCompileTarget, Readonly<NWScriptCompilerQuirks>> = {
  retail: Object.freeze({
    logicalOrDeadJz: true,
    initializerSeesNewLocal: true,
    jumpsLeaveLocals: true,
    digitByDigitFloats: true,
    onlyNewlineEscape: true,
    skipUnknownCharacters: true,
    breakMatchesPrefix: true,
    retailKeywordsOnly: true,
  }),
  enhanced: Object.freeze({
    logicalOrDeadJz: false,
    initializerSeesNewLocal: false,
    jumpsLeaveLocals: false,
    digitByDigitFloats: false,
    onlyNewlineEscape: false,
    skipUnknownCharacters: false,
    breakMatchesPrefix: false,
    retailKeywordsOnly: false,
  }),
};

export function isNWScriptCompileTarget(value: unknown): value is NWScriptCompileTarget {
  return value === 'retail' || value === 'enhanced';
}

export function normalizeNWScriptCompileTarget(value: unknown): NWScriptCompileTarget {
  return isNWScriptCompileTarget(value) ? value : DEFAULT_NWSCRIPT_COMPILE_TARGET;
}

export function getNWScriptCompilerQuirks(target: NWScriptCompileTarget): Readonly<NWScriptCompilerQuirks> {
  return QUIRKS[normalizeNWScriptCompileTarget(target)];
}
