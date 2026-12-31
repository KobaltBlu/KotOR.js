import { masked } from "@apps/forge/combat-sim/scriptCall";
import { declared, outerBreaks, scriptParts, withComment, type ScriptPart, type Statement } from "@apps/forge/combat-sim/scriptParts";
import { numberIn } from "@apps/forge/combat-sim/sourceValues";

const wordsOf = (text: string): Set<string> => new Set(masked(text).match(/[A-Za-z_]\w*/g) ?? []);

const includeLines = (source: string): string[] => source.match(/^[ \t]*#include[^\r\n]*/gm)?.map((line) => line.trim()) ?? [];

const signature = (source: string, part: ScriptPart): string =>
  source.slice(part.start, part.body - 1).trim().replace(/\s*=\s*[^,)]+/g, '');

/** A function of a script with everything of that script it needs, to go in a script of its own under another name. */
export function copyFunction(source: string, name: string, copiedAs: string): { text: string; takesTarget: boolean } | undefined {
  const parts = scriptParts(source);
  const first = parts.find((part) => part.kind === 'function' && part.names[0] === name);
  if (!first) return undefined;
  const needed = new Set([first]);
  for (const part of needed) {
    const words = wordsOf(source.slice(part.start, part.end));
    for (const other of parts) if (other.kind !== 'prototype' && other.names.some((each) => words.has(each))) needed.add(other);
  }
  const kept = parts.filter((part) => needed.has(part));
  const renamed = (text: string) => text.replace(new RegExp(`\\b${name}\\b(?=\\s*\\()`, 'g'), copiedAs);
  const textOf = (part: ScriptPart) => renamed(source.slice(withComment(source, part.start), part.end)).replace(/\r/g, '');
  const functions = kept.filter((part) => part.kind === 'function');
  return {
    text: [
      includeLines(source).join('\n'),
      kept.filter((part) => part.kind === 'global').map(textOf).join('\n'),
      // They may call each other in any order.
      functions.length > 1 ? functions.map((part) => `${renamed(signature(source, part)).replace(/\r/g, '')};`).join('\n') : '',
      ...functions.map(textOf),
    ].filter(Boolean).join('\n\n'),
    takesTarget: first.parameters[0]?.type === 'object',
  };
}

/** Says a power's number outright, except where others are told which power was used on them. */
function asPower(code: string, power: string): string {
  return code.replace(/(EventSpellCastAt\s*\([^;]*?)?\bGetSpellId\s*\(\s*\)/g, (all, told) => (told ? all : power));
}

export interface PowerSource {
  /** The script the power runs. */
  script: string;
  /** Its includes, by name. */
  includes: ReadonlyMap<string, string>;
  /** Row of the power. */
  power: number;
  /** What a name in the script stands for. */
  valueOf: (name: string) => number | undefined;
}

/**
 * The script of a power, made into one that runs this power alone whatever
 * its row. Most powers share one script that picks its part by the row.
 */
export function copyPowerScript({ script, includes, power, valueOf }: PowerSource): string {
  const main = scriptParts(script).find((part) => part.names[0] === 'main' && part.kind === 'function');
  const called = main?.statements.length === 1
    ? /^\s*(\w+)\s*\(\s*\)\s*;\s*$/.exec(masked(script).slice(main.statements[0].start, main.statements[0].end))?.[1]
    : undefined;
  for (const source of called ? includes.values() : []) {
    const shared = scriptParts(source).find((part) => part.kind === 'function' && part.names[0] === called);
    const own = shared && ownPart(source, shared, power, valueOf);
    if (shared && own === '') throw new Error('The game’s script does nothing for that power, so there is nothing to copy.');
    if (own) return `${includeLines(script).join('\n')}\n\nvoid main()\n{\n${own}\n}\n`;
  }
  return `${asPower(script.replace(/\r/g, ''), String(power)).trimEnd()}\n`;
}

/** What a shared function does for one power: what comes before its choice, then that power's part. Empty when it has none. */
function ownPart(source: string, shared: ScriptPart, power: number, valueOf: PowerSource['valueOf']): string | undefined {
  const code = masked(source);
  const choice = shared.statements.find((each) => /^switch\s*\(\s*GetSpellId\s*\(\s*\)\s*\)/.test(code.slice(each.start, each.start + 80)));
  const cases = choice?.blocks[0];
  if (!cases) return undefined;
  const labelOf = (at: number) => /^case\s+([\w-]+)/.exec(code.slice(cases[at].start, cases[at].end))?.[1];
  const value = (label: string) => (/^-?\d/.test(label) ? numberIn(label) : valueOf(label));
  const from = cases.findIndex((each, i) => each.kind === 'label' && labelOf(i) !== undefined && value(labelOf(i)!) === power);
  if (from < 0) return '';
  const name = labelOf(from)!;

  const namesOf = (statements: readonly Statement[]) => statements.flatMap((each) => (each.kind === 'plain' ? declared(code.slice(each.start, each.end)) : []));
  const used = new Set(namesOf(shared.statements));
  const taken: string[] = [];
  for (const each of cases.slice(from + 1)) {
    if (each.kind === 'label') continue;
    if (each.kind === 'leave') break;
    const text = source.slice(withComment(source, each.start), each.end);
    // Its braces go, unless they keep names apart.
    const inner = code[each.start] === '{' ? namesOf(each.blocks[0]) : [];
    const bare = code[each.start] === '{' && !inner.some((one) => used.has(one));
    if (bare) inner.forEach((one) => used.add(one));
    taken.push(bare ? source.slice(each.start + 1, each.end - 1).replace(/^\s*\n/, '') : text);
  }
  if (!taken.length) return '';

  const before = shared.statements.slice(0, shared.statements.indexOf(choice!)).filter((each) => {
    const text = code.slice(each.start, each.end);
    // Exceptions for other powers have no say in this one.
    return !/\bGetSpellId\b/.test(text) || new RegExp(`\\b${name}\\b`).test(text);
  }).map((each) => source.slice(source.lastIndexOf('\n', each.start) + 1, each.end));
  return asPower([before.map(setIn).join('\n'), ...taken.map((each) => setIn(leavingScript(each)))].filter(Boolean).join('\n\n'), name);
}

/** With no choice around it any more, leaving that is leaving the script. */
function leavingScript(text: string): string {
  return outerBreaks(text).reduceRight((changed, at) => `${changed.slice(0, at)}return${changed.slice(at + 'break'.length)}`, text);
}

const indentOf = (line: string): number => /^\s*/.exec(line)![0].length;

/** Each piece one level in, however far in it was. */
function setIn(text: string): string {
  const lines = text.replace(/\r/g, '').replace(/^\n+|\s+$/g, '').split('\n');
  const shift = Math.min(...lines.filter((line) => line.trim()).map(indentOf)) - 4;
  return lines.map((line) => (line.trim() ? `${' '.repeat(Math.max(0, -shift))}${line.slice(Math.max(0, shift))}`.trimEnd() : '')).join('\n');
}
