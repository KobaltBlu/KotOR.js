import React, { useEffect, useRef } from "react";
import { useRowDrag } from "@apps/forge/components/tabs/tab-spell-designer/dragging";
import { EffectOut } from "@apps/forge/components/tabs/tab-spell-designer/EffectOut";
import { ProblemCount } from "@apps/forge/components/tabs/tab-spell-designer/EffectProblems";
import { ForgeButton, ForgeDropdown } from "@apps/forge/components/ui";
import { PART_KINDS } from "@apps/forge/spell-designer/parts";
import { PRESETS } from "@apps/forge/spell-designer/presets";
import type { TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

/** Up and down go from one to the next. */
export function onArrow(e: React.KeyboardEvent<HTMLElement>): void {
  if (e.altKey || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
  const names = [...e.currentTarget.querySelectorAll<HTMLElement>(".part-list__name")];
  const at = names.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return;
  e.preventDefault();
  const next = e.key === "Home" ? 0 : e.key === "End" ? names.length - 1 : at + (e.key === "ArrowDown" ? 1 : -1);
  names[Math.min(names.length - 1, Math.max(0, next))].focus();
  names[Math.min(names.length - 1, Math.max(0, next))].click();
}

/** The parts of a layer or of the whole effect, to pick one and to see what each adds. */
export function PartList({ tab }: { tab: TabSpellDesignerState }) {
  const { shownParts: parts, part, layer } = tab;
  const listRef = useRef<HTMLUListElement>(null);
  const silent = parts.filter(({ node }) => tab.isSilent(node.name)).length;

  // A part that was just added can be past the end of what is seen.
  useEffect(() => {
    listRef.current?.querySelector(".is-picked")?.scrollIntoView({ block: "nearest" });
  }, [part?.node.uuid]);

  // The keys go along from a part to its copy. Deleting takes what had them off the page.
  // A part goes beside the row it is let go over, under the same parent.
  const put = (from: number, before: number): void => {
    const { node } = parts[from];
    const next = parts[before]?.node;
    const parent = next ? next.parent : parts[0].kind === "point" && layer?.isGrouped ? parts[0].node : tab.odysseyModel.rootNode;
    if (parent && (next !== parts[0].node || !layer?.isGrouped)) tab.movePart(parts[from], parent, next && node !== next ? parent.children.indexOf(next) : undefined);
  };
  const [drag, press] = useRowDrag(listRef, ".part-list__row:not(.is-whole)", put);
  const nudge = (e: React.KeyboardEvent, from: number): void => {
    const way = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    const { parent } = parts[from].node;
    if (!e.altKey || !way || !parent) return;
    e.preventDefault();
    const at = parent.children.indexOf(parts[from].node);
    if (parent.children[at + way]) tab.movePart(parts[from], parent, at + way + (way > 0 ? 1 : 0));
  };
  const isHolder = (index: number): boolean => index === 0 && !!layer?.isGrouped;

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
      <div className="part-list__back">
        <ForgeButton onClick={() => tab.closeParts()} title="Escape">Back to Layers</ForgeButton>
        <h2>{layer ? `Parts of ${layer.name}` : "All Parts"}</h2>
      </div>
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
        <li className={`part-list__row is-whole${part ? "" : " is-picked"}`}>
          <button type="button" className="part-list__name" aria-current={!part} onClick={() => tab.select(undefined)}>
            <span>{layer ? "Whole layer" : "Whole effect"}</span>
            <span className="part-list__kind">{parts.length} {parts.length === 1 ? "part" : "parts"}</span>
          </button>
        </li>
        {parts.map(({ node, kind, depth }, i) => {
          const isPicked = part?.node === node;
          // One that shows nothing has nothing to mute.
          const isSeen = kind !== "point" && kind !== "end" && kind !== "other";
          return (
            <li key={node.uuid} className={`part-list__row${drag?.before === i ? " is-before" : ""}${drag && drag.before === parts.length && i === parts.length - 1 ? " is-after" : ""}${drag?.from === i ? " is-dragged" : ""}${isPicked ? " is-picked" : ""}${isSeen && tab.isSilent(node.name) ? " is-silent" : ""}`}>
              {!isHolder(i) && <span className="part-list__grip" title="Drag to put it elsewhere. Alt with the up and down arrows does too" aria-hidden="true" onPointerDown={(e) => press(e, i)} />}
              <button
                type="button" className="part-list__name" style={{ paddingLeft: (isHolder(i) ? 10 : 2) + (depth - parts[0].depth) * 14 }} aria-current={isPicked} aria-keyshortcuts={isHolder(i) ? undefined : "Alt+ArrowUp Alt+ArrowDown"}
                onClick={() => tab.select(node.name)} onKeyDown={isHolder(i) ? undefined : (e) => nudge(e, i)}
              >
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
      <ProblemCount tab={tab} />
      <EffectOut tab={tab} />
    </div>
  );
}
