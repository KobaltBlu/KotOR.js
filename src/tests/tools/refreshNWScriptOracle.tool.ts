/**
 * Refreshes src/tests/fixtures/nwscript/oracle-k1.json, the bytes the compiler tests expect.
 * Not part of the test suite: it needs the games' nwscript.nss and nwnnsscomp.exe, which are not in
 * the repository. Run with `npm run nwscript:refresh-oracle` after putting them in
 * exports/k1/scripts/ (nwscript.nss, nwnnsscomp.exe) and exports/k2/scripts/ (nwscript.nss).
 *
 * It first checks that the header written from the engine's action definitions declares every
 * action the way each game's nwscript.nss does, then compiles each fixture with nwnnsscomp and
 * records the bytes along with the hash of the header it checked.
 * @jest-environment node
 */
import { expect, test } from '@jest/globals';
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { NWScriptParser } from '@core/nwscript/compiler/NWScriptParser';
import type { NWScriptHeaderGame } from '@core/nwscript/NWScriptHeaderDeclarations';
import { NWSCRIPT_ORACLE_FIXTURES } from '@/tests/fixtures/nwscript/oracleFixtures';
import { ORACLE_FILE, type NWScriptOracleFile } from '@/tests/fixtures/nwscript/oracleFile';
import { nwscriptHeader, nwscriptHeaderHash, quietParser, toHex } from '@/tests/helpers/nwscriptHeader';
import { REPO_ROOT } from '@/tests/helpers/paths';

const NWNNSSCOMP = path.join(REPO_ROOT, 'exports/k1/scripts/nwnnsscomp.exe');
const gameNss = (game: NWScriptHeaderGame) => path.join(REPO_ROOT, `exports/${game}/scripts/nwscript.nss`);

function requireFile(file: string): string {
  if (!fs.existsSync(file)) throw new Error(`Missing ${file}: the oracle refresh needs it (see the comment at the top of this file).`);
  return file;
}

/** An action as it affects compiled code: name, return type, argument types and default values. */
function describeActions(parser: NWScriptParser): string[] {
  const constant = (name: string) => parser.engine_constants.find((c: any) => c.name === name);
  const value = (node: any, depth = 0): unknown => {
    if (!node || depth > 16) return node === undefined ? null : 'unresolved';
    switch (node.type) {
      case 'literal':
        return Array.isArray(node.value)
          ? node.value.map((v: any) => (typeof v === 'object' ? value(v, depth + 1) : Math.fround(v)))
          : typeof node.value === 'number' ? Math.fround(node.value) : node.value;
      case 'neg': {
        const inner = value(node.value, depth + 1);
        return typeof inner === 'number' ? -inner : 'unresolved';
      }
      case 'variable_reference':
        if (node.name === 'OBJECT_SELF' || node.name === 'OBJECT_INVALID') return node.name;
        return constant(node.name) ? value(constant(node.name).value, depth + 1) : `unknown constant ${node.name}`;
      default:
        return `unhandled ${node.type}`;
    }
  };
  return parser.engine_actions.map((action: any) => JSON.stringify({
    index: action.index,
    name: action.name,
    returns: action.returntype?.unary,
    args: (action.arguments ?? []).map((arg: any) => [arg.datatype?.unary, value(arg.value)]),
  }));
}

function compileWithNwnnsscomp(source: string, nss: string): Uint8Array {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kjs-ncs-'));
  try {
    fs.writeFileSync(path.join(dir, 'fixture.nss'), source, 'utf8');
    fs.copyFileSync(nss, path.join(dir, 'nwscript.nss'));
    execFileSync(NWNNSSCOMP, ['-c', '-g', '1', '-o', 'fixture.ncs', 'fixture.nss'], { cwd: dir, stdio: 'pipe' });
    return new Uint8Array(fs.readFileSync(path.join(dir, 'fixture.ncs')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('refresh the frozen nwnnsscomp output', () => {
  requireFile(NWNNSSCOMP);
  const sha256 = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');
  const headers = {} as NWScriptOracleFile['headers'];
  const nss = {} as NWScriptOracleFile['nwscriptNss'];

  for (const game of ['k1', 'k2'] as const) {
    const real = fs.readFileSync(requireFile(gameNss(game)));
    const expected = describeActions(quietParser(real.toString('utf8')));
    const written = describeActions(quietParser(nwscriptHeader(game)));
    const differences = expected
      .map((line, i) => (line === written[i] ? '' : `  nwscript.nss ${line}\n  header       ${written[i] ?? '(missing)'}`))
      .filter(Boolean);
    if (written.length !== expected.length) differences.push(`  ${expected.length} actions in nwscript.nss, ${written.length} in the header`);
    // Fix NWScriptHeaderDeclarations (or the action definitions) until the header matches.
    expect(`${game}: ${differences.length} differences\n${differences.join('\n')}`).toBe(`${game}: 0 differences\n`);
    headers[game] = nwscriptHeaderHash(game);
    nss[game] = sha256(real);
  }

  const scripts: Record<string, string> = {};
  for (const fixture of NWSCRIPT_ORACLE_FIXTURES) {
    scripts[fixture.name] = toHex(compileWithNwnnsscomp(fixture.source, gameNss('k1')));
  }

  const file: NWScriptOracleFile = {
    compiler: 'nwnnsscomp -c -g 1',
    nwscriptNss: nss,
    headers,
    scripts,
  };
  fs.writeFileSync(ORACLE_FILE, `${JSON.stringify(file, null, 2)}\n`);
});
