import { DRIVER_NAMES } from "@engine/combat-sim/checkFights";
import { summarise, type FightReport } from "@engine/combat-sim/FightReport";

/** A report as plain text, for a terminal or a message. */
export function reportText({ name, seed, groups, checks, notes, isCut }: FightReport): string {
  const lines = [name, `Seeds from ${seed}${isCut ? ', stopped early' : ''}`];
  for (const group of groups) {
    if (!group.fights.length) continue;
    const { won, lost, other, wins, seconds, health, lostTo, moves } = summarise(group);
    lines.push(
      '',
      `${group.heroes === 1 ? 'One hero' : 'Two heroes'}, ${DRIVER_NAMES[group.driver].toLowerCase()}: ${group.fights.length} fights`,
      `  Won ${won}, lost ${lost}${other ? `, neither ${other}` : ''} (${wins.toFixed(0)}% won)`,
      `  ${seconds.toFixed(0)} s long, ${health.toFixed(0)}% health left on average`,
    );
    for (const [move, { times, hits }] of Object.entries(moves)) {
      lines.push(`  ${move}: ${times.toFixed(1)} times a fight, hurt someone ${hits.toFixed(0)}% of the time`);
    }
    const lost1 = Object.entries(lostTo).filter(([, amount]) => amount >= 0.5);
    if (lost1.length) lines.push('  Health a hero loses in a fight:', ...lost1.map(([from, amount]) => `    ${from}: ${amount.toFixed(0)}`));
  }
  if (checks.length) lines.push('', 'Checks', ...checks.map(({ passed, text, found }) => `  ${passed ? 'Passed' : 'FAILED'}: ${text}. ${found}`));
  if (notes.length) lines.push('', 'Notes', ...notes.map((note) => `  ${note}`));
  return lines.join('\n');
}
