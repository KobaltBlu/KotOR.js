/**
 * The quests of the journal, for dialogs to pick from.
 *
 * @file journalQuests.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import * as KotOR from "@apps/forge/KotOR";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";

export interface JournalQuest {
  tag: string;
  name: string;
  entries: { id: number; text: string }[];
}

function text(struct: KotOR.GFFStruct, label: string): string {
  const field = struct.getFieldByLabel(label);
  return String(field?.getCExoLocString?.()?.getValue?.() || "");
}

export function readJournalQuests(gff: KotOR.GFFObject): JournalQuest[] {
  const quests = gff.RootNode.getFieldByLabel("Categories")?.getChildStructs() ?? [];
  return quests
    .map((quest) => ({
      tag: String(quest.getFieldByLabel("Tag")?.getValue() ?? ""),
      name: text(quest, "Name"),
      entries: (quest.getFieldByLabel("EntryList")?.getChildStructs() ?? [])
        .map((entry) => ({ id: Number(entry.getFieldByLabel("ID")?.getValue() ?? 0), text: text(entry, "Text") }))
        .sort((a, b) => a.id - b.id),
    }))
    .filter(({ tag }) => tag)
    .sort((a, b) => a.tag.localeCompare(b.tag));
}

/** Of the project's journal, else the game's. None when there is no journal to read. */
export async function loadJournalQuests(): Promise<JournalQuest[]> {
  try {
    const own = await ProjectFileSystem.locate("global.jrl");
    const buffer = own
      ? await ProjectFileSystem.readFile(own)
      : await KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes.jrl, "global");
    return buffer?.length ? readJournalQuests(new KotOR.GFFObject(buffer)) : [];
  } catch {
    return [];
  }
}

export function findQuest(quests: JournalQuest[], tag: string): JournalQuest | undefined {
  const key = tag.trim().toLowerCase();
  return key ? quests.find((quest) => quest.tag.toLowerCase() === key) : undefined;
}
