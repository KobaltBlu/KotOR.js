/**
 * Whether files are being written that closing the window would cut off.
 *
 * @file runningExports.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

let running = 0;

export const isExporting = (): boolean => running > 0;

/** Runs `work`; until it ends, closing the window asks first. */
export async function whileExporting<T>(work: () => Promise<T>): Promise<T> {
  running++;
  try {
    return await work();
  } finally {
    running--;
  }
}
