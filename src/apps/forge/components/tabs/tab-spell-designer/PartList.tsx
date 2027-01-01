import React, { useEffect, useRef, useState } from "react";
import { ExportDialog } from "@apps/forge/components/tabs/tab-spell-designer/ExportDialog";
import { ForgeButton, ForgeDropdown } from "@apps/forge/components/ui";
import { PART_KINDS } from "@apps/forge/spell-designer/parts";
import { PRESETS } from "@apps/forge/spell-designer/presets";
import type { TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

/** Up and down go from part to part. */
function onArrow(e: React.KeyboardEvent<HTMLElement>): void {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
  const names = [...e.currentTarget.querySelectorAll<HTMLElement>(".part-list__name")];
  const at = names.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return;
  e.preventDefault();
  const next = e.key === "Home" ? 0 : e.key === "End" ? names.length - 1 : at + (e.key === "ArrowDown" ? 1 : -1);
  names[Math.min(names.length - 1, Math.max(0, next))].focus();
  names[Math.min(names.length - 1, Math.max(0, next))].click();
}

/** The parts of the effect, to pick one and to see what each adds. */
export function PartList({ tab }: { tab: TabSpellDesignerState }) {
  const { parts, part } = tab;
  const listRef = useRef<HTMLUListElement>(null);
  const [isExporting, setExporting] = useState(false);
  const silent = parts.filter(({ node }) => tab.isSilent(node.name)).length;

  // A part that was just added can be past the end of what is seen.
  useEffect(() => {
    listRef.current?.querySelector(".is-picked")?.scrollIntoView({ block: "nearest" });
  }, [part?.node.uuid]);

  // The keys go along from a part to its copy. Deleting takes what had them off the page.
  const count = parts.length;
  const before = useRef(count);
  useEffect(() => {
    const { activeElement } = document;
    const isOnOther = count > before.current && listRef.current?.contains(activeElement) && activeElement?.matches(".part-list__name");
    if (isOnOther || (count < before.current && activeElement === document.body)) listRef.current?.querySelector<HTMLElement>(".is-picked .part-list__name")?.focus();
    before.current = count;
  }, [count]);

  return (
    <div className="tab-spell-builder__browse part-list" role="region" aria-label="Parts">
      <div className="part-list__do">
        <ForgeDropdown>
          <ForgeDropdown.Toggle title={part?.kind === "point" ? `Goes under ${part.node.name}` : undefined}>Add Part</ForgeDropdown.Toggle>
          <ForgeDropdown.Menu className="part-list__presets">
            {part?.kind === "point" && <ForgeDropdown.ItemText>Goes under {part.node.name}, and moves with it</ForgeDropdown.ItemText>}
            {PRESETS.map(({ name, presets }) => (
              <React.Fragment key={name}>
                <ForgeDropdown.Header>{name}</ForgeDropdown.Header>
                {presets.map((preset) => (
                  <ForgeDropdown.Item key={preset.name} onClick={() => void tab.addPreset(preset)}>
                    <span className="part-list__preset">{preset.name}</span><span className="part-list__about">{preset.about}</span>
                  </ForgeDropdown.Item>
                ))}
              </React.Fragment>
            ))}
          </ForgeDropdown.Menu>
        </ForgeDropdown>
        <ForgeButton disabled={!part} title="Ctrl+D" onClick={() => part && tab.duplicatePart(part)}>Duplicate</ForgeButton>
        <ForgeButton disabled={!part} title="Delete key" onClick={() => part && tab.deletePart(part)}>Delete</ForgeButton>
      </div>
      <ul ref={listRef} className={parts.length ? "part-list__all" : undefined} onKeyDown={onArrow}>
        <li className={`part-list__row${part ? "" : " is-picked"}`}>
          <button type="button" className="part-list__name" aria-current={!part} onClick={() => tab.select(undefined)}>
            <span>Whole effect</span>
            <span className="part-list__kind">{parts.length} {parts.length === 1 ? "part" : "parts"}</span>
          </button>
        </li>
        {parts.map(({ node, kind, depth }) => {
          const isPicked = part?.node === node;
          // One that shows nothing has nothing to mute.
          const isSeen = kind !== "point" && kind !== "end" && kind !== "other";
          return (
            <li key={node.uuid} className={`part-list__row${isPicked ? " is-picked" : ""}${isSeen && tab.isSilent(node.name) ? " is-silent" : ""}`}>
              <button type="button" className="part-list__name" style={{ paddingLeft: 10 + depth * 14 }} aria-current={isPicked} onClick={() => tab.select(node.name)}>
                <span>{node.name}</span>
                <span className="part-list__kind">{PART_KINDS[kind]}</span>
              </button>
              {isSeen && (
                <>
                  <button type="button" className="part-list__toggle" aria-pressed={tab.isMuted(node.name)} aria-label={`Mute ${node.name}`} title="Mute" onClick={() => tab.toggleMuted(node.name)}>M</button>
                  <button type="button" className="part-list__toggle" aria-pressed={tab.isSoloed(node.name)} aria-label={`Solo ${node.name}`} title="Solo: show only this and others with S on" onClick={() => tab.toggleSoloed(node.name)}>S</button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {!parts.length && <p className="tab-spell-builder__none">There is nothing to see yet. Add a part above to begin.</p>}
      {silent > 0 && (
        <div className="part-list__silent" role="status">
          <span>Muted parts are hidden only here. They stay in the effect when you save.</span>
          <ForgeButton size="sm" onClick={() => tab.showAll()}>Show All</ForgeButton>
        </div>
      )}
      <div className="part-list__out">
        <ForgeButton disabled={!parts.length || tab.isLeaving} title="Save it, and pick it in the Spell Builder" onClick={() => void tab.useInSpell()}>Use in a Spell</ForgeButton>
        <ForgeButton disabled={!parts.length} title="Check it, and put it into the game's Override folder" onClick={() => setExporting(true)}>Export...</ForgeButton>
      </div>
      {isExporting && <ExportDialog tab={tab} onHide={() => setExporting(false)} />}
    </div>
  );
}
