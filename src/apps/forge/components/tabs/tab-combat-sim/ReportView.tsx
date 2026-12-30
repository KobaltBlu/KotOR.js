import React, { useId } from "react";
import * as KotOR from "@apps/forge/KotOR";
import { ForgeButton } from "@apps/forge/components/ui";
import type { TabCombatSimState } from "@apps/forge/states/tabs/TabCombatSimState";

const titleOf = ({ heroes, driver }: KotOR.FightGroup) => `${heroes === 1 ? 'One' : 'Two'}, ${KotOR.DRIVER_NAMES[driver].toLowerCase()}`;

/** What came of all the fights of a report. */
export function ReportView({ tab, report }: { tab: TabCombatSimState; report: KotOR.FightReport }) {
  const id = useId();
  const groups = report.groups.filter(({ fights }) => fights.length).map((group) => ({ title: titleOf(group), count: group.fights.length, ...KotOR.summarise(group) }));
  const causes = [...new Set(groups.flatMap(({ lostTo }) => Object.keys(lostTo)))].filter((name) => groups.some(({ lostTo }) => (lostTo[name] ?? 0) >= 0.5));
  const moves = [...new Set(groups.flatMap((group) => Object.keys(group.moves)))];
  return (
    <section className="report-view" aria-labelledby={id}>
      <div className="report-view__bar">
        <h3 id={id}>Report: {report.name}</h3>
        <span>Seeds from {report.seed}{report.isCut && ', stopped early'}</span>
        <ForgeButton size="sm" className="report-view__copy" onClick={() => tab.copyReport()}>Copy Report</ForgeButton>
        <ForgeButton size="sm" onClick={() => tab.closeReport()}>Close Report</ForgeButton>
      </div>
      <div className="report-view__body">
        {report.checks.length > 0 && (
          <ul className="report-view__checks">
            {report.checks.map(({ text, passed, found }) => (
              <li key={text} className={passed ? 'is-passed' : 'is-failed'}><strong>{passed ? 'Passed' : 'Failed'}</strong> {text}. {found}</li>
            ))}
          </ul>
        )}
        {groups.length > 0 && (
          <table>
            <thead>
              <tr>
                <th scope="col">Heroes</th>
                {groups.map(({ title }) => <th key={title} scope="col">{title}</th>)}
              </tr>
            </thead>
            <tbody>
              <tr><th scope="row">Won</th>{groups.map(({ title, won, count, wins }) => <td key={title}>{won} of {count} ({wins.toFixed(0)}%)</td>)}</tr>
              {groups.some(({ other }) => other) && (
                <tr><th scope="row">Neither won nor lost</th>{groups.map(({ title, other }) => <td key={title}>{other}</td>)}</tr>
              )}
              <tr><th scope="row">Length</th>{groups.map(({ title, seconds }) => <td key={title}>{seconds.toFixed(0)} s</td>)}</tr>
              <tr><th scope="row">Health left</th>{groups.map(({ title, health }) => <td key={title}>{health.toFixed(0)}%</td>)}</tr>
            </tbody>
            {causes.length > 0 && (
              <tbody>
                <tr><th scope="rowgroup" colSpan={groups.length + 1}>Health a hero loses in a fight</th></tr>
                {causes.map((name) => (
                  <tr key={name}><th scope="row">{name}</th>{groups.map(({ title, lostTo }) => <td key={title}>{(lostTo[name] ?? 0).toFixed(0)}</td>)}</tr>
                ))}
              </tbody>
            )}
            {moves.length > 0 && (
              <tbody>
                <tr><th scope="rowgroup" colSpan={groups.length + 1}>Times in a fight, and how many of them hurt someone</th></tr>
                {moves.map((name) => (
                  <tr key={name}>
                    <th scope="row">{name}</th>
                    {groups.map((group) => {
                      const { times, hits } = group.moves[name] ?? { times: 0, hits: 0 };
                      return <td key={group.title}>{times ? `${times.toFixed(1)}, ${hits.toFixed(0)}%` : '0'}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        )}
        {!groups.length && <p>It was stopped before the first fight was over.</p>}
        {report.notes.map((note) => <p key={note}>{note}</p>)}
      </div>
    </section>
  );
}
