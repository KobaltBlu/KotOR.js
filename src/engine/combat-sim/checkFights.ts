import type { HeroDriverKind, ScenarioChecks } from "@engine/combat-sim/CombatScenario";
import { summarise, type FightCheck, type FightGroup, type FightResult } from "@engine/combat-sim/FightReport";

/** What each way of playing is called. */
export const DRIVER_NAMES: Record<HeroDriverKind, string> = {
  fight: 'Stand and fight',
  careful: 'Careful',
  clumsy: 'Clumsy',
};

const seconds = (value: number) => `${Number(value.toFixed(1))} s`;
const heroes = (count: number) => (count === 1 ? 'one hero' : 'two heroes');

/** Who had the worst of something, in all of the fights. */
function worst(groups: readonly FightGroup[], of: (fight: FightResult) => { name: string; value: number }[]) {
  let most: { value: number; where: string } | undefined;
  let over = 0;
  return (limit: number) => {
    for (const { driver, heroes: count, fights } of groups) {
      for (const fight of fights) {
        const values = of(fight);
        if (values.some(({ value }) => value > limit)) over++;
        for (const { name, value } of values) {
          if (!most || value > most.value) most = { value, where: `${name}, ${heroes(count)}, ${DRIVER_NAMES[driver].toLowerCase()}, seed ${fight.seed}` };
        }
      }
    }
    return { most, over };
  };
}

/** Holds the fights against what the scenario asks of them. */
export function checkFights(checks: ScenarioChecks, groups: readonly FightGroup[]): FightCheck[] {
  const found: FightCheck[] = [];
  const all = groups.flatMap(({ fights }) => fights);
  if (!all.length) return found;

  const atMost = (text: string, limit: number | undefined, of: Parameters<typeof worst>[1]) => {
    if (limit === undefined) return;
    const { most, over } = worst(groups, of)(limit);
    const longest = most ? `The longest was ${seconds(most.value)} (${most.where}).` : 'It never happened.';
    found.push({ text, passed: !over, found: over ? `Longer in ${over} of ${all.length} fights. ${longest}` : longest });
  };
  atMost(`No hero is helpless for more than ${seconds(checks.helplessSeconds ?? 0)}`, checks.helplessSeconds,
    (fight) => fight.heroes.map(({ name, helpless }) => ({ name, value: helpless })));
  atMost(`No foe does nothing for more than ${seconds(checks.idleSeconds ?? 0)}`, checks.idleSeconds,
    (fight) => fight.foes.map(({ name, idle }) => ({ name, value: idle })));

  if (checks.fightSeconds) {
    const [least, most] = checks.fightSeconds;
    const off = all.filter((fight) => fight.seconds < least || fight.seconds > most).length;
    const times = all.map((fight) => fight.seconds);
    found.push({
      text: `A fight takes ${least} to ${seconds(most)}`,
      passed: !off,
      found: `${off ? `${off} of ${all.length} did not. ` : ''}They took ${Math.min(...times).toFixed(0)} to ${seconds(Math.round(Math.max(...times)))}.`,
    });
  }

  for (const [driver, [least, most]] of Object.entries(checks.wins ?? {}) as [HeroDriverKind, [number, number]][]) {
    for (const group of groups) {
      if (group.driver !== driver || !group.fights.length) continue;
      const { wins, won } = summarise(group);
      found.push({
        text: `${DRIVER_NAMES[driver]}, ${heroes(group.heroes)}: wins ${least} to ${most}%`,
        passed: wins >= least && wins <= most,
        found: `Won ${won} of ${group.fights.length} (${wins.toFixed(0)}%).`,
      });
    }
  }
  return found;
}
