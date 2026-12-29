import React from "react";
import { breakable, ValueField } from "@apps/forge/components/tabs/tab-combat-sim/ValueField";
import { ForgeButton } from "@apps/forge/components/ui";
import type { TabCombatSimState } from "@apps/forge/states/tabs/TabCombatSimState";

/** The values changed here, and the numbers the scripts set at their top. */
export function TuningPanel({ tab }: { tab: TabCombatSimState }) {
  const { edits } = tab;
  const files = tab.tuning();
  return (
    <>
      {edits.length > 0 && (
        <section className="tuning-panel">
          <h3>Changed Values</h3>
          <p className="tab-combat-sim__message">In use here from the next cast. The script files still have the old ones.</p>
          <ul>
            {edits.map((edit) => {
              const name = edit.name ?? `${edit.file}.nss line ${edit.line}`;
              return (
                <li key={`${edit.file}-${edit.line}-${edit.index}`}>
                  <span title={`${edit.file}.nss, line ${edit.line}`}>{breakable(name)}: {edit.from} to {edit.to}</span>
                  <ForgeButton size="sm" aria-label={`Undo ${name}`} onClick={() => tab.undoEdits([edit])}>Undo</ForgeButton>
                </li>
              );
            })}
          </ul>
          <div className="tuning-panel__do">
            <ForgeButton variant="primary" size="sm" onClick={() => void tab.writeEdits()}>Write to Scripts</ForgeButton>
            <ForgeButton size="sm" onClick={() => tab.undoEdits(edits)}>Undo All</ForgeButton>
          </div>
        </section>
      )}
      {files.length > 0 && (
        <section className="tuning-panel">
          <h3>Script Numbers</h3>
          {files.map(({ file, values }) => (
            <details key={file}>
              <summary>{file}.nss ({values.length})</summary>
              {values.map((value) => <ValueField key={`${value.name}-${value.token.line}`} tab={tab} value={value} />)}
            </details>
          ))}
        </section>
      )}
    </>
  );
}
