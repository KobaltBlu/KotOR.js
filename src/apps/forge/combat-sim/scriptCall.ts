/** Comments and strings, blanked out so that what looks like code in them isn't. */
export const masked = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"/g, (text) => text.replace(/[^\n]/g, ' '));

const RESERVED = ['main', 'StartingConditional'];

/** Functions with a body here that can be called with nothing, or with one object: whoever is aimed at. */
export function callableFunctions(source: string): string[] {
  const calls: string[] = [];
  for (const [, name, list] of masked(source).matchAll(/^[ \t]*\w+[ \t]+(\w+)\s*\(([^)]*)\)\s*\{/gm)) {
    if (RESERVED.includes(name)) continue;
    const needed = list.split(',').map((each) => each.trim()).filter((each) => each && !each.includes('='));
    if (!needed.length) calls.push(`${name}()`);
    else if (needed.length === 1 && /^object\b/.test(needed[0])) calls.push(`${name}(oTarget)`);
  }
  return calls;
}

/**
 * The script with its own start put aside and one that only makes the call,
 * in which oTarget is whoever it is aimed at. Lines stay where they were.
 */
export function withCall(source: string, call: string): string {
  const code = masked(source);
  let kept = '';
  let end = 0;
  for (const match of code.matchAll(/\b(?:main|StartingConditional)\b(?=\s*\()/g)) {
    kept += `${source.slice(end, match.index)}${match[0]}_aside`;
    end = match.index + match[0].length;
  }
  const statement = call.trim().replace(/;+$/, '');
  const made = /[()]/.test(statement) ? statement : `${statement}()`;
  return `${kept}${source.slice(end)}\nvoid main() { object oTarget = GetSpellTargetObject(); ${made}; }\n`;
}
