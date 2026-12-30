import React, { useId } from "react";
import * as KotOR from "@apps/forge/KotOR";
import { ForgeButton, ForgeNumberField, ForgeSelect } from "@apps/forge/components/ui";
import type { TabCombatSimState } from "@apps/forge/states/tabs/TabCombatSimState";

const DRIVERS: { kind: KotOR.HeroDriverKind; title: string }[] = [
  { kind: 'fight', title: 'Attacks and heals, and does nothing about the foe’s moves' },
  { kind: 'careful', title: 'Answers every move the scenario describes' },
  { kind: 'clumsy', title: 'Answers moves late, and not all of them' },
];

/** Has the fight fought many times over without showing it. */
export function ReportPanel({ tab }: { tab: TabCombatSimState }) {
  const id = useId();
  const { reportForm: form, busy } = tab;
  const hasPair = (tab.loaded.scenario?.heroes.length ?? 1) > 1 && !tab.lacksSecondHero;
  const total = form.runs * form.drivers.length * tab.reportHeroes.length;
  return (
    <section className="report-panel" aria-labelledby={id}>
      <h3 id={id}>Report</h3>
      <form onSubmit={(e) => { e.preventDefault(); void tab.runReport(); }}>
        <fieldset disabled={!!busy}>
          <legend>Played</legend>
          {DRIVERS.map(({ kind, title }) => (
            <label key={kind} className="report-panel__check" title={title}>
              <input
                type="checkbox"
                checked={form.drivers.includes(kind)}
                onChange={(e) => tab.setReportForm({
                  drivers: DRIVERS.map((each) => each.kind).filter((each) => (each === kind ? e.target.checked : form.drivers.includes(each))),
                })}
              />
              {KotOR.DRIVER_NAMES[kind]}
            </label>
          ))}
        </fieldset>
        <div className="report-panel__fields">
          {hasPair && (
            <>
              <label htmlFor={`${id}-heroes`}>Heroes</label>
              <ForgeSelect
                id={`${id}-heroes`}
                value={form.heroes}
                disabled={!!busy}
                onChange={(e) => tab.setReportForm({ heroes: e.target.value as 'one' | 'two' | 'both' })}
              >
                <option value="both">One, then two</option>
                <option value="one">One</option>
                <option value="two">Two</option>
              </ForgeSelect>
            </>
          )}
          <label htmlFor={`${id}-runs`}>Fights of each</label>
          <ForgeNumberField id={`${id}-runs`} className="forge-input" value={form.runs} min={1} max={500} disabled={!!busy} onCommit={(runs) => tab.setReportForm({ runs })} />
          <label htmlFor={`${id}-seed`}>First seed</label>
          <ForgeNumberField id={`${id}-seed`} className="forge-input" value={form.seed} min={0} disabled={!!busy} onCommit={(seed) => tab.setReportForm({ seed })} />
        </div>
        <ForgeButton type="submit" disabled={!!busy || !form.drivers.length || !!tab.loaded.problems.length} title="Fight them all without showing them. A fight on screen ends.">
          Run {total} {total === 1 ? 'Fight' : 'Fights'}
        </ForgeButton>
      </form>
    </section>
  );
}
