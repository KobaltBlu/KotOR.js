/**
 * Order files for Quick Open.
 *
 * @file rankFiles.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

interface Named {
  name: string;
  scope?: string;
}

const SCOPE_ORDER: Record<string, number> = { project: 0, override: 1, game: 2 };

/** How well a name fits: 0 best, undefined when it doesn't. */
function fit(name: string, query: string): number | undefined {
  const lower = name.toLowerCase();
  const stem = lower.replace(/\.[^.]*$/, "");
  if (lower === query || stem === query) return 0;
  if (lower.startsWith(query)) return 1;
  if (lower.includes(query)) return 2;
  // Letters in order: "nguard" finds n_guard01.utc.
  let at = 0;
  for (const letter of query) {
    at = lower.indexOf(letter, at) + 1;
    if (!at) return undefined;
  }
  return 3;
}

/** The files that fit the query, best first: exact names, then the project's own, then shorter names. */
export function rankFiles<T extends Named>(files: T[], query: string, limit: number): T[] {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return files.slice(0, limit);
  const found: Array<{ file: T; score: number; scope: number }> = [];
  for (const file of files) {
    const score = fit(file.name, wanted);
    if (score !== undefined) found.push({ file, score, scope: SCOPE_ORDER[file.scope ?? ""] ?? 0 });
  }
  return found
    .sort((a, b) => a.score - b.score || a.scope - b.scope || a.file.name.length - b.file.name.length || a.file.name.localeCompare(b.file.name))
    .slice(0, limit)
    .map((entry) => entry.file);
}
