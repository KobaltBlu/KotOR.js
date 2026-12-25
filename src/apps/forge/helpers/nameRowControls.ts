/**
 * @file nameRowControls.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

const AXES = ["X", "Y", "Z", "W"];

/**
 * Names for the controls of a property row, taken from its caption. A row of
 * two to four numbers is a vector, so its controls are told apart by axis.
 */
export function rowControlNames(caption: string, count: number): string[] {
  const name = caption.trim();
  if (!name) return [];
  if (count === 1) return [name];
  return Array.from({ length: count }, (_, i) => `${name} ${count <= AXES.length ? AXES[i] : i + 1}`);
}
