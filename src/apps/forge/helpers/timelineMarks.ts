/**
 * @file timelineMarks.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

const STEPS = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60];
const ROOM = 56;

export interface TimelineMark {
  time: number;
  label: string;
}

/** Marks for a timeline ruler: round steps, as close together as the labels allow. */
export function timelineMarks(seconds: number, pixelsPerSecond: number): TimelineMark[] {
  if (!(seconds > 0) || !(pixelsPerSecond > 0)) return [];
  const step = STEPS.find((size) => size * pixelsPerSecond >= ROOM) ?? STEPS[STEPS.length - 1];
  const digits = step >= 1 ? 0 : step === 0.5 || step === 0.1 ? 1 : 2;
  return Array.from({ length: Math.floor(seconds / step + 1e-6) + 1 }, (_, i) => {
    const time = Number((i * step).toFixed(3));
    const rest = (time % 60).toFixed(digits);
    return { time, label: `${Math.floor(time / 60)}:${rest.padStart(digits ? digits + 3 : 2, "0")}` };
  });
}
