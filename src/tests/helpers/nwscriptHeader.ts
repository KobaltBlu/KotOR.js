/**
 * Compiles scripts against a header written from the engine's own action definitions, so compiler
 * tests need neither game files nor the game's nwscript.nss.
 */
// The action tables import modules that load GameState; loading it first avoids an import cycle
// that otherwise leaves the table classes undefined.
import '@engine/runtime/GameState';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
import { NWScriptDefK2 } from '@engine/nwscript/NWScriptDefK2';
import { createHash } from 'crypto';
import { NWScriptParser } from '@core/nwscript/compiler/NWScriptParser';
import { NWScriptCompiler } from '@core/nwscript/compiler/NWScriptCompiler';
import type { NWScriptCompileTarget } from '@core/nwscript/compiler/NWScriptCompileTarget';
import { buildNWScriptHeader } from '@core/nwscript/buildNWScriptHeader';
import {
  NWSCRIPT_HEADER_CONSTANTS,
  NWSCRIPT_HEADER_DECLARATIONS,
  type NWScriptHeaderGame,
} from '@core/nwscript/NWScriptHeaderDeclarations';

/** The engine's action definitions for a game. Import them through here, not directly (see above). */
export function nwscriptActions(game: NWScriptHeaderGame) {
  return game === 'k1' ? NWScriptDefK1.Actions : NWScriptDefK2.Actions;
}

export function nwscriptHeader(game: NWScriptHeaderGame): string {
  return buildNWScriptHeader(nwscriptActions(game), {
    constants: NWSCRIPT_HEADER_CONSTANTS,
    declarations: NWSCRIPT_HEADER_DECLARATIONS[game],
  });
}

/** SHA-256 of the header text, as recorded when the header was last checked against nwscript.nss. */
export function nwscriptHeaderHash(game: NWScriptHeaderGame): string {
  return createHash('sha256').update(nwscriptHeader(game)).digest('hex');
}

/** The parser logs while it reads a header; keep test output clean. */
export function quietParser(header: string): NWScriptParser {
  const log = console.log;
  console.log = () => {};
  try {
    return new NWScriptParser(header);
  } finally {
    console.log = log;
  }
}

const parsers = new Map<NWScriptHeaderGame, NWScriptParser>();

export function nwscriptHeaderParser(game: NWScriptHeaderGame): NWScriptParser {
  let parser = parsers.get(game);
  if (!parser) {
    parser = quietParser(nwscriptHeader(game));
    parsers.set(game, parser);
  }
  return parser.clone();
}

export interface CompiledScript {
  ncs: Uint8Array;
  errors: unknown[];
}

/** Compiles `source` with `header` (a parser from nwscriptHeaderParser or quietParser().clone()). */
export function compileWith(header: NWScriptParser, source: string, target?: NWScriptCompileTarget): CompiledScript {
  if (target) header.target = target;
  header.parseScript(source);
  if (header.errors.length) return { ncs: new Uint8Array(0), errors: [...header.errors] };
  const compiler = new NWScriptCompiler(header.program as any);
  const ncs = compiler.compile() ?? new Uint8Array(0);
  return { ncs: ncs instanceof Uint8Array ? ncs : new Uint8Array(ncs as any), errors: [...compiler.errors] };
}

export function compileScript(source: string, { game = 'k1', target }: { game?: NWScriptHeaderGame; target?: NWScriptCompileTarget } = {}): CompiledScript {
  return compileWith(nwscriptHeaderParser(game), source, target);
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function fromHex(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}
