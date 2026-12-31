import React, { useState } from "react";
import * as KotOR from "@apps/forge/KotOR";
import { nameOfPower } from "@apps/forge/combat-sim/castForm";
import { cellOf } from "@apps/forge/combat-sim/powerTable";
import { AddStep } from "@apps/forge/components/tabs/tab-combat-sim/AddStep";
import { NewMoveDialog } from "@apps/forge/components/tabs/tab-combat-sim/NewMoveDialog";
import { PowerDialog } from "@apps/forge/components/tabs/tab-combat-sim/PowerDialog";
import { ForgeButton } from "@apps/forge/components/ui";
import type { TabCombatSimState } from "@apps/forge/states/tabs/TabCombatSimState";

/** What a power is called and said to do in the fight that runs. */
function wordingOf(power: number): { name: string; description: string } {
  const table = KotOR.TwoDAManager.datatables.get('spells')!;
  const text = (column: string) => KotOR.TLKManager.GetStringById(Number(cellOf(table, power, column) || -1))?.Value ?? '';
  return { name: text('name'), description: text('spelldesc') };
}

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
      {open === 'power' && isPower && (
        <PowerDialog
          title={`${nameOfPower(form.power)}, row ${form.power}`}
          table={KotOR.TwoDAManager.datatables.get('spells')!}
          row={form.power}
          wording={wordingOf(form.power)}
          saveLabel="Save to Project"
          onSave={(change) => tab.savePower(change)}
          onHide={() => setOpen(undefined)}
        />
      )}
    </section>
  );
}
