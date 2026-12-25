/**
 * Ask what to do with files that are already there.
 *
 * @file askOverwrite.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { askConfirm, askSaveChanges } from "@apps/forge/messages/ForgeMessages";

/**
 * `there` are the names already taken, of `total` files on their way in.
 * "keep" leaves those alone and adds the others.
 */
export async function askOverwrite(there: string[], total: number, place: string): Promise<"overwrite" | "keep" | "cancel"> {
  if (!there.length) return "overwrite";
  const title = there.length === 1 ? `Overwrite ${there[0]}?` : `Overwrite ${there.length} files?`;
  const names = there.length > 8 ? `${there.slice(0, 8).join("\n")}\nand ${there.length - 8} more` : there.join("\n");
  if (there.length === total) {
    const ok = await askConfirm({
      title,
      message: there.length === 1 ? `The copy in ${place} is replaced.` : `The copies in ${place} are replaced:\n\n${names}`,
      confirmLabel: "Overwrite",
      danger: true,
    });
    return ok ? "overwrite" : "cancel";
  }
  const answer = await askSaveChanges({
    title,
    message: `These are already in ${place}:\n\n${names}`,
    saveLabel: "Keep Those, Add the Rest",
    discardLabel: "Overwrite",
  });
  return answer === "cancel" ? "cancel" : answer === "save" ? "keep" : "overwrite";
}
