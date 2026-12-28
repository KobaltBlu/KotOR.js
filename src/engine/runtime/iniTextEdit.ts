/** New values by section and key; null removes the key's line. */
export type IniChanges = Record<string, Record<string, string | null>>;

const toBinary = (bytes: Uint8Array): string => {
  let out = '';
  for (const byte of bytes) out += String.fromCharCode(byte);
  return out;
};

/**
 * Put settings into an INI file, leaving every other byte as it is. A setting
 * that is there keeps its line, a new one goes to the top of its section, and
 * a new section to the end of the file.
 *
 * @file iniTextEdit.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export function editIniText(bytes: Uint8Array, changes: IniChanges): Uint8Array {
  // One character per byte, so text in any encoding survives.
  const text = toBinary(bytes);
  const encode = (value: string) => toBinary(new TextEncoder().encode(value));
  const eol = /\r?\n/.exec(text)?.[0] ?? '\r\n';
  // Lines with their own endings.
  const lines: string[] = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const header = (line: string) => /^\s*\[([^\]]*)\]/.exec(line)?.[1];

  for (const section of Object.keys(changes)) {
    const name = encode(section);
    const values = Object.entries(changes[section]);
    let start = lines.findIndex((line) => header(line) === name);
    if (start < 0) {
      if (values.every(([, value]) => value === null)) continue;
      if (lines.length && !lines[lines.length - 1].endsWith('\n')) lines[lines.length - 1] += eol;
      if (lines.length) lines.push(eol);
      start = lines.push(`[${name}]${eol}`) - 1;
    }
    for (const [key, value] of values) {
      const prefix = `${encode(key)}=`;
      let at = -1;
      for (let i = start + 1; i < lines.length && header(lines[i]) === undefined; i++) {
        if (lines[i].startsWith(prefix)) { at = i; break; }
      }
      if (value === null) {
        if (at >= 0) lines.splice(at, 1);
      } else if (at >= 0) {
        lines[at] = prefix + encode(value) + (/\r?\n$/.exec(lines[at])?.[0] ?? '');
      } else {
        if (!lines[start].endsWith('\n')) lines[start] += eol;
        lines.splice(start + 1, 0, prefix + encode(value) + eol);
      }
    }
  }
  return Uint8Array.from(lines.join(''), (c) => c.charCodeAt(0));
}
