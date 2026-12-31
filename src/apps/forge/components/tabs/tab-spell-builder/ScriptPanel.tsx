import React, { useId } from "react";
import { ForgeButton, ForgeInput } from "@apps/forge/components/ui";
import { CopyButton } from "@apps/forge/components/tabs/tab-spell-builder/PickDetails";
import { scriptNameOf, scriptNameProblem } from "@apps/forge/spell-builder/spell";
import type { TabSpellBuilderState } from "@apps/forge/states/tabs/TabSpellBuilderState";

/** The spell as the script it is exported to. */
export function ScriptPanel({ tab }: { tab: TabSpellBuilderState }) {
  const id = useId();
  const { spell, script } = tab;
  const fileName = scriptNameOf(spell);
  const problem = scriptNameProblem(fileName);
  const muted = spell.layers.filter((layer) => layer.muted).length;
  const isEmpty = muted === spell.layers.length;

  return (
    <>
      <div className="tab-spell-builder__field">
        <label htmlFor={`${id}-name`}>Spell name</label>
        <ForgeInput id={`${id}-name`} value={spell.name} onChange={(e) => tab.setName(e.target.value)} />
      </div>
      <div className="tab-spell-builder__field">
        <label htmlFor={`${id}-file`}>Script name</label>
        <ForgeInput
          id={`${id}-file`} value={fileName} maxLength={16} spellCheck={false}
          aria-invalid={!!problem} aria-describedby={problem ? `${id}-problem` : undefined}
          onChange={(e) => tab.setScriptName(e.target.value)}
        />
      </div>
      {problem && <p id={`${id}-problem`} className="tab-spell-builder__warning">{problem}</p>}
      <div className="tab-spell-builder__buttons">
        <ForgeButton variant="primary" disabled={isEmpty || !!problem} onClick={() => void tab.exportScript()}>Export Script</ForgeButton>
        <CopyButton text={script} what="Script" />
      </div>
      {muted > 0 && <p className="tab-spell-builder__note">{muted === 1 ? "One muted layer is" : `${muted} muted layers are`} left out.</p>}
      {isEmpty
        ? <p className="tab-spell-builder__note">The script is written here as you add layers to the spell.</p>
        : <pre className="is-script" tabIndex={0} aria-label="Script"><code>{script}</code></pre>}
    </>
  );
}
