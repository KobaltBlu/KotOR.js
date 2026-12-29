/**
 * Calls of a played script are tied to a source only where the two agree.
 * @jest-environment node
 */
import { describe, expect, jest, test } from '@jest/globals';
import { NCSProgram } from '@core/nwscript/NCSProgram';
import { OP_ACTION, OP_JSR } from '@core/nwscript/nwscriptOpcodes';
import { NWScriptCompiler } from '@core/nwscript/compiler/NWScriptCompiler';
import { nwscriptActions, nwscriptHeaderParser } from '@/tests/helpers/nwscriptHeader';
import { fitSites } from '@apps/forge/combat-sim/fitSites';
import { functionAt, type NssSites } from '@apps/forge/helpers/nssSource';

jest.spyOn(console, 'log').mockImplementation(() => {});

/** Every call prints a number of its own. */
const printing = (from: number, count: number) => Array.from({ length: count }, (_, i) => `  PrintInteger(${from + i});`).join('\n');
const OLD = `void Push() {\n${printing(100, 8)}\n}\nvoid Heal() {\n${printing(200, 8)}\n}\nvoid main() {\n  Push(); Heal();\n}`;

function compile(source: string) {
  const parser = nwscriptHeaderParser('k1');
  parser.parseScript(source);
  expect(parser.errors).toEqual([]);
  const compiler = new NWScriptCompiler(parser.program as any, {});
  const bytes = compiler.compile() as Uint8Array;
  const { instructions } = new NCSProgram(bytes, { actionsMap: nwscriptActions('k1') });
  const { calls, functions } = compiler.sites;
  const sites: NssSites = {
    functions: [...functions].sort((a, b) => a.address - b.address),
    calls: new Map(calls.map(({ address, line }) => [address, { line }])),
    sources: new Map([['', source.split('\n')]]),
  };
  return { bytes, instructions, sites };
}

/** The played script's calls: what each prints, the text of its line, and the function it is said to be in. */
function linked(played: string) {
  const made = compile(OLD);
  const other = compile(played);
  const sites = fitSites(made.sites, made, other);
  const calls = [...other.instructions.values()].filter((each) => each.code === OP_ACTION).map(({ address, prevInstr }) => {
    const site = sites?.calls.get(address);
    return { prints: prevInstr.integer as number, line: site && OLD.split('\n')[site.line - 1].trim(), inside: sites && functionAt(sites, address) };
  });
  return { sites, calls };
}

describe('fitSites', () => {
  test('ties every call when the source is what was compiled', () => {
    const { sites, calls } = linked(OLD);
    expect(sites?.partial).toBe(false);
    expect(calls).toHaveLength(16);
    for (const { prints, line, inside } of calls) {
      expect(line).toBe(`PrintInteger(${prints});`);
      expect(inside).toBe(prints < 200 ? 'Push' : 'Heal');
    }
  });

  test('leaves out what the source does not have, and finds its place again after it', () => {
    const { sites, calls } = linked(OLD.replace('  PrintInteger(104);', '  PrintInteger(900);\n  PrintInteger(901);'));
    expect(sites?.partial).toBe(true);
    expect(calls.filter((each) => !each.line).map((each) => each.prints)).toEqual([900, 901]);
    for (const { prints, line } of calls) if (prints < 900) expect(line).toBe(`PrintInteger(${prints});`);
  });

  test('gives a function it can not match no name', () => {
    const { calls } = linked(OLD.replace(/PrintInteger\(10(\d)\)/g, 'PrintInteger(80$1)'));
    for (const { prints, line, inside } of calls) {
      expect(line).toBe(prints >= 800 ? undefined : `PrintInteger(${prints});`);
      expect(inside).toBe(prints >= 800 ? '' : 'Heal');
    }
  });

  test('ties a call of a function only to one of the same function', () => {
    const made = compile(OLD);
    const lineOf = (played: string) => {
      const other = compile(played);
      const sites = fitSites(made.sites, made, other)!;
      return [...other.instructions.values()].filter((each) => each.code === OP_JSR)
        .map(({ address }) => sites.calls.get(address)?.line);
    };
    const all = lineOf(OLD);
    expect(all.filter(Boolean)).toEqual([22, 22]);
    expect(lineOf(OLD.replace('Push(); Heal();', 'Heal(); Heal();')).filter(Boolean)).toEqual([22]);
  });

  test('ties nothing to another script', () => {
    expect(linked(`void main() {\n${printing(500, 20)}\n}`).sites).toBeUndefined();
  });
});
