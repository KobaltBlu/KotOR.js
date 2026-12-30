import type { CombatSimOptions, CombatSimSession } from "@engine/combat-sim/CombatSimSession";
import type { HeroDriverKind } from "@engine/combat-sim/CombatScenario";
import type { FightGroup, FightReport } from "@engine/combat-sim/FightReport";
import { checkFights } from "@engine/combat-sim/checkFights";

export interface ReportOptions {
  /** Fights for each way of playing and number of heroes. */
  runs: number;
  /** The first fight's; the next ones count up from it. */
  seed: number;
  drivers: readonly HeroDriverKind[];
  /** How many heroes: 1, 2 or both in turn. */
  heroes: readonly number[];
  signal?: AbortSignal;
  onProgress?: (done: number, of: number) => void;
}

/**
 * Fights a scenario over and over without showing it, each time from the
 * start, and reports on all of it. The session is left at the end of the last.
 */
export async function runReport(
  session: CombatSimSession, fight: Omit<CombatSimOptions, 'tables'>, { runs, seed, drivers, heroes, signal, onProgress }: ReportOptions,
): Promise<FightReport> {
  const { scenario, builds, scripts } = fight;
  const counts = heroes.filter((count) => count >= 1 && count <= scenario.heroes.length);
  if (!counts.length) throw new Error('The scenario has no second hero.');
  const groups: FightGroup[] = [];
  const notes = new Set<string>();
  const total = counts.length * drivers.length * runs;
  let done = 0;
  onProgress?.(done, total);
  for (const count of counts) {
    for (const driver of drivers) {
      const group: FightGroup = { heroes: count, driver, fights: [] };
      groups.push(group);
      for (let i = 0; i < runs && !signal?.aborted; i++) {
        await session.restart({
          scenario: { ...scenario, heroes: scenario.heroes.slice(0, count) }, builds: builds.slice(0, count), scripts,
        });
        const result = await session.playOut({ seed: seed + i, drivers: scenario.heroes.slice(0, count).map(() => driver), signal });
        for (const note of session.notes) notes.add(note);
        if (!result) break;
        group.fights.push(result);
        onProgress?.(++done, total);
      }
    }
  }
  return {
    name: scenario.name ?? scenario.module,
    seed, groups,
    checks: checkFights(scenario.checks, groups),
    notes: [...notes],
    isCut: done < total,
  };
}
