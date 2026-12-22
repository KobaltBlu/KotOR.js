import * as fs from 'fs';
import * as path from 'path';

/** The frozen oracle output, written by src/tests/tools/refreshNWScriptOracle.tool.ts. */
export const ORACLE_FILE = path.join(__dirname, 'oracle-k1.json');

export interface NWScriptOracleFile {
  /** The compiler and flags that produced `scripts`. */
  compiler: string;
  /** SHA-256 of each game's nwscript.nss the headers were checked against. */
  nwscriptNss: Record<'k1' | 'k2', string>;
  /** SHA-256 of each generated header that was found to declare every action as nwscript.nss does. */
  headers: Record<'k1' | 'k2', string>;
  /** Each fixture's compiled bytes, as hex, by fixture name. */
  scripts: Record<string, string>;
}

export function readOracleFile(): NWScriptOracleFile {
  return JSON.parse(fs.readFileSync(ORACLE_FILE, 'utf8'));
}
