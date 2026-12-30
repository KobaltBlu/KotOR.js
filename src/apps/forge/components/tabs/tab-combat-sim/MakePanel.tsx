import React, { useState } from "react";
import { AddStep } from "@apps/forge/components/tabs/tab-combat-sim/AddStep";
import { NewMoveDialog } from "@apps/forge/components/tabs/tab-combat-sim/NewMoveDialog";
import { PowerDialog } from "@apps/forge/components/tabs/tab-combat-sim/PowerDialog";
import { ForgeButton } from "@apps/forge/components/ui";
import type { TabCombatSimState } from "@apps/forge/states/tabs/TabCombatSimState";

/** Makes new moves and powers, and changes them. */
export function MakePanel({ tab }: { tab: TabCombatSimState }) {
  const [open, setOpen] = useState<'move' | 'power'>();
  const { form } = tab;
  const isPower = form.kind === 'power' && form.power >= 0;
  return (
    <section className="make-panel" aria-label="Make">
      <h3>Make</h3>
      <div className="make-panel__do">
        <ForgeButton size="sm" onClick={() => setOpen('move')}>New Move</ForgeButton>
        <ForgeButton size="sm" disabled={!isPower} title={isPower ? 'Its cost, looks and who can learn it' : 'Choose a power to cast first'} onClick={() => setOpen('power')}>Edit Power</ForgeButton>
        <ForgeButton size="sm" title="Compile your powers and the chosen script for the normal game" onClick={() => void tab.buildForGame()}>Build for Game</ForgeButton>
      </div>
      <AddStep tab={tab} />
      {open === 'move' && <NewMoveDialog tab={tab} onHide={() => setOpen(undefined)} />}
      {open === 'power' && isPower && <PowerDialog tab={tab} power={form.power} onHide={() => setOpen(undefined)} />}
    </section>
  );
}
