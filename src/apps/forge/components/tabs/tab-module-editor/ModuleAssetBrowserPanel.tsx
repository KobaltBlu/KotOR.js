import React, { useEffect, useMemo, useRef, useState } from "react";
import type { AssetIndexEntry, AssetOrigin } from "@apps/forge/module-editor/assets/AssetIndexTypes";
import { assetKey } from "@apps/forge/module-editor/assets/AssetIndexService";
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

const TYPE_LABELS: Record<string, string> = {
  utc: "Creatures",
  utd: "Doors",
  ute: "Encounters",
  uti: "Items",
  utm: "Stores",
  utp: "Placeables",
  uts: "Sounds",
  utt: "Triggers",
  utw: "Waypoints",
};

/** The same names the blueprint browser uses for where a blueprint comes from. */
const ORIGIN_LABELS: Record<AssetOrigin, string> = {
  project: "Project",
  override: "Override",
  module: "Module",
  game: "Game",
};

type AssetView = "all" | "favorites" | "recent";

/** Each row's height in pixels: the list draws only the rows in view. */
const ROW_HEIGHT = 46;
const OVERSCAN = 6;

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

function originTitle(entry: AssetIndexEntry): string {
  switch (entry.origin) {
    case "project": return entry.replacesGame ? "A project file, used instead of the game's own" : "A project file";
    case "override": return entry.replacesGame ? "In the game's Override folder, used instead of the game's own" : "In the game's Override folder";
    case "module": {
      const modules = entry.modules ?? [];
      const list = modules.length > 3 ? `${modules.slice(0, 3).join(", ")} and ${modules.length - 3} more` : modules.join(", ");
      return `Only in a module's own archive${list ? ` (${list})` : ""}: copy it into the project to use it in another module`;
    }
    default: return "In the game's data files";
  }
}

export const ModuleAssetBrowserPanel: React.FC<ModuleAssetBrowserPanelProps> = ({ tab }) => {
  const index = tab.assetIndex;
  const [query, setQuery] = useState("");
  const [ext, setExt] = useState<string>("");
  const [view, setView] = useState<AssetView>("all");
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(400);
  const listRef = useRef<HTMLDivElement>(null);

  // The index, its names, favourites and recent all redraw the list.
  useEffect(() => {
    const bump = () => setRevision((n) => n + 1);
    const events = ["onIndexRebuilt", "onNamesChanged", "onFavoritesChanged", "onRecentChanged"];
    events.forEach((event) => index.addEventListener(event, bump));
    return () => events.forEach((event) => index.removeEventListener(event, bump));
  }, [index]);

  // Names of the types on show are read in the background (kept between sessions).
  useEffect(() => {
    if (!index.getSnapshot().entries.length) return;
    void index.readNames(ext ? [ext] : PLACEABLE_EXTS).catch((): undefined => undefined);
  }, [index, ext, index.getSnapshot().builtAt]);

  // A new search, type or view starts at the top of its results.
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
    setScrollTop(0);
  }, [query, ext, view]);

  useEffect(() => {
    const node = listRef.current;
    if (!node) return;
    const measure = () => setHeight(node.clientHeight || 400);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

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
    const found = index.search(query, ext ? [ext] : PLACEABLE_EXTS);
    const name = (entry: AssetIndexEntry) => entry.localizedName || entry.resref;
    const byName = (a: AssetIndexEntry, b: AssetIndexEntry) =>
      name(a).localeCompare(name(b), undefined, { sensitivity: "base" }) || a.resref.localeCompare(b.resref);
    if (view === "favorites") {
      const favorites = new Set(index.getFavorites());
      return found.filter((entry) => favorites.has(assetKey(entry.extension, entry.resref))).sort(byName);
    }
    if (view === "recent") {
      const order = new Map(index.getRecent().map((key, i) => [key, i]));
      return found
        .filter((entry) => order.has(assetKey(entry.extension, entry.resref)))
        .sort((a, b) => (order.get(assetKey(a.extension, a.resref)) ?? 0) - (order.get(assetKey(b.extension, b.resref)) ?? 0));
    }
    return found.sort(byName);
  }, [index, query, ext, view, revision]);

  const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const last = Math.min(filtered.length, Math.ceil((scrollTop + height) / ROW_HEIGHT) + OVERSCAN);
  const shown = filtered.slice(first, last);

  const onRefresh = () => {
    setBusy(true);
    void index.rebuild().finally(() => setBusy(false));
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

  const onPlace = (entry: AssetIndexEntry) => {
    const type = gameObjectTypeForExt(entry.extension);
    if (!type) return;
    tab.setGameObjectControlOptions(type, entry.resref, tab.getResourceTypeForGameObjectType(type));
  };

  const { showContextMenu, ContextMenuComponent } = useContextMenu();
  const onContextMenu = (event: React.MouseEvent, entry: AssetIndexEntry) => {
    const entryExt = entry.extension;
    if (!isBlueprintExt(entryExt)) return;
    event.preventDefault();
    const favorite = index.isFavorite(entryExt, entry.resref);
    showContextMenu(event.clientX, event.clientY, [
      { id: "asset-place", label: "Place", onClick: () => onPlace(entry) },
      { id: "asset-edit", label: "Edit Blueprint", onClick: () => { void tab.editBlueprintByName(entry.resref, entryExt); } },
      { id: "asset-clone", label: "Clone…", onClick: () => { void tab.cloneBlueprintToPlace(entry.resref, entryExt); } },
      { id: "asset-favorite", label: favorite ? "Remove from Favourites" : "Add to Favourites", onClick: () => index.toggleFavorite(entryExt, entry.resref) },
    ]);
  };

  const emptyText = view === "favorites"
    ? "No favourites yet. Star a blueprint to keep it here."
    : view === "recent"
      ? "Nothing placed yet. Blueprints you place show here, newest first."
      : index.getSnapshot().entries.length
        ? "No matching blueprints."
        : "No blueprints indexed. Refresh after opening a project.";

  return (
    <div className="module-asset-browser" role="region" aria-label="Asset browser">
      <div className="module-asset-browser__header">
        <div className="module-asset-browser__views" role="group" aria-label="Show">
          {(["all", "favorites", "recent"] as AssetView[]).map((item) => (
            <button
              key={item}
              type="button"
              className={`module-asset-browser__view${view === item ? " is-active" : ""}`}
              aria-pressed={view === item}
              onClick={() => setView(item)}
            >
              {item === "all" ? "All" : item === "favorites" ? "★ Favourites" : "Recent"}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="forge-btn forge-btn--sm"
          disabled={busy}
          onClick={onRefresh}
          title="Read the project, Override and module blueprints again"
        >
          {busy ? "Indexing…" : "Refresh"}
        </button>
      </div>
      <div className="module-asset-browser__filters">
        <input
          className="forge-input"
          placeholder="Search by name or resref…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search blueprints"
        />
        <select
          className="forge-input"
          value={ext}
          onChange={(e) => setExt(e.target.value)}
          aria-label="Filter by type"
        >
          <option value="">All types</option>
          {PLACEABLE_EXTS.map((item) => (
            <option key={item} value={item}>{TYPE_LABELS[item]}</option>
          ))}
        </select>
      </div>
      <div
        ref={listRef}
        className="module-asset-browser__list"
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      >
        <ul style={{ height: filtered.length * ROW_HEIGHT }} aria-rowcount={filtered.length}>
          {shown.map((entry, i) => {
            const named = !!entry.localizedName && entry.localizedName !== entry.resref;
            const favorite = index.isFavorite(entry.extension, entry.resref);
            return (
              <li
                key={`${entry.extension}:${entry.resref}`}
                style={{ top: (first + i) * ROW_HEIGHT, height: ROW_HEIGHT }}
                aria-rowindex={first + i + 1}
              >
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
                  title={`${named ? `${entry.localizedName}\n` : ""}${entry.resref}.${entry.extension}\nDrag into the scene or double-click to place${placing ? "; click to switch to it" : ""}; right-click to edit or clone`}
                >
                  <BlueprintBrowserThumbnail
                    type={entry.extension as BlueprintType}
                    item={{ resref: entry.resref, localizedName: entry.localizedName ?? "", source: entry.origin, path: entry.path }}
                    size={36}
                  />
                  <span className="module-asset-browser__names">
                    <span className="module-asset-browser__name">{named ? entry.localizedName : entry.resref}</span>
                    <span className="module-asset-browser__sub">
                      {named ? `${entry.resref} · ` : ""}{TYPE_LABELS[entry.extension] ?? entry.extension}
                    </span>
                  </span>
                  {entry.origin !== "game" ? (
                    <span
                      className={`module-asset-browser__origin module-asset-browser__origin--${entry.origin}`}
                      title={originTitle(entry)}
                    >
                      {ORIGIN_LABELS[entry.origin]}
                    </span>
                  ) : null}
                </button>
                <button
                  type="button"
                  className={`module-asset-browser__star${favorite ? " is-on" : ""}`}
                  aria-pressed={favorite}
                  aria-label={favorite ? `Remove ${entry.resref} from favourites` : `Add ${entry.resref} to favourites`}
                  title={favorite ? "Remove from favourites" : "Add to favourites"}
                  onClick={() => index.toggleFavorite(entry.extension, entry.resref)}
                >
                  {favorite ? "★" : "☆"}
                </button>
              </li>
            );
          })}
        </ul>
        {filtered.length === 0 ? <div className="module-asset-browser__empty">{emptyText}</div> : null}
      </div>
      <div className="module-asset-browser__more">
        {filtered.length} blueprint{filtered.length === 1 ? "" : "s"}
      </div>
      {ContextMenuComponent}
    </div>
  );
};
