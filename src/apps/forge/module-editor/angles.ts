/**
 * Angle helpers for the module editor.
 *
 * @file angles.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** An angle in radians brought into (-π, π]. */
export function wrapAngle(radians: number): number {
  const turn = Math.PI * 2;
  const wrapped = ((radians + Math.PI) % turn + turn) % turn - Math.PI;
  return wrapped === -Math.PI ? Math.PI : wrapped;
}
