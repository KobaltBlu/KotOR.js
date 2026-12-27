import { DialogMessageEntry } from "@engine/world/DialogMessageEntry";

/**
 * DialogMessageManager class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file DialogMessageManager.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class DialogMessageManager {
  /** The log keeps this many lines and drops the oldest. */
  static readonly MAX_ENTRIES = 64;
  static Entries: DialogMessageEntry[] = [];

  static AddEntry(entry: DialogMessageEntry){
    // Lines without text are not logged.
    if(!entry.message) return;
    DialogMessageManager.Entries.push(entry);
    while(DialogMessageManager.Entries.length > DialogMessageManager.MAX_ENTRIES) DialogMessageManager.Entries.shift();
  }

  static ClearEntries(){
    DialogMessageManager.Entries = [];
  }

}
