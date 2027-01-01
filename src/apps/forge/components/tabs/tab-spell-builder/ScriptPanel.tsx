import React, { useId, useState } from "react";
import { ForgeButton, ForgeInput } from "@apps/forge/components/ui";
import { SpellExportDialog } from "@apps/forge/components/tabs/tab-spell-builder/SpellExportDialog";
import { PowerDialog } from "@apps/forge/components/tabs/tab-combat-sim/PowerDialog";
import { CopyButton } from "@apps/forge/components/tabs/tab-spell-builder/PickDetails";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { scriptNameOf, scriptNameProblem } from "@apps/forge/spell-builder/spell";
import type { SpellPower } from "@apps/forge/spell-builder/spellPower";
import type { TabSpellBuilderState } from "@apps/forge/states/tabs/TabSpellBuilderState";
import "@/apps/forge/components/tabs/tab-combat-sim/TabCombatSim.scss";

/** The spell as the script it is exported to. */
export function ScriptPanel({ tab }: { tab: TabSpellBuilderState }) {
  const id = useId();
  const [form, setForm] = useState<SpellPower>();
  /** Whether what is exported is a power, while it is asked where to. */
  const [exporting, setExporting] = useState<{ isPower: boolean }>();
  const { spell, script, power } = tab;
  const fileName = scriptNameOf(spell);
  const problem = scriptNameProblem(fileName);
  const muted = spell.layers.filter((layer) => layer.muted).length;
  const isEmpty = muted === spell.layers.length;
  const hasProject = ProjectFileSystem.hasRoot();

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
        <ForgeButton disabled={isEmpty || !!problem || !hasProject} onClick={() => void tab.findPower().then(setForm)}>Export Force Power</ForgeButton>
        <ForgeButton disabled={isEmpty || !!problem || !hasProject} title="Put it and all it needs into the game's Override folder" onClick={() => void tab.findPower().then((found) => found && setExporting({ isPower: found.row !== undefined }))}>Export to Game...</ForgeButton>
        <CopyButton text={script} what="Script" />
      </div>
      {!hasProject && <p className="tab-spell-builder__note">A Force power is kept in a project, and goes from there to the game. Open one first.</p>}
      {power && (
        <div className="tab-spell-builder__exported" role="status">
          <p>Force power {power.row} is in the project. Use Export to Game to put it into the normal game.</p>
          <ForgeButton size="sm" onClick={() => void tab.tryInFight()}>Try in a Fight</ForgeButton>
        </div>
      )}
      {muted > 0 && <p className="tab-spell-builder__note">{muted === 1 ? "One muted layer is" : `${muted} muted layers are`} left out.</p>}
      {isEmpty
        ? <p className="tab-spell-builder__note">The script is written here as you add layers to the spell.</p>
        : <pre className="is-script" tabIndex={0} aria-label="Script"><code>{script}</code></pre>}
      {exporting && <SpellExportDialog tab={tab} isPower={exporting.isPower} onHide={() => setExporting(undefined)} />}
      {form && (
        <PowerDialog
          {...form}
          title={form.row === undefined ? "New Force power" : `Force power ${form.row}`}
          wording={form}
          script={fileName}
          saveLabel="Export to Project"
          onSave={(change) => tab.exportPower(change)}
          onHide={() => setForm(undefined)}
        />
      )}
    </>
  );
}
