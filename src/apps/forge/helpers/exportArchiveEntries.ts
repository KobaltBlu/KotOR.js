/**
 * Export files of an archive into a folder.
 *
 * @file exportArchiveEntries.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import * as KotOR from "@apps/forge/KotOR";
import { createProgressModal, createThrottledProgress, fileExists, promptForDirectory, writeFile } from "@apps/forge/helpers/AssetExtraction";
import { askOverwrite } from "@apps/forge/helpers/askOverwrite";
import type { ArchiveEntry, BrowsableArchive } from "@apps/forge/helpers/browsableArchive";
import { whileExporting } from "@apps/forge/helpers/runningExports";
import { notifyError, notifySuccess } from "@apps/forge/messages/ForgeMessages";
import { forgeArchivesSettings } from "@apps/forge/settings/forgeEditorsSettings";

/** Above this many files, show how far along it is. */
const MANY_FILES = 10;

const plural = (count: number) => (count === 1 ? "1 file" : `${count.toLocaleString()} files`);

/** Ask for a folder and put these files in it, asking once about those already there. */
export async function exportArchiveEntries(
  archive: BrowsableArchive,
  entries: Array<Pick<ArchiveEntry, "resRef" | "resType">>,
  folderName: string,
): Promise<void> {
  if (!entries.length) {
    notifyError("There are no files here to export.");
    return;
  }
  const target = await promptForDirectory(folderName);
  if (!target) return;

  await whileExporting(async () => {
    const failed: string[] = [];
    let queue: Array<{ name: string; resRef: string; resType: number }> = [];
    for (const { resRef, resType } of entries) {
      const name = `${resRef}.${KotOR.ResourceTypes.getKeyByValue(resType)}`;
      // A name read from the archive must not lead out of the folder.
      if (/[\\/:*?"<>|]/.test(name)) failed.push(name);
      else queue.push({ name, resRef, resType });
    }

    if (forgeArchivesSettings.get().confirmExtractOverwrite) {
      const there = new Set<string>();
      for (const { name } of queue) if (await fileExists(name, target)) there.add(name);
      const answer = await askOverwrite([...there], queue.length, "that folder");
      if (answer === "cancel") return;
      if (answer === "keep") queue = queue.filter(({ name }) => !there.has(name));
    }

    const modal = queue.length > MANY_FILES ? createProgressModal() : undefined;
    const progress = createThrottledProgress(modal ? (current, total, text) => modal.setProgress(current, total, text) : undefined);
    let written = 0;
    try {
      for (const [i, { name, resRef, resType }] of queue.entries()) {
        progress(i + 1, queue.length, `Exporting ${name}`);
        try {
          const data = await archive.getResourceBufferByResRef(resRef, resType);
          if (!data) throw new Error("It is not in the archive.");
          await writeFile(name, data, target);
          written++;
        } catch (e) {
          console.error("exportArchiveEntries", name, e);
          failed.push(name);
        }
      }
    } finally {
      progress.flush();
      modal?.close();
    }

    if (failed.length) {
      notifyError(`${plural(failed.length)} could not be exported: ${failed.slice(0, 5).join(", ")}${failed.length > 5 ? "…" : ""}`);
    }
    if (written) notifySuccess(`Exported ${written === 1 && queue.length === 1 ? queue[0].name : plural(written)}.`);
  });
}
