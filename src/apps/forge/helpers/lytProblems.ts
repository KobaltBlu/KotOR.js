/**
 * What is wrong in a layout's text that reading it lets through.
 *
 * @file lytProblems.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export interface LytProblem {
  /** Counted from 1. */
  line: number;
  message: string;
  /** An error is a value that would be read as something else; a warning is only untidy. */
  severity: "error" | "warning";
}

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
const SECTIONS: Record<string, { name: string; numbersFrom: number; numbers: number }> = {
  roomcount: { name: "Room", numbersFrom: 1, numbers: 3 },
  trackcount: { name: "Track", numbersFrom: 1, numbers: 3 },
  obstaclecount: { name: "Obstacle", numbersFrom: 1, numbers: 3 },
  doorhookcount: { name: "Door hook", numbersFrom: 3, numbers: 7 },
};

export function lytProblems(text: string): LytProblem[] {
  const problems: LytProblem[] = [];
  let section: { name: string; numbersFrom: number; numbers: number; line: number; declared: string; found: number } | undefined;
  let inLayout = false;
  const endSection = () => {
    if (!section) return;
    const { name, line, declared, found } = section;
    if (!/^\d+$/.test(declared)) {
      problems.push({ line, severity: "warning", message: `${name} count "${declared}" isn't a whole number; ${found} found.` });
    } else if (Number(declared) !== found) {
      problems.push({ line, severity: "warning", message: `${name} count mismatch: declared ${declared}, found ${found}.` });
    }
    section = undefined;
  };
  text.split("\n").forEach((raw, index) => {
    const words = raw.trim().split(/\s+/).filter(Boolean);
    if (!words.length) return;
    const line = index + 1;
    if (words[0] === "beginlayout") { inLayout = true; return; }
    if (words[0] === "donelayout") { endSection(); inLayout = false; return; }
    if (!inLayout) return;
    if (Object.prototype.hasOwnProperty.call(SECTIONS, words[0])) {
      endSection();
      section = { ...SECTIONS[words[0]], line, declared: words[1] ?? "", found: 0 };
      return;
    }
    if (!section) return;
    section.found++;
    const bad = words.slice(section.numbersFrom, section.numbersFrom + section.numbers).filter((word) => !NUMBER.test(word));
    if (bad.length) {
      const comma = bad.some((word) => NUMBER.test(word.replace(",", ".")));
      problems.push({
        line,
        severity: "error",
        message: `${bad.map((word) => `"${word}"`).join(", ")} ${bad.length === 1 ? "isn't a number" : "aren't numbers"}.${comma ? " Use a point for decimals." : ""}`,
      });
    }
  });
  endSection();
  return problems.sort((a, b) => a.line - b.line);
}

/** Whether the text has a value that isn't the number it should be. */
export const hasLytErrors = (text: string): boolean => lytProblems(text).some((problem) => problem.severity === "error");
