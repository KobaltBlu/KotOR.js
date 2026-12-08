/**
 * Names for undo history steps: "Move g_sithtroop01", "Change Tag of 2 Objects".
 *
 * @file historyLabels.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** The name of a step that did not say what it did. */
export const DEFAULT_HISTORY_LABEL = "Edit";

/** What a step acted on: the object's name, or how many objects. */
export function objectsLabel(names: readonly string[]): string {
  if(names.length === 1){
    return names[0] || "Object";
  }
  return `${names.length} Objects`;
}

/** A field label as a step names it: "Facing (yaw °):" reads "Facing". */
export function fieldName(label: string): string {
  return label.replace(/\s*\(.*?\)\s*/g, " ").replace(/:\s*$/, "").replace(/\s+/g, " ").trim();
}

/**
 * A settings key as words: "loadScreenId" reads "Load Screen Id", and
 * "are-tag" reads "Tag" (the area/module prefix is dropped).
 */
export function humanizeKey(key: string): string {
  const words = key
    .replace(/^(are|ifo|mod|git)[-_.]/i, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[-_.\s]+/)
    .filter(Boolean);
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}

/** "Change Tag of g_door01" / "Change Facing of 3 Objects". */
export function changeLabel(field: string, names: readonly string[]): string {
  return `Change ${fieldName(field)} of ${objectsLabel(names)}`;
}
