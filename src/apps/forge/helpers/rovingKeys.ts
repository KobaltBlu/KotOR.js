/**
 * @file rovingKeys.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/**
 * Where the arrow keys, Home and End lead in a row of tabs or a menu, going
 * round at the ends. Undefined for any other key.
 */
export function rovingIndex(key: string, at: number, count: number, axis: "horizontal" | "vertical" = "horizontal"): number | undefined {
  if (!count) return undefined;
  const [back, forward] = axis === "horizontal" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
  switch (key) {
    case forward: return (at + 1) % count;
    case back: return at <= 0 ? count - 1 : at - 1;
    case "Home": return 0;
    case "End": return count - 1;
    default: return undefined;
  }
}
