import React from "react";
import { ForgeButton } from "@apps/forge/components/ui";
import type { TabCombatSimState } from "@apps/forge/states/tabs/TabCombatSimState";

/** Moments of the fight to go back to. */
export function CheckpointList({ tab }: { tab: TabCombatSimState }) {
  const checkpoints = tab.session?.checkpoints ?? [];
  if (!checkpoints.length) return null;
  return (
    <section className="checkpoint-list">
      <h3>Checkpoints</h3>
      <ul>
        {checkpoints.map((checkpoint) => {
          const time = `${checkpoint.at.toFixed(1)} s`;
          return (
            <li key={checkpoint.id}>
              <span>At {time}</span>
              <ForgeButton size="sm" disabled={!!tab.busy} aria-label={`Go back to ${time}`} onClick={() => void tab.loadCheckpoint(checkpoint)}>Go Back</ForgeButton>
            </li>
          );
        })}
      </ul>
      <p className="tab-combat-sim__message">Orders the hero had been given are not kept, and combat rounds begin anew.</p>
    </section>
  );
}
