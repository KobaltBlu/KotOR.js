/**
 * Asks before text is saved that the games' files have no letters for.
 *
 * @file lostCharacters.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { collectLostCharacters } from "@core/binary/windows1252";
import { askConfirm } from "@apps/forge/messages/ForgeMessages";

const SHOWN = 12;

/** The characters, a few at most, as they read in a message. */
export function listLostCharacters(lost: string[]): string {
  const more = lost.length - SHOWN;
  return `${lost.slice(0, SHOWN).join(" ")}${more > 0 ? ` and ${more} more` : ""}`;
}

/**
 * Build a file's bytes. When some of its text can't be stored, ask first:
 * undefined when the user would rather change the text than save it with
 * question marks.
 */
export async function buildKeepingText<T>(name: string, build: () => T | Promise<T>): Promise<T | undefined> {
  const { result, lost } = await collectLostCharacters(build);
  if (!lost.length) return result;
  const save = await askConfirm({
    title: `Save ${name} without some characters?`,
    message: `The games' text can only hold Western European characters. These would be saved as "?": ${listLostCharacters(lost)}`,
    confirmLabel: "Save Anyway",
    cancelLabel: "Don't Save",
    danger: true,
  });
  return save ? result : undefined;
}
