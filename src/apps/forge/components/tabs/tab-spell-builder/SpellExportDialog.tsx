import React, { useState } from "react";
import { ForgeButton, ForgeDialog } from "@apps/forge/components/ui";
import { fateOf, useDoing } from "@apps/forge/components/tabs/tab-spell-designer/ExportDialog";
import { scriptNameOf } from "@apps/forge/spell-builder/spell";
import { TEXT_BEFORE } from "@apps/forge/spell-builder/exportSpell";
import type { PlannedSpell, TabSpellBuilderState } from "@apps/forge/states/tabs/TabSpellBuilderState";
import "@/apps/forge/components/tabs/tab-spell-designer/TabSpellDesigner.scss";

const LIST = new Intl.ListFormat("en");

/** Where the spell goes, and what that changes there. */
export function SpellExportDialog({ tab, isPower, onHide }: { tab: TabSpellBuilderState; isPower: boolean; onHide: () => void }) {
  const [planned, setPlanned] = useState<PlannedSpell>();
  const [written, setWritten] = useState<number>();
  const { isBusy, refused, doing } = useDoing("SpellExportDialog");
  const { plan, folder, warning } = planned ?? {};
  const isDone = written !== undefined;
  const choose = () => doing(async () => {
    const next = await tab.planGameExport();
    if (next) setPlanned(next);
  });

  return (
    <ForgeDialog show onHide={onHide} backdrop="static" size="lg" className="export-dialog">
      <ForgeDialog.Header closeButton><ForgeDialog.Title>Export {tab.spell.name.trim() || "Spell"} to the Game</ForgeDialog.Title></ForgeDialog.Header>
      <ForgeDialog.Body>
        {!plan && (
          <>
            <p>Pick the folder that the game is in. The files go into its Override folder{isPower ? ", and the name of the Force power into its dialog.tlk" : ""}. You see what changes there before anything is written.</p>
            <p>To pass the files on, pick any other folder.</p>
            {!isPower && <p>This is only a script so far. To cast it as a Force power, close this and use Export Force Power first.</p>}
          </>
        )}
        {plan && (
          <>
            <h3>{isDone ? "Exported to" : "Into"} {(folder!.game ?? folder!.files).name}</h3>
            {!isDone && (
              <ul className="export-dialog__files">
                {/* What changes comes first, where it is seen without scrolling. */}
                {[...plan.files].sort((a, b) => Number(a.fate === "same") - Number(b.fate === "same")).map((file) => (
                  <li key={file.name}>
                    <span>{file.isBeside || !folder!.game ? file.name : `${folder!.files.name.split(/[\\/]/).pop()}/${file.name}`}</span>
                    <span>{file.name === TEXT_BEFORE ? "A copy of dialog.tlk as it is now" : fateOf(file)}</span>
                  </li>
                ))}
              </ul>
            )}
            {isDone && <p role="status">{written ? `${written} ${written === 1 ? "file was" : "files were"} written.` : "Everything was there already."}</p>}
            {plan.effects.filter(({ fate }) => fate === "replaces").map(({ name, number }) => (
              <p key={number}>{isDone ? `${name} took the place of effect ${number}, an older one of the same name or model.` : `${name} takes the place of effect ${number}, which has the same name or model.`}</p>
            ))}
            {plan.effects.map(({ name, number, moved }) => moved && (
              <p key={number}>{name} is effect {number} there and not {moved.from}{moved.takenBy ? `, which is ${moved.takenBy}` : ""}. The exported script uses {number}.</p>
            ))}
            {warning && <p className="export-dialog__moved">{warning}</p>}
            {plan.power && (
              <>
                <p>It is Force power {plan.power.row} there{plan.power.from === undefined ? "" : `, and ${plan.power.from} in the project`}. Any other scripts that give or cast it need {plan.power.row}.</p>
                {plan.power.isUnnamed && <p className="export-dialog__moved">Its name and description aren&apos;t brought up to date. The game reads them from dialog.tlk, outside this folder. To write them too, pick the folder that the game is in.</p>}
                {plan.power.missing.length > 0 && <p className="export-dialog__moved">It needs {LIST.format(plan.power.missing)} first in the project. That folder doesn&apos;t have {plan.power.missing.length === 1 ? "it" : "them"}, so there it can be learned without.</p>}
              </>
            )}
            {!plan.power && <p>Scripts run it with <code>ExecuteScript(&quot;{scriptNameOf(tab.spell)}&quot;, oCaster)</code>.</p>}
          </>
        )}
        {isBusy && <p role="status">Working…</p>}
        {refused && <p className="export-dialog__refused" role="alert">{refused}</p>}
      </ForgeDialog.Body>
      <ForgeDialog.Footer>
        {isDone ? <ForgeButton variant="primary" onClick={onHide}>Close</ForgeButton> : (
          <>
            <ForgeButton onClick={onHide}>Cancel</ForgeButton>
            <ForgeButton variant={plan ? undefined : "primary"} disabled={isBusy} onClick={() => void choose()}>{plan ? "Another Folder..." : "Choose Folder..."}</ForgeButton>
            {planned && <ForgeButton variant="primary" disabled={isBusy} onClick={() => void doing(async () => setWritten(await tab.writeGameExport(planned)))}>Export</ForgeButton>}
          </>
        )}
      </ForgeDialog.Footer>
    </ForgeDialog>
  );
}
