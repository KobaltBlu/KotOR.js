import React, { useEffect, useMemo, useRef, useState } from "react";
import type { AssetIndexEntry } from "@apps/forge/module-editor/assets/AssetIndexTypes";
import type { TabModuleEditorState } from "@apps/forge/states/tabs/TabModuleEditorState";
import { GameObjectType, TabModuleEditorControlMode } from "@apps/forge/states/tabs/TabModuleEditorTypes";
import { BlueprintBrowserThumbnail } from "@apps/forge/components/modal/BlueprintBrowserThumbnail";
import type { BlueprintType } from "@apps/forge/states/modal/ModalBlueprintBrowserState";
import { useContextMenu } from "@apps/forge/components/common/ContextMenu";
import { isBlueprintExt } from "@apps/forge/module-editor/blueprints/blueprintClone";

export interface ModuleAssetBrowserPanelProps {
  tab: TabModuleEditorState;
}

const PLACEABLE_EXTS = ["utc", "utd", "ute", "uti", "utm", "utp", "uts", "utt", "utw"];

function gameObjectTypeForExt(ext: string): GameObjectType | undefined {
  switch (ext) {
    case "utc": return GameObjectType.CREATURE;
    case "utd": return GameObjectType.DOOR;
    case "ute": return GameObjectType.ENCOUNTER;
    case "uti": return GameObjectType.ITEM;
    case "utm": return GameObjectType.STORE;
    case "utp": return GameObjectType.PLACEABLE;
    case "uts": return GameObjectType.SOUND;
    case "utt": return GameObjectType.TRIGGER;
    case "utw": return GameObjectType.WAYPOINT;
    default: return undefined;
  }
}

/** Rows listed at once; a search narrows the rest. */
const MAX_LISTED = 200;

export const ModuleAssetBrowserPanel: React.FC<ModuleAssetBrowserPanelProps> = ({ tab }) => {
  const [query, setQuery] = useState("");
  const [ext, setExt] = useState<string>("");
  const [entries, setEntries] = useState<AssetIndexEntry[]>(tab.assetIndex.getSnapshot().entries);
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);

  // A new search or type starts at the top of its results.
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [query, ext]);

  useEffect(() => {
    const refresh = () => setEntries(tab.assetIndex.getSnapshot().entries);
    tab.assetIndex.addEventListener("onIndexRebuilt", refresh);
    return () => {
      tab.assetIndex.removeEventListener("onIndexRebuilt", refresh);
    };
  }, [tab]);

  // Follow the tool, so the blueprint being placed stays highlighted.
  const [, setToolTick] = useState(0);
  useEffect(() => {
    const update = () => setToolTick((n) => n + 1);
    tab.addEventListener("onControlModeChange", update);
    return () => tab.removeEventListener("onControlModeChange", update);
  }, [tab]);
  const placing = tab.controlMode === TabModuleEditorControlMode.ADD_GAME_OBJECT;
  const isArmed = (entry: AssetIndexEntry) =>
    placing
      && !!tab.selectedBlueprintResRef
      && entry.resref.toLowerCase() === tab.selectedBlueprintResRef.toLowerCase()
      && gameObjectTypeForExt(entry.extension) === tab.selectedGameObjectType;

  const filtered = useMemo(() => {
    return tab.assetIndex.search(query, ext ? [ext] : PLACEABLE_EXTS);
  }, [tab, query, ext, entries]);

  const onRefresh = () => {
    setBusy(true);
    void tab.assetIndex.rebuild().finally(() => setBusy(false));
  };

  const onDragStart = (event: React.DragEvent, entry: AssetIndexEntry) => {
    event.dataTransfer.setData("application/x-forge-asset", JSON.stringify({
      resref: entry.resref,
      extension: entry.extension,
      origin: entry.origin,
    }));
    event.dataTransfer.effectAllowed = "copy";
    const type = gameObjectTypeForExt(entry.extension);
    if (type) tab.beginAssetDrag(type, entry.resref);
  };

  // Dropped outside the viewport, or cancelled with Esc: nothing to place.
  const onDragEnd = () => tab.cancelAssetDrag();

  const { showContextMenu, ContextMenuComponent } = useContextMenu();
  const onContextMenu = (event: React.MouseEvent, entry: AssetIndexEntry) => {
    const ext = entry.extension;
    if (!isBlueprintExt(ext)) return;
    event.preventDefault();
    showContextMenu(event.clientX, event.clientY, [
      { id: "asset-place", label: "Place", onClick: () => onPlace(entry) },
      { id: "asset-edit", label: "Edit Blueprint", onClick: () => { void tab.editBlueprintByName(entry.resref, ext); } },
      { id: "asset-clone", label: "Clone…", onClick: () => { void tab.cloneBlueprintToPlace(entry.resref, ext); } },
    ]);
  };

  const onPlace = (entry: AssetIndexEntry) => {
    const type = gameObjectTypeForExt(entry.extension);
    if (!type) return;
    tab.setGameObjectControlOptions(type, entry.resref, tab.getResourceTypeForGameObjectType(type));
    tab.assetIndex.touchRecent(entry.resref);
  };

  return (
    <div className="module-asset-browser" role="region" aria-label="Asset browser">
      <div className="module-asset-browser__header">
        <strong>Assets</strong>
        <button type="button" className="forge-btn forge-btn--sm" disabled={busy} onClick={onRefresh}>
          {busy ? "Indexing…" : "Refresh"}
        </button>
      </div>
      <div className="module-asset-browser__filters">
        <input
          className="forge-input"
          placeholder="Search ResRefs…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search assets"
        />
        <select
          className="forge-input"
          value={ext}
          onChange={(e) => setExt(e.target.value)}
          aria-label="Filter by type"
        >
          <option value="">All blueprints</option>
          {PLACEABLE_EXTS.map((item) => (
            <option key={item} value={item}>{item.toUpperCase()}</option>
          ))}
        </select>
      </div>
      <ul ref={listRef} className="module-asset-browser__list">
        {filtered.slice(0, MAX_LISTED).map((entry) => (
          <li key={`${entry.origin}:${entry.extension}:${entry.resref}`}>
            <button
              type="button"
              className={`module-asset-browser__item${isArmed(entry) ? " module-asset-browser__item--armed" : ""}`}
              aria-pressed={isArmed(entry)}
              draggable
              onDragStart={(e) => onDragStart(e, entry)}
              onDragEnd={onDragEnd}
              // While placing, one click switches blueprint, like a palette.
              onClick={() => { if (placing) onPlace(entry); }}
              onDoubleClick={() => onPlace(entry)}
              onContextMenu={(e) => onContextMenu(e, entry)}
              title={`${entry.resref}.${entry.extension} (${entry.origin}) — drag into the scene or double-click to place${placing ? "; click to switch to it" : ""}; right-click to edit or clone`}
            >
              <BlueprintBrowserThumbnail
                type={entry.extension as BlueprintType}
                item={{ resref: entry.resref, localizedName: entry.localizedName ?? "", source: entry.origin === "key" ? "game" : entry.origin, path: entry.path }}
                size={40}
              />
              <span className="module-asset-browser__names">
                <span className="module-asset-browser__resref">{entry.resref}</span>
                <span className="module-asset-browser__ext">{entry.localizedName ? `${entry.extension} · ${entry.localizedName}` : entry.extension}</span>
              </span>
              <span className={`module-asset-browser__origin module-asset-browser__origin--${entry.origin}`}>
                {entry.origin}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {filtered.length > MAX_LISTED ? (
        <div className="module-asset-browser__more">
          Showing {MAX_LISTED} of {filtered.length}. Search to narrow the list.
        </div>
      ) : null}
      {ContextMenuComponent}
      {filtered.length === 0 ? (
        <div className="module-asset-browser__empty">No matching assets. Refresh after opening a project.</div>
      ) : null}
    </div>
  );
};
