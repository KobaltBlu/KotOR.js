/**
 * @jest-environment node
 *
 * The retail compile target against a known good compiler: each fixture in oracleFixtures.ts must
 * compile to the bytes nwnnsscomp (-c -g 1) produced from it, frozen in oracle-k1.json. Scripts are
 * compiled against a header written from the engine's action definitions, which the refresh tool
 * checked declares every action as K1's nwscript.nss does, so no game files are needed here.
 * Refresh the frozen bytes with `npm run nwscript:refresh-oracle`.
 *
 * Where nwnnsscomp and KotOR.js deliberately part ways:
 * - nwnnsscomp is a community compiler. Where it and the games' own compiled scripts disagree, the
 *   games' scripts win.
 * - The globals label is written as "#globals"; some tools report that write differently.
 * - nwnnsscomp rejects `const`; KotOR.js folds const scalars on the enhanced target only (K1's
 *   nwscript.nss never uses `const`).
 * - The lexer never case-folds identifiers into keywords (Vector is not vector). `INT` and
 *   `OBJECT_ID` are accepted as types, as K1's nwscript.nss spells them and nwnnsscomp allows.
 * - A struct local with a vector field reserves all three floats (12 bytes).
 */
import { describe, expect, test } from '@jest/globals';
import { formatNcsDisassembly, inspectNcs } from '@core/nwscript/inspect/ncsInspection';
import { NWSCRIPT_ORACLE_FIXTURES } from '@/tests/fixtures/nwscript/oracleFixtures';
import { readOracleFile } from '@/tests/fixtures/nwscript/oracleFile';
import { compileScript, fromHex, nwscriptHeaderHash, toHex } from '@/tests/helpers/nwscriptHeader';

const oracle = readOracleFile();

function disassemble(bytes: Uint8Array): string {
  try {
    return formatNcsDisassembly(inspectNcs(bytes));
  } catch (error) {
    return `(cannot disassemble: ${(error as Error).message})`;
  }
}

describe('NWScriptCompiler retail target vs nwnnsscomp (K1)', () => {
  test.each(['k1', 'k2'] as const)('the %s header is the one checked against nwscript.nss', (game) => {
    // A changed action definition or declaration changes the header: run the refresh tool to check
    // the new header against the game's nwscript.nss and record its hash.
    expect(nwscriptHeaderHash(game)).toBe(oracle.headers[game]);
  });

  test('every fixture has frozen bytes, and every frozen entry a fixture', () => {
    expect(Object.keys(oracle.scripts).sort()).toEqual(NWSCRIPT_ORACLE_FIXTURES.map((f) => f.name).sort());
  });

  test.each(NWSCRIPT_ORACLE_FIXTURES.map((f) => [f.title, f] as const))('%s', (_title, fixture) => {
    const { ncs, errors } = compileScript(fixture.source, { game: 'k1', target: 'retail' });
    expect(errors).toEqual([]);
    const expected = oracle.scripts[fixture.name];
    if (toHex(ncs) !== expected) {
      expect(disassemble(ncs)).toBe(disassemble(fromHex(expected)));
    }
    expect(toHex(ncs)).toBe(expected);
  });
});

describe('syntax outside the retail language', () => {
  test('const int is folded at use on the enhanced target, and rejected on retail', () => {
    const source = 'const int C = 5;\nvoid main() {\n  int n = C;\n}\n';
    expect(compileScript(source, { target: 'retail' }).errors.length).toBeGreaterThan(0);
    const { ncs, errors } = compileScript(source, { target: 'enhanced' });
    expect(errors).toEqual([]);
    expect(ncs.length).toBeGreaterThan(13);
    // A const leaves no runtime global, so there is no SAVEBP (0x2A) globals frame.
    expect([...ncs].includes(0x2a)).toBe(false);
  });
});
