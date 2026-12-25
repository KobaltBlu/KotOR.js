/**
 * A script joined with its includes, as the compiler reads it, and the way
 * back from a line of that to the file it came from.
 *
 * @file nssSource.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { collectNssIncludeResrefs } from "@apps/forge/helpers/nssIncludeResref";

/** Something wrong in a script. Lines and columns count from 1; without a line it is about the whole script. */
export interface NssProblem {
  message: string;
  line?: number;
  column?: number;
  endLine?: number;
  endColumn?: number;
  /** The include it is in, when it isn't in the script itself. */
  include?: string;
}

interface SourcePart {
  include?: string;
  firstLine: number;
  lastLine: number;
}

export interface MergedNssSource {
  code: string;
  parts: SourcePart[];
}

const countLines = (text: string): number => text.split("\n").length;

export function mergeNssSource(includes: Map<string, string>, script: string): MergedNssSource {
  const parts: SourcePart[] = [];
  const texts: string[] = [];
  let line = 1;
  const add = (text: string, include?: string) => {
    const lines = countLines(text);
    parts.push({ include, firstLine: line, lastLine: line + lines - 1 });
    texts.push(text);
    line += lines;
  };
  for (const [resref, source] of includes) add(source, resref);
  add(script);
  return { code: texts.join("\n"), parts };
}

/** What the parser or compiler reported about joined source, placed in the file it is really in. */
export function locateNssProblems(merged: MergedNssSource, errors: any[]): NssProblem[] {
  return errors.map((error): NssProblem => {
    const message = String(error?.message ?? error).replace(/ @ \d+:\d+$/, "");
    const at = error?.offender?.source ?? error?.statement?.source;
    // The parser counts lines and columns from 0.
    const part = at && merged.parts.find((p) => at.first_line + 1 >= p.firstLine && at.first_line + 1 <= p.lastLine);
    if (!part) return { message };
    const lineIn = (line: number) => Math.min(Math.max(line + 1, part.firstLine), part.lastLine) - part.firstLine + 1;
    return {
      message,
      line: lineIn(at.first_line),
      column: (at.first_column ?? 0) + 1,
      endLine: lineIn(at.last_line ?? at.first_line),
      endColumn: (at.last_column ?? at.first_column ?? 0) + 1,
      ...(part.include ? { include: part.include } : {}),
    };
  });
}

/** "line 12: message", naming the include when it is in one. */
export function describeNssProblem(problem: NssProblem): string {
  const where = [problem.include && `${problem.include}.nss`, problem.line && `line ${problem.line}`].filter(Boolean).join(" ");
  return where ? `${where}: ${problem.message}` : problem.message;
}

/** The line of the script that brings an include in. One that another include brings in counts from the first `#include`. */
export function includeLineOf(script: string, include: string): number {
  const lines = script.split("\n");
  const exact = lines.findIndex((line) => collectNssIncludeResrefs(line).includes(include));
  const line = exact >= 0 ? exact : lines.findIndex((text) => collectNssIncludeResrefs(text).length > 0);
  return Math.max(0, line) + 1;
}

/** Whether a script can run by itself. One without either function is only there for others to include. */
export function hasNssEntryPoint(source: string): boolean {
  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"/g, " ");
  return /\bvoid\s+main\s*\(|\bint\s+StartingConditional\s*\(/.test(code);
}
