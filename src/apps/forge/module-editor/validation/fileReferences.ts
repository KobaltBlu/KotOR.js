/**
 * What a module's files name: the scripts of a conversation, the items of a
 * blueprint, and the files a script includes.
 *
 * @file fileReferences.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import * as KotOR from "@apps/forge/KotOR";
import { decodeGameText } from "@apps/forge/helpers/gameText";
import { collectNssIncludeResrefs } from "@apps/forge/helpers/nssIncludeResref";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";

/** Conditions and actions on lines and links, and what runs as the conversation ends (the second pair is TSL's). */
const DIALOG_SCRIPT_FIELDS = new Set(["Script", "Script2", "Active", "Active2", "EndConversation", "EndConverAbort"]);

/** The names in every field of `labels`, anywhere in the file, with how often each is there. */
function namesIn(buffer: Uint8Array, labels: Set<string>): Map<string, number> {
  const names = new Map<string, number>();
  const visit = (struct: KotOR.GFFStruct): void => {
    for (const field of struct.getFields()) {
      if (labels.has(field.getLabel())) {
        const name = String(field.getValue() || "").trim().toLowerCase();
        if (name) names.set(name, (names.get(name) ?? 0) + 1);
      }
      field.getChildStructs().forEach(visit);
    }
  };
  const gff = new KotOR.GFFObject(buffer);
  if (gff.RootNode) visit(gff.RootNode);
  return names;
}

export const dialogScripts = (buffer: Uint8Array): Map<string, number> => namesIn(buffer, DIALOG_SCRIPT_FIELDS);

/** Items a creature carries or wears, a placeable holds or a store sells. */
export const inventoryItems = (buffer: Uint8Array): string[] => [
  ...namesIn(buffer, new Set(["InventoryRes", "EquippedRes"])).keys(),
];

/** Something read out of project files, kept until the file is written again. */
export class ProjectFileReader<T> {
  private known = new Map<string, { time: number; value: T }>();

  constructor(private readonly read: (buffer: Uint8Array) => T) {}

  /** Undefined when the file can't be read. */
  async get(path: string): Promise<T | undefined> {
    const time = await ProjectFileSystem.modifiedTime(path);
    const kept = this.known.get(path);
    if (kept && kept.time === time) return kept.value;
    try {
      const value = this.read(await ProjectFileSystem.readFile(path));
      if (time !== undefined) this.known.set(path, { time, value });
      return value;
    } catch {
      return undefined;
    }
  }
}

/** Files written together (an unpacked project, say) can be this far apart, in milliseconds. */
const TIME_SLACK = 2000;

const includesOf = new ProjectFileReader((buffer) => collectNssIncludeResrefs(decodeGameText(buffer)));

/**
 * The project file changed since `script` was compiled: the script itself, or
 * one it includes, directly or through another. `sources` holds the project's
 * scripts by name.
 */
export async function changedSinceCompiled(script: string, compiled: string[], sources: Map<string, string>): Promise<string | undefined> {
  const times = (await Promise.all(compiled.map((path) => ProjectFileSystem.modifiedTime(path)))).filter((time) => time !== undefined);
  if (!times.length) return undefined;
  const compiledAt = Math.max(...times) + TIME_SLACK;
  const seen = new Set([script]);
  for (const path of seen) {
    if ((await ProjectFileSystem.modifiedTime(path) ?? 0) > compiledAt) return path;
    for (const include of (await includesOf.get(path)) ?? []) {
      const included = sources.get(include);
      if (included) seen.add(included);
    }
  }
  return undefined;
}
