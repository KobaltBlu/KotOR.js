import { applyEdits, type ScriptEdit } from "@apps/forge/combat-sim/ScriptDrafts";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { decodeGameText, encodeGameText, textEncodingOf } from "@apps/forge/helpers/gameText";

const MARK = [0xef, 0xbb, 0xbf];

/** A script file's bytes with its text changed, and every other byte as it was. */
export function changeBytes(bytes: Uint8Array, change: (source: string) => string): Uint8Array {
  const marked = MARK.every((byte, i) => bytes[i] === byte);
  const body = marked ? bytes.subarray(MARK.length) : bytes;
  const encoding = marked ? 'utf-8' : textEncodingOf(body);
  const source = decodeGameText(body);
  const again = encodeGameText(source, encoding);
  if (again.length !== body.length || again.some((byte, i) => byte !== body[i])) {
    throw new Error('it has characters that would not be kept. Change it in the text editor instead.');
  }
  const changed = encodeGameText(change(source), encoding);
  return marked ? Uint8Array.from([...MARK, ...changed]) : changed;
}

export function editBytes(bytes: Uint8Array, edits: readonly ScriptEdit[]): Uint8Array {
  return changeBytes(bytes, (source) => {
    const { text, lost } = applyEdits(source, edits);
    if (lost.length) throw new Error(`line ${lost[0].line} is not what it was. Cast again and change the value there.`);
    return text;
  });
}

/** Write edits to a file of the project. Returns the file as it is now. */
export async function writeEdits(path: string, edits: readonly ScriptEdit[]): Promise<Uint8Array> {
  const bytes = editBytes(new Uint8Array(await ProjectFileSystem.readFile(path)), edits);
  if (!(await ProjectFileSystem.writeFile(path, bytes))) throw new Error('it could not be written.');
  return bytes;
}
