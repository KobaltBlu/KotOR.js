import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { onFindKey, PickList } from "@apps/forge/components/tabs/tab-spell-builder/PickList";
import { ForgeButton, ForgeInput, ForgeSelect } from "@apps/forge/components/ui";
import { notifyError } from "@apps/forge/messages/ForgeMessages";
import { matches, startsWords } from "@apps/forge/spell-builder/effectList";
import { isBending } from "@apps/forge/spell-designer/parts";
import { asListed, loadPieces, movePiece, PIECE_SOURCES, templatePieces, type Piece, type PieceSource } from "@apps/forge/spell-designer/pieces";
import { pictureOf } from "@apps/forge/spell-designer/piecePictures";
import { PIECE_TYPES, type PieceType } from "@apps/forge/spell-designer/pieceTypes";
import { listTemplates, TEMPLATE_GAMES, type KeptTemplate } from "@apps/forge/spell-designer/templates";
import { missingFor } from "@apps/forge/spell-designer/useTemplate";
import { ImportTemplate, TemplateTools } from "@apps/forge/components/tabs/tab-spell-designer/TemplateTools";
import type { Picking, TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

const TYPES = Object.entries(PIECE_TYPES) as [PieceType, string][];
const SOURCES = Object.entries(PIECE_SOURCES) as [PieceSource, string][];

const READY = "ready";
const TILES = { least: 116, under: 42 };

/** What a piece looks like, which is taken once it is in view. */
function PiecePicture({ piece }: { piece: Piece }) {
  const [url, setUrl] = useState<string | null>();
  useEffect(() => {
    let isShown = true;
    setUrl(undefined);
    void pictureOf(piece, () => isShown).then((found) => { if (isShown) setUrl(found ?? null); });
    return () => { isShown = false; };
  }, [piece]);
  return <span className="piece-gallery__picture" aria-hidden="true">{url ? <img src={url} alt="" draggable={false} /> : url === null ? "No picture" : ""}</span>;
}

/** Why a piece won't look in this effect as it does by itself. */
function clashOf({ type }: Piece, { odysseyModel, layers }: TabSpellDesignerState, instead?: string): string | undefined {
  const others = layers.filter(({ name }) => name !== instead);
  if (type === "bend") return others.some((each) => each.type !== "bend") && !isBending(odysseyModel) ? "Bend only works in an effect with nothing else in it. Make one for it, and have a spell play both." : undefined;
  return others.length && isBending(odysseyModel) ? "All of this effect bends what is behind it, and this would too. Make another effect for it, and have a spell play both." : undefined;
}

/** Every piece there is to add, in place of the list of layers. The one that is picked plays on the stage with the rest. */
export function PieceGallery({ tab, picking }: { tab: TabSpellDesignerState; picking: Picking }) {
  const id = useId();
  const { instead, at } = picking;
  const old = tab.layers.find(({ name }) => name === instead);
  const [others, setOthers] = useState<Piece[]>();
  const [mine, setMine] = useState<Piece[]>([]);
  const [progress, setProgress] = useState<{ read: number; of: number }>();
  const [problem, setProblem] = useState<string>();
  const [typed, setTyped] = useState("");
  const [type, setType] = useState<PieceType | "all" | typeof READY>(old?.type ?? "all");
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
    }).then((found) => { if (isOpen) setOthers(asListed(found)); }, (e: unknown) => {
      console.error("PieceGallery.loadPieces", e);
      if (isOpen) setProblem(`The pieces could not be read. ${e instanceof Error ? e.message : String(e)}`);
    });
    return () => { isOpen = false; };
  }, [starts, isListing]);

  const loadMine = useCallback(async (): Promise<Piece[]> => {
    try {
      const kept = templatePieces(await listTemplates());
      setMine(kept);
      return kept;
    } catch (e) {
      console.error("PieceGallery.loadMine", e);
      notifyError(`Your templates could not be read. ${e instanceof Error ? e.message : String(e)}`);
      return [];
    }
  }, []);
  useEffect(() => { void loadMine(); }, [loadMine]);

  // Templates do not have to wait for the effects to be taken apart.
  const pieces = useMemo(() => (others || source === "mine" ? [...mine, ...(others ?? [])] : undefined), [mine, others, source]);
  const found = useMemo(() => {
    const all = pieces?.filter((piece) => (source === "all" || piece.source === source) && matches(typed, piece.name, piece.about, piece.group ?? "", PIECE_TYPES[piece.type])) ?? [];
    // Those with a word that begins that way are meant before those that only have it somewhere, as "ion" is in "fragmentation".
    const isMeant = (piece: Piece): boolean => startsWords(typed, piece.name, PIECE_TYPES[piece.type]);
    return [...all.filter(isMeant), ...all.filter((piece) => !isMeant(piece))];
  }, [pieces, source, typed]);
  const counts = useMemo(() => found.reduce<Partial<Record<PieceType, number>>>((all, { type: of, group }) => (group ? all : { ...all, [of]: (all[of] ?? 0) + 1 }), {}), [found]);
  const items = useMemo(() => (type === "all" ? found : type === READY ? found.filter(({ group }) => group) : found.filter((piece) => piece.type === type && !piece.group)), [found, type]);
  const picked = items.find(({ key }) => key === tab.tried);
  const add = (piece: Piece): void => void tab.addPiece(piece);
  const clash = picked && clashOf(picked, tab, instead);
  const missing = useMemo(() => (picked?.template ? missingFor(picked.template) : []), [picked]);
  const ready = found.filter(({ group }) => group).length;
  const list = (piece: Piece, to: PieceType): void => {
    movePiece(piece, to);
    setOthers((all) => all && asListed(all));
    // It goes on being picked where it is now.
    if (type !== "all") setType(to);
  };
  /** Show a template that is new here or has another name. */
  const showMine = async ({ id: kept }: KeptTemplate): Promise<void> => {
    const shown = (await loadMine()).find(({ template }) => template?.id === kept);
    setTyped("");
    setType("all");
    setSource("mine");
    if (shown) tab.tryPiece(shown);
  };
  const forget = async (): Promise<void> => {
    tab.stopTrying();
    await loadMine();
    listRef.current?.focus();
  };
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
          {(ready > 0 || type === READY) && <option value={READY}>Ready-made ({ready})</option>}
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
            <PickList tiles={TILES} listRef={listRef} label="Pieces" items={items} keyOf={({ key }) => key} picked={tab.tried} onPick={(piece) => tab.tryPiece(piece)} onAdd={add}>
              {(piece) => (
                <>
                  <PiecePicture piece={piece} />
                  <span className="spell-pick-list__name" title={piece.name}>{piece.name}</span>
                  <span className="spell-pick-list__about">{piece.group ?? PIECE_TYPES[piece.type]}</span>
                </>
              )}
            </PickList>
          ) : (
            <div className="tab-spell-builder__none" role="status">
              <p>{source === "mine" && !mine.length ? "You have no templates yet. Select a layer of an effect and use Save as Template, or import one that someone gave you." : "No piece fits that."}</p>
              <ForgeButton size="sm" onClick={clear}>Show All Pieces</ForgeButton>
            </div>
          )}
      {picked && (
        <>
          <p className="piece-gallery__say">
            {picked.template ? `A ${PIECE_TYPES[picked.type].toLowerCase()} layer, made for ${TEMPLATE_GAMES[picked.template.game]}.` : picked.source === "forge" ? `${picked.about}.` : `${picked.layer.parts.length} ${picked.layer.parts.length === 1 ? "part" : "parts"}${picked.others ? `, in ${picked.others} more ${picked.others === 1 ? "effect" : "effects"}` : ""}.`}
          </p>
          {clash && <p className="piece-gallery__say tab-spell-builder__warning" role="status">{clash}</p>}
          {missing.length > 0 && <p className="piece-gallery__say tab-spell-builder__warning" role="status">{`This game does not have ${missing.join(", ")}, so some of it will not show.`}</p>}
          {picked.template && <TemplateTools template={picked.template} onRenamed={showMine} onDeleted={forget} />}
          {!picked.group && !picked.template && (
            <div className="piece-gallery__listed">
              <label htmlFor={`${id}-listed`}>Listed as</label>
              <ForgeSelect id={`${id}-listed`} value={picked.type} onChange={(e) => list(picked, e.target.value as PieceType)}>
                {TYPES.map(([each, name]) => <option key={each} value={each}>{name}</option>)}
              </ForgeSelect>
              <ForgeButton size="sm" disabled={!picked.ownType || picked.ownType === picked.type} aria-label="Reset listed as" title="Where it was" onClick={() => list(picked, picked.ownType!)}>Reset</ForgeButton>
            </div>
          )}
        </>
      )}
      <div className="part-list__out">
        <ForgeButton variant="primary" disabled={!picked} title="Enter, or a double click on it" onClick={() => picked && add(picked)}>{old ? "Swap" : "Add"}</ForgeButton>
        <ForgeButton title="Escape" onClick={() => tab.closeGallery()}>Cancel</ForgeButton>
        <ImportTemplate onImported={showMine} />
      </div>
    </div>
  );
}
