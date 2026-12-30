import { describe, expect, it, jest } from '@jest/globals';
import { runReport, type ReportOptions } from '@engine/combat-sim/runReport';
import type { CombatSimSession } from '@engine/combat-sim/CombatSimSession';
import type { CombatScenario } from '@engine/combat-sim/CombatScenario';

const scenario = { module: 'here', heroes: [{}, {}], checks: { wins: { fight: [100, 100] } } } as unknown as CombatScenario;
const fight = { scenario, builds: [{ name: 'a' }, { name: 'b' }] as never, scripts: new Map() };

function start(options: Partial<ReportOptions> = {}, stopAfter = Infinity) {
  const stop = new AbortController();
  const restarts: { heroes: number; builds: number }[] = [];
  const played: { seed: number; drivers: string[] }[] = [];
  const session = {
    notes: ['The same note.'],
    restart: jest.fn(async (changed: { scenario: CombatScenario; builds: unknown[] }) => { restarts.push({ heroes: changed.scenario.heroes.length, builds: changed.builds.length }); }),
    playOut: jest.fn(async ({ seed, drivers }: { seed: number; drivers: string[] }) => {
      if (played.length >= stopAfter) {
        stop.abort();
        return undefined;
      }
      played.push({ seed, drivers });
      return { seed, outcome: 'won', seconds: 10, heroes: [], foes: [], moves: {} };
    }),
  } as unknown as CombatSimSession;
  const progress: [number, number][] = [];
  const report = runReport(session, fight, {
    runs: 2, seed: 5, drivers: ['fight', 'careful'], heroes: [1, 2], signal: stop.signal, onProgress: (done, of) => progress.push([done, of]), ...options,
  });
  return { report, restarts, played, progress };
}

describe('fighting a scenario over and over', () => {
  it('begins every fight anew, with each number of heroes and way of playing', async () => {
    const { report, restarts, played, progress } = start();
    const { groups, checks, notes, isCut } = await report;
    expect(groups.map(({ heroes, driver, fights }) => [heroes, driver, fights.map(({ seed }) => seed)])).toEqual([
      [1, 'fight', [5, 6]], [1, 'careful', [5, 6]], [2, 'fight', [5, 6]], [2, 'careful', [5, 6]],
    ]);
    expect(restarts.map(({ heroes, builds }) => heroes === builds)).not.toContain(false);
    expect(played.at(-1)).toEqual({ seed: 6, drivers: ['careful', 'careful'] });
    expect(progress).toEqual(Array.from({ length: 9 }, (_, i) => [i, 8]));
    expect(checks.map(({ passed }) => passed)).toEqual([true, true]);
    expect(notes).toEqual(['The same note.']);
    expect(isCut).toBe(false);
  });

  it('reports on what there is when it is stopped', async () => {
    const { report, restarts } = start({}, 3);
    const { groups, isCut } = await report;
    expect(isCut).toBe(true);
    expect(groups.reduce((sum, { fights }) => sum + fights.length, 0)).toBe(3);
    expect(restarts).toHaveLength(4);
  });

  it('refuses two heroes in a scenario for one', async () => {
    const { report } = start({ heroes: [3] });
    await expect(report).rejects.toThrow('no second hero');
  });
});
