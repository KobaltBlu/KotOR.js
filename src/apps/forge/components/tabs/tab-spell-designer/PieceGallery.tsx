import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { onFindKey, PickList } from "@apps/forge/components/tabs/tab-spell-builder/PickList";
import { ForgeButton, ForgeInput, ForgeSelect } from "@apps/forge/components/ui";
import { matches, startsWords } from "@apps/forge/spell-builder/effectList";
import { loadPieces, PIECE_SOURCES, type Piece, type PieceSource } from "@apps/forge/spell-designer/pieces";
import { PIECE_TYPES, type PieceType } from "@apps/forge/spell-designer/pieceTypes";
import type { Picking, TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

const TYPES = Object.entries(PIECE_TYPES) as [PieceType, string][];
const SOURCES = Object.entries(PIECE_SOURCES) as [PieceSource, string][];

/** Every piece there is to add, in place of the list of layers. The one that is picked plays on the stage with the rest. */
export function PieceGallery({ tab, picking }: { tab: TabSpellDesignerState; picking: Picking }) {
  const id = useId();
  const { instead, at } = picking;
  const old = tab.layers.find(({ name }) => name === instead);
  const [pieces, setPieces] = useState<Piece[]>();
  const [progress, setProgress] = useState<{ read: number; of: number }>();
  const [problem, setProblem] = useState<string>();
  const [typed, setTyped] = useState("");
  const [type, setType] = useState<PieceType | "all">(old?.type ?? "all");
  const [source, setSource] = useState<PieceSource | "all">("all");
  const findRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const { starts, isListing } = tab;

  useEffect(() => { findRef.current?.focus(); }, []);

  useEffect(() => {
    if (isListing) return undefined;
    let isOpen = true;
    loadPieces(starts, (read, of) => {
      if (isOpen) setProgress({ read, of });
      return isOpen;
    }).then((found) => { if (isOpen) setPieces(found); }, (e: unknown) => {
      console.error("PieceGallery.loadPieces", e);
      if (isOpen) setProblem(`The pieces could not be read. ${e instanceof Error ? e.message : String(e)}`);
    });
    return () => { isOpen = false; };
  }, [starts, isListing]);

  const found = useMemo(() => {
    const all = pieces?.filter((piece) => (source === "all" || piece.source === source) && matches(typed, piece.name, piece.about, PIECE_TYPES[piece.type])) ?? [];
    // Those with a word that begins that way are meant before those that only have it somewhere, as "ion" is in "fragmentation".
    const isMeant = (piece: Piece): boolean => startsWords(typed, piece.name, PIECE_TYPES[piece.type]);
    return [...all.filter(isMeant), ...all.filter((piece) => !isMeant(piece))];
  }, [pieces, source, typed]);
  const counts = useMemo(() => found.reduce<Partial<Record<PieceType, number>>>((all, piece) => ({ ...all, [piece.type]: (all[piece.type] ?? 0) + 1 }), {}), [found]);
  const items = useMemo(() => (type === "all" ? found : found.filter((piece) => piece.type === type)), [found, type]);
  const picked = items.find(({ key }) => key === tab.tried);
  const add = (piece: Piece): void => void tab.addPiece(piece);
  const clear = (): void => {
    setTyped("");
    setType("all");
    setSource("all");
  };

  return (
    <div
      className="tab-spell-builder__browse piece-gallery" role="region" aria-label={old ? `Swap ${old.name}` : "Add a layer"}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        if (e.target === findRef.current && typed) setTyped("");
        else tab.closeGallery();
      }}
    >
      <div className="piece-gallery__top">
        <h2>{old ? `Swap ${old.name}` : "Add a Layer"}</h2>
        <p className="tab-spell-builder__note">
          {old ? "The new one keeps its place, time and settings." : tab.lasts ? "Pick one to see it with the rest." : `Pick one to see it with the rest. It begins at ${Number(at.toFixed(2))} s${at > 0 ? ", where the playhead is" : ""}.`}
        </p>
      </div>
      <div className="tab-spell-builder__find">
        <label htmlFor={`${id}-find`}>Find</label>
        <ForgeInput
          ref={findRef} id={`${id}-find`} type="search" value={typed} placeholder="Such as grenade or heal" onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => onFindKey(e, listRef.current, picked || !items.length ? undefined : () => tab.tryPiece(items[0]))}
        />
        <label htmlFor={`${id}-type`}>Type</label>
        <ForgeSelect id={`${id}-type`} value={type} onChange={(e) => setType(e.target.value as typeof type)}>
          <option value="all">All types ({found.length})</option>
          {TYPES.filter(([each]) => counts[each] || each === type).map(([each, name]) => <option key={each} value={each}>{name} ({counts[each] ?? 0})</option>)}
        </ForgeSelect>
        <label htmlFor={`${id}-source`}>From</label>
        <ForgeSelect id={`${id}-source`} value={source} onChange={(e) => setSource(e.target.value as typeof source)}>
          <option value="all">Everywhere</option>
          {SOURCES.map(([each, name]) => <option key={each} value={each}>{name}</option>)}
        </ForgeSelect>
      </div>
      {problem ? <p className="tab-spell-builder__none tab-spell-builder__warning" role="alert">{problem}</p>
        : !pieces ? <p className="tab-spell-builder__none" role="status">Taking the effects apart…{progress ? ` ${progress.read} of ${progress.of}` : ""}</p>
          : items.length ? (
            <PickList listRef={listRef} label="Pieces" items={items} keyOf={({ key }) => key} picked={tab.tried} onPick={(piece) => tab.tryPiece(piece)} onAdd={add}>
              {({ name, type: of, source: from, others, about, layer }) => (
                <>
                  <span className="spell-pick-list__name">{name}</span>
                  <span className="spell-pick-list__about">
                    {type === "all" && `${PIECE_TYPES[of]}. `}
                    {from === "forge" ? about : `${layer.parts.length} ${layer.parts.length === 1 ? "part" : "parts"}${others ? `, in ${others} more ${others === 1 ? "effect" : "effects"}` : ""}`}
                  </span>
                </>
              )}
            </PickList>
          ) : (
            <div className="tab-spell-builder__none" role="status">
              <p>No piece fits that.</p>
              <ForgeButton size="sm" onClick={clear}>Show All Pieces</ForgeButton>
            </div>
          )}
      <div className="part-list__out">
        <ForgeButton variant="primary" disabled={!picked} title="Enter, or a double click on it" onClick={() => picked && add(picked)}>{old ? "Swap" : "Add"}</ForgeButton>
        <ForgeButton title="Escape" onClick={() => tab.closeGallery()}>Cancel</ForgeButton>
      </div>
    </div>
  );
}
