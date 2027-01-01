import React, { useEffect, useRef } from "react";
import { useRowDrag } from "@apps/forge/components/tabs/tab-spell-designer/dragging";
import { EffectOut } from "@apps/forge/components/tabs/tab-spell-designer/EffectOut";
import { onArrow } from "@apps/forge/components/tabs/tab-spell-designer/PartList";
import { ProblemCount } from "@apps/forge/components/tabs/tab-spell-designer/EffectProblems";
import { ForgeButton } from "@apps/forge/components/ui";
import { PIECE_TYPES } from "@apps/forge/spell-designer/pieceTypes";
import type { TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

/** The layers of the effect, to add one, to pick one and to see what each adds. */
export function LayerList({ tab }: { tab: TabSpellDesignerState }) {
  const { layers, selectedLayer } = tab;
  const listRef = useRef<HTMLUListElement>(null);
  const silent = layers.some((layer) => tab.isLayerIn("silent", layer));

  useEffect(() => {
    listRef.current?.querySelector(".is-picked")?.scrollIntoView({ block: "nearest" });
  }, [selectedLayer]);

  // The keys go along to what is selected, and stay in the list when what had them is gone, as the gallery is when it closes.
  const count = layers.length;
  const before = useRef<number>(undefined);
  useEffect(() => {
    const { activeElement } = document;
    const isOnOther = listRef.current?.contains(activeElement) && !!activeElement?.matches(".part-list__row:not(.is-picked) .part-list__name");
    if (isOnOther || (count !== before.current && activeElement === document.body)) listRef.current?.querySelector<HTMLElement>(".is-picked .part-list__name")?.focus();
    before.current = count;
  }, [count, selectedLayer]);

  const put = (from: number, before: number): void => tab.moveLayer(layers[from].name, before > from ? before - 1 : before);
  const [drag, press] = useRowDrag(listRef, ".part-list__row:not(.is-whole)", put);

  return (
    <div className="tab-spell-builder__browse part-list" role="region" aria-label="Layers">
      <div className="part-list__do">
        <ForgeButton variant="primary" onClick={() => tab.openGallery()}>Add Layer</ForgeButton>
        <ForgeButton disabled={!selectedLayer} title="Ctrl+D" onClick={() => tab.duplicateSelected()}>Duplicate</ForgeButton>
        <ForgeButton disabled={!selectedLayer} title="Delete key" onClick={() => tab.removeSelected()}>Delete</ForgeButton>
      </div>
      <ul ref={listRef} className={count ? "part-list__all" : undefined} onKeyDown={onArrow}>
        <li className={`part-list__row is-whole${selectedLayer ? "" : " is-picked"}`}>
          <button type="button" className="part-list__name" aria-current={!selectedLayer} onClick={() => tab.selectLayer(undefined)}>
            <span>Whole effect</span>
            <span className="part-list__kind">{count} {count === 1 ? "layer" : "layers"}</span>
          </button>
        </li>
        {layers.map((layer, i) => {
          const { name, type } = layer;
          const isPicked = name === selectedLayer;
          const isMuted = tab.isLayerIn("muted", layer);
          const isSoloed = tab.isLayerIn("soloed", layer);
          const marks = [drag?.before === i && "is-before", drag?.before === count && i === count - 1 && "is-after", drag?.from === i && "is-dragged", isPicked && "is-picked", tab.isLayerIn("silent", layer) && "is-silent"];
          return (
            <li key={name} className={["part-list__row", ...marks].filter(Boolean).join(" ")}>
              <span className="part-list__grip" title="Drag to change what is drawn over what. Alt with the up and down arrows does too" aria-hidden="true" onPointerDown={(e) => press(e, i)} />
              <button
                type="button" className="part-list__name" aria-current={isPicked} aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown" title="Double-click for its parts"
                onClick={() => tab.selectLayer(name)} onDoubleClick={() => tab.openParts(name)}
                onKeyDown={(e) => {
                  const way = { ArrowUp: -1, ArrowDown: 1 }[e.key];
                  if (!e.altKey || !way) return;
                  e.preventDefault();
                  tab.moveLayer(name, i + way);
                }}
              >
                <span>{name}</span>
                {!name.startsWith(PIECE_TYPES[type]) && <span className="part-list__kind">{PIECE_TYPES[type]}</span>}
              </button>
              <button type="button" className="part-list__toggle" aria-pressed={isMuted} aria-label={`Mute ${name}`} title="Mute" onClick={() => tab.toggleLayer("muted", layer)}>M</button>
              <button type="button" className="part-list__toggle" aria-pressed={isSoloed} aria-label={`Solo ${name}`} title="Solo: show only this and others with S on" onClick={() => tab.toggleLayer("soloed", layer)}>S</button>
            </li>
          );
        })}
      </ul>
      {!count && <p className="tab-spell-builder__none">There is nothing to see yet. Add a layer above to begin.</p>}
      {silent && (
        <div className="part-list__silent" role="status">
          <span>Muted layers are hidden only here. They stay in the effect when you save.</span>
          <ForgeButton size="sm" onClick={() => tab.showAll()}>Show All</ForgeButton>
        </div>
      )}
      <ProblemCount tab={tab} />
      <EffectOut tab={tab} />
    </div>
  );
}
