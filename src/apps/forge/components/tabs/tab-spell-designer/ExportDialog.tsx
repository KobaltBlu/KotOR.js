import React, { useEffect, useState } from "react";
import { ForgeButton, ForgeDialog } from "@apps/forge/components/ui";
import type { EffectProblem } from "@apps/forge/spell-designer/checkEffect";
import type { FileFate, PlannedFile } from "@apps/forge/spell-designer/exportEffect";
import type { EffectExport, TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

const FATES: Record<Exclude<FileFate, "adds">, string> = {
  new: "New",
  replaces: "Replaces the one there",
  same: "There already",
};

/** What becomes of a file, in words. */
export const fateOf = ({ fate, gets = "this effect" }: Pick<PlannedFile, "fate"> & { gets?: string }): string => (fate === "adds" ? `Gets ${gets}, and keeps the rest` : FATES[fate]);

/** Do one thing at a time, and say why when it can't be done. */
export function useDoing(name: string) {
  const [isBusy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string>();
  const doing = async (what: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setRefused(undefined);
    try {
      await what();
    } catch (e) {
      console.error(name, e);
      setRefused(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return { isBusy, refused, doing };
}

function Problems({ problems, onShow }: { problems: EffectProblem[]; onShow: (part: string) => void }) {
  if (!problems.length) return <p role="status">Nothing looks wrong with it.</p>;
  return (
    <ul className="export-dialog__problems">
      {problems.map(({ part, says }) => (
        <li key={says}>
          <span>{says}</span>
          {part && <ForgeButton size="sm" aria-label={`Show ${part}`} onClick={() => onShow(part)}>Show Part</ForgeButton>}
        </li>
      ))}
    </ul>
  );
}

/** What to look at before the effect goes into the game, where it goes, and what that changes there. */
export function ExportDialog({ tab, onHide }: { tab: TabSpellDesignerState; onHide: () => void }) {
  const [checked, setChecked] = useState<{ problems: EffectProblem[]; files: string[] }>();
  const [planned, setPlanned] = useState<EffectExport>();
  const [written, setWritten] = useState<number>();
  const { isBusy, refused, doing } = useDoing("ExportDialog");
  useEffect(() => { void doing(async () => setChecked(await tab.checkExport())); }, []);

  const choose = (): Promise<void> => doing(async () => {
    const next = await tab.planExport();
    if (next) setPlanned(next);
  });
  const { plan, folder } = planned ?? {};
  const isDone = written !== undefined;

  return (
    <ForgeDialog show onHide={onHide} backdrop="static" size="lg" className="export-dialog">
      <ForgeDialog.Header closeButton><ForgeDialog.Title>Export {tab.modelName}</ForgeDialog.Title></ForgeDialog.Header>
      <ForgeDialog.Body>
        {!isDone && checked && (
          <>
            <h3>Checks</h3>
            <Problems problems={checked.problems} onShow={(part) => { tab.select(part); onHide(); }} />
          </>
        )}
        {!isDone && !plan && checked && (
          <>
            <h3>Files</h3>
            <ul className="export-dialog__files">{checked.files.map((name) => <li key={name}><span>{name}</span></li>)}</ul>
            <p>Pick the game&apos;s Override folder, or another folder to pass them on. You see what changes there before anything is written.</p>
          </>
        )}
        {plan && (
          <>
            <h3>{isDone ? "Exported to" : "Into"} {folder!.name}</h3>
            {!isDone && <ul className="export-dialog__files">{plan.files.map((file) => <li key={file.name}><span>{file.name}</span><span>{fateOf(file)}</span></li>)}</ul>}
            {isDone && <p role="status">{written ? `${written} ${written === 1 ? "file was" : "files were"} written.` : "Everything was there already."}</p>}
            {plan.moved && (
              <p className="export-dialog__moved">
                {plan.moved.takenBy ? `Number ${plan.moved.from} is ${plan.moved.takenBy} in that folder` : "That folder has the effect under another number"}, so there it is {plan.number}. Scripts that say {plan.moved.from} need that number instead.
              </p>
            )}
            <p>Scripts show it with <code>EffectVisualEffect({plan.number})</code>.</p>
          </>
        )}
        {isBusy && <p role="status">{checked ? "Working…" : "Looking it over…"}</p>}
        {refused && <p className="export-dialog__refused" role="alert">{refused}</p>}
      </ForgeDialog.Body>
      <ForgeDialog.Footer>
        {isDone ? <ForgeButton variant="primary" onClick={onHide}>Close</ForgeButton> : (
          <>
            <ForgeButton onClick={onHide}>Cancel</ForgeButton>
            <ForgeButton variant={plan ? undefined : "primary"} disabled={isBusy || !checked} onClick={() => void choose()}>{plan ? "Another Folder..." : "Choose Folder..."}</ForgeButton>
            {planned && <ForgeButton variant="primary" disabled={isBusy} onClick={() => void doing(async () => setWritten(await tab.writeExport(planned)))}>Export</ForgeButton>}
          </>
        )}
      </ForgeDialog.Footer>
    </ForgeDialog>
  );
}
