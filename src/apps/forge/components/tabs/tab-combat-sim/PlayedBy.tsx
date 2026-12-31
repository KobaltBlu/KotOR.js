import React, { useId } from "react";
import * as KotOR from "@apps/forge/KotOR";
import { ForgeSelect } from "@apps/forge/components/ui";
import type { TabCombatSimState } from "@apps/forge/states/tabs/TabCombatSimState";

const DRIVERS = Object.entries(KotOR.DRIVER_NAMES) as [KotOR.HeroDriverKind, string][];

/** Who plays each hero of the running fight. */
export function PlayedBy({ tab }: { tab: TabCombatSimState }) {
  const id = useId();
  const { session } = tab;
  if (!session) return null;
  return (
    <section className="report-panel" aria-labelledby={id}>
      <h3 id={id}>Played By</h3>
      <div className="report-panel__fields">
        {(session.hasSecondHero ? ['Hero', 'Second Hero'] : ['Hero']).map((name, hero) => (
          <React.Fragment key={name}>
            <label htmlFor={`${id}-${hero}`}>{name}</label>
            <ForgeSelect
              id={`${id}-${hero}`}
              value={session.drivers[hero] ?? ''}
              onChange={(e) => session.setDriver(hero, (e.target.value || undefined) as KotOR.HeroDriverKind | undefined)}
            >
              <option value="">You</option>
              {DRIVERS.map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
            </ForgeSelect>
          </React.Fragment>
        ))}
      </div>
    </section>
  );
}
