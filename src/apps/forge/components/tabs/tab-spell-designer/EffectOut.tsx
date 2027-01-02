import React, { useState } from "react";
import { ExportDialog } from "@apps/forge/components/tabs/tab-spell-designer/ExportDialog";
import { ForgeButton } from "@apps/forge/components/ui";
import type { TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

/** Where an effect can go once it is made. */
export function EffectOut({ tab }: { tab: TabSpellDesignerState }) {
  const [isExporting, setExporting] = useState(false);
  const isEmpty = !tab.parts.length;
  return (
    <div className="part-list__out">
      <ForgeButton disabled={isEmpty || tab.isLeaving} title="Save it, and pick it in the Spell Builder" onClick={() => void tab.useInSpell()}>Use in a Spell</ForgeButton>
      <ForgeButton disabled={isEmpty} title="Check it, and put it into the game's Override folder" onClick={() => setExporting(true)}>Export...</ForgeButton>
      {isExporting && <ExportDialog tab={tab} onHide={() => setExporting(false)} />}
    </div>
  );
}
