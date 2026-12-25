/**
 * @file headViewDistance.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** Part of the view a head fills, so moving hair and jaws stay inside. */
const FILL = 0.85;

/**
 * How far in front of its middle a camera must stand to see all of a head that
 * faces it along Y, in a view of any shape. `fov` is the vertical angle in degrees.
 */
export function headViewDistance(size: { x: number; y: number; z: number }, fov: number, aspect: number): number {
  const half = Math.tan((fov * Math.PI) / 360) * FILL;
  const forHeight = size.z / 2 / half;
  const forWidth = size.x / 2 / (half * Math.max(0.01, aspect || 1));
  // From its nearest side, not its middle.
  return Math.max(forHeight, forWidth) + size.y / 2;
}
