import React, { useState, useEffect, useRef, useCallback } from "react";
import { BaseModalProps } from "@apps/forge/interfaces/modal/BaseModalProps";
import { ForgeButton, ForgeDialog } from "@apps/forge/components/ui";
import { useEffectOnce } from "@apps/forge/helpers/UseEffectOnce";
import {
  BLUEPRINT_TYPE_LABELS,
  BlueprintDetails,
  BlueprintItem,
  BlueprintSort,
  BlueprintSourceFilter,
  ModalBlueprintBrowserState,
  blueprintItemKey,
} from "@apps/forge/states/modal/ModalBlueprintBrowserState";
import type { BlueprintCatalogSource } from "@apps/forge/helpers/blueprintCatalog";
import { BlueprintBrowserThumbnail } from "@apps/forge/components/modal/BlueprintBrowserThumbnail";
import { isBlueprintThumbnailType } from "@apps/forge/helpers/blueprintThumbnailFingerprint";
import "@/apps/forge/components/modal/ModalBlueprintBrowser.scss";

const SOURCE_LABEL: Record<BlueprintCatalogSource, string> = {
  project: "Project",
  override: "Override",
  module: "Module",
  game: "Game",
};

const SOURCE_HINT: Record<BlueprintCatalogSource, string> = {
  project: "A file in this project",
  override: "In the game's Override folder",
  module: "In a loaded module's own archive: only that module can use it unless it's copied into the project",
  game: "In the game's data files",
};

const FILTERS: BlueprintSourceFilter[] = ["all", "project", "override", "module", "game"];

const THUMB_SIZE = 96;

/** The modules a blueprint is in, the first few by name. */
function moduleList(modules: string[]): string {
  return modules.length > 3 ? `${modules.slice(0, 3).join(", ")} and ${modules.length - 3} more` : modules.join(", ");
}

export const ModalBlueprintBrowser = (props: BaseModalProps) => {
  const modal = props.modal as ModalBlueprintBrowserState;
  const type = modal.selectedBlueprintType;
  const [show, setShow] = useState(modal.visible);
  const [items, setItems] = useState(modal.filteredItems);
  const [searchQuery, setSearchQuery] = useState(modal.searchQuery);
  const [loading, setLoading] = useState(modal.items.length === 0);
  const [selectedKey, setSelectedKey] = useState(modal.selectedKey);
  const [namesPending, setNamesPending] = useState(modal.namesPending);
  const [details, setDetails] = useState<BlueprintDetails | undefined>(undefined);
  const gridRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const refresh = () => {
    setItems([...modal.filteredItems]);
    setSelectedKey(modal.selectedKey);
    setNamesPending(modal.namesPending);
  };

  const onHide = () => setShow(false);
  const onShow = () => setShow(true);
  const onBlueprintsLoaded = () => {
    refresh();
    setLoading(false);
  };
  const onSearchChanged = () => {
    refresh();
    setSearchQuery(modal.searchQuery);
  };
  const onSelectionChanged = () => setSelectedKey(modal.selectedKey);

  useEffectOnce(() => {
    modal.addEventListener('onHide', onHide);
    modal.addEventListener('onShow', onShow);
    modal.addEventListener('onBlueprintsLoaded', onBlueprintsLoaded);
    modal.addEventListener('onSearchChanged', onSearchChanged);
    modal.addEventListener('onSelectionChanged', onSelectionChanged);
    if (modal.items.length > 0) onBlueprintsLoaded();
    return () => {
      modal.removeEventListener('onHide', onHide);
      modal.removeEventListener('onShow', onShow);
      modal.removeEventListener('onBlueprintsLoaded', onBlueprintsLoaded);
      modal.removeEventListener('onSearchChanged', onSearchChanged);
      modal.removeEventListener('onSelectionChanged', onSelectionChanged);
    };
  });

  const selected = items.find((item) => blueprintItemKey(item) === selectedKey);

  // The highlighted blueprint stays in view, and its details are read.
  useEffect(() => {
    if (!selected) {
      setDetails(undefined);
      return;
    }
    // Scroll the grid alone: scrollIntoView would scroll the dialog too, out from under the search box.
    const grid = gridRef.current;
    const node = grid?.querySelector<HTMLElement>(`[data-key="${CSS.escape(selectedKey)}"]`);
    if (grid && node) {
      const top = node.offsetTop; // the grid is positioned, so this is within it
      if (top < grid.scrollTop) grid.scrollTop = top - 4;
      else if (top + node.offsetHeight > grid.scrollTop + grid.clientHeight) grid.scrollTop = top + node.offsetHeight - grid.clientHeight + 4;
    }
    let cancelled = false;
    setDetails(undefined);
    void modal.loadDetails(selected).then((next) => { if (!cancelled) setDetails(next); });
    return () => { cancelled = true; };
  }, [selectedKey, selected?.resref]);

  // Focus the search box when the list first shows.
  useEffect(() => {
    if (show && !loading) searchRef.current?.focus({ preventScroll: true });
  }, [show, loading]);

  const select = (item: BlueprintItem | undefined) => {
    if (item) modal.setSelected(item);
  };

  const choose = (item: BlueprintItem | undefined) => {
    if (item) modal.selectBlueprint(item);
  };

  /** How many cards sit across one row of the grid as laid out now. */
  const columns = useCallback((): number => {
    const cards = gridRef.current?.querySelectorAll<HTMLElement>(".blueprint-browser-item");
    if (!cards || cards.length < 2) return 1;
    const top = cards[0].offsetTop;
    let n = 0;
    while (n < cards.length && cards[n].offsetTop === top) n++;
    return Math.max(1, n);
  }, []);

  const onListKeyDown = (e: React.KeyboardEvent) => {
    if (!items.length) return;
    const index = Math.max(0, items.findIndex((item) => blueprintItemKey(item) === selectedKey));
    const across = columns();
    let next = index;
    switch (e.key) {
      case "ArrowRight": next = index + 1; break;
      case "ArrowLeft": next = index - 1; break;
      case "ArrowDown": next = index + across; break;
      case "ArrowUp":
        if (index < across && e.currentTarget !== searchRef.current) {
          e.preventDefault();
          searchRef.current?.focus({ preventScroll: true });
          return;
        }
        next = index - across;
        break;
      case "PageDown": next = index + across * 3; break;
      case "PageUp": next = index - across * 3; break;
      case "Home": next = 0; break;
      case "End": next = items.length - 1; break;
      case "Enter":
        e.preventDefault();
        choose(items[index]);
        return;
      default:
        return;
    }
    e.preventDefault();
    select(items[Math.min(items.length - 1, Math.max(0, next))]);
    if (e.currentTarget === searchRef.current && e.key === "ArrowDown") gridRef.current?.focus({ preventScroll: true });
  };

  const onSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // In the search box the arrow keys that move the caret stay with it.
    if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      gridRef.current?.focus({ preventScroll: true });
      return;
    }
    onListKeyDown(e);
  };

  const counts = modal.sourceCounts();
  const typeLabel = BLUEPRINT_TYPE_LABELS[type].toLowerCase();

  return (
    <ForgeDialog
      show={show}
      onHide={() => modal.close()}
      backdrop="static"
      size="xl"
      className="modal-blueprint-browser"
    >
      <ForgeDialog.Header closeButton>
        <ForgeDialog.Title>{modal.title}</ForgeDialog.Title>
      </ForgeDialog.Header>

      <ForgeDialog.Body>
        <div className="blueprint-browser-toolbar">
          <input
            ref={searchRef}
            type="text"
            className="forge-input blueprint-browser-search"
            placeholder={`Search ${typeLabel} by name or resref…`}
            value={searchQuery}
            onChange={(e) => modal.setSearchQuery(e.target.value)}
            onKeyDown={onSearchKeyDown}
            aria-label={`Search ${typeLabel}`}
          />
          <div className="blueprint-browser-filters" role="group" aria-label="Show blueprints from">
            {FILTERS.filter((filter) => filter === "all" || counts[filter] > 0).map((filter) => (
              <button
                key={filter}
                type="button"
                className={`blueprint-browser-filter${modal.sourceFilter === filter ? " is-active" : ""}`}
                aria-pressed={modal.sourceFilter === filter}
                title={filter === "all" ? "Every source" : SOURCE_HINT[filter]}
                onClick={() => modal.setSourceFilter(filter)}
              >
                {filter === "all" ? "All" : SOURCE_LABEL[filter]} <span className="blueprint-browser-filter-count">{counts[filter]}</span>
              </button>
            ))}
          </div>
          <label className="blueprint-browser-sort">
            Sort
            <select
              className="forge-input"
              value={modal.sort}
              onChange={(e) => modal.setSort(e.target.value as BlueprintSort)}
            >
              <option value="name">Name</option>
              <option value="resref">ResRef</option>
              <option value="source">Source</option>
            </select>
          </label>
        </div>

        <div className="blueprint-browser-main">
          {loading ? (
            <div className="blueprint-browser-loading"><p>Loading blueprints…</p></div>
          ) : (
            <div
              ref={gridRef}
              className="blueprint-browser-grid"
              role="listbox"
              aria-label={BLUEPRINT_TYPE_LABELS[type]}
              aria-activedescendant={selected ? `bp-${blueprintItemKey(selected)}` : undefined}
              tabIndex={0}
              onKeyDown={onListKeyDown}
            >
              {items.length === 0 ? (
                <div className="blueprint-browser-empty"><p>No blueprints found</p></div>
              ) : (
                items.map((blueprint) => {
                  const key = blueprintItemKey(blueprint);
                  const isSelected = key === selectedKey;
                  const named = blueprint.localizedName && blueprint.localizedName !== blueprint.resref;
                  return (
                    <div
                      key={key}
                      id={`bp-${key}`}
                      data-key={key}
                      role="option"
                      aria-selected={isSelected}
                      className={`blueprint-browser-item${isSelected ? " is-selected" : ""}`}
                      onClick={() => select(blueprint)}
                      onDoubleClick={() => choose(blueprint)}
                      title={`${named ? `${blueprint.localizedName}\n` : ""}${blueprint.resref}.${type}\nDouble-click to ${modal.actionLabel.toLowerCase()}`}
                    >
                      {isBlueprintThumbnailType(type) ? (
                        <BlueprintBrowserThumbnail type={type} item={blueprint} size={THUMB_SIZE} />
                      ) : (
                        <div className="blueprint-browser-icon" style={{ width: THUMB_SIZE, height: THUMB_SIZE }}>
                          <div className="blueprint-browser-icon-placeholder">{type.toUpperCase()}</div>
                        </div>
                      )}
                      <div className="blueprint-browser-name">{named ? blueprint.localizedName : blueprint.resref}</div>
                      <div className="blueprint-browser-meta">
                        {named ? <span className="blueprint-browser-resref">{blueprint.resref}</span> : null}
                        {blueprint.source && blueprint.source !== "game" ? (
                          <span className={`blueprint-browser-source blueprint-browser-source--${blueprint.source}`}>
                            {SOURCE_LABEL[blueprint.source]}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          <aside className="blueprint-browser-details" aria-label="Blueprint details">
            {selected ? (
              <>
                <div className="blueprint-browser-details-preview">
                  {isBlueprintThumbnailType(type) ? (
                    <BlueprintBrowserThumbnail type={type} item={selected} size={200} />
                  ) : null}
                </div>
                <h3 className="blueprint-browser-details-name">{selected.localizedName || selected.resref}</h3>
                <div className="blueprint-browser-details-resref">
                  {selected.resref}.{type}
                  {selected.source ? (
                    <span
                      className={`blueprint-browser-source blueprint-browser-source--${selected.source}`}
                      title={SOURCE_HINT[selected.source]}
                    >{SOURCE_LABEL[selected.source]}</span>
                  ) : null}
                </div>
                {selected.path ? <div className="blueprint-browser-details-path" title={selected.path}>{selected.path}</div> : null}
                {selected.modules?.length ? (
                  <div className="blueprint-browser-details-path" title={selected.modules.join(", ")}>
                    In {moduleList(selected.modules)}
                  </div>
                ) : null}
                {details === undefined ? (
                  <p className="blueprint-browser-details-note">Reading…</p>
                ) : details.error ? (
                  <p className="blueprint-browser-details-note">{details.error}</p>
                ) : (
                  <>
                    <dl className="blueprint-browser-details-fields">
                      {details.fields.map((field) => (
                        <React.Fragment key={field.label}>
                          <dt>{field.label}</dt>
                          <dd title={field.value}>{field.value}</dd>
                        </React.Fragment>
                      ))}
                    </dl>
                    {details.scripts.length ? (
                      <>
                        <div className="blueprint-browser-details-heading">Scripts</div>
                        <dl className="blueprint-browser-details-fields">
                          {details.scripts.map((script) => (
                            <React.Fragment key={script.label}>
                              <dt>{script.label}</dt>
                              <dd>{script.value}</dd>
                            </React.Fragment>
                          ))}
                        </dl>
                      </>
                    ) : null}
                  </>
                )}
              </>
            ) : (
              <p className="blueprint-browser-details-note">Select a blueprint to see its details.</p>
            )}
          </aside>
        </div>
      </ForgeDialog.Body>

      <ForgeDialog.Footer>
        <div className="blueprint-browser-status">
          {loading ? "" : `${items.length} of ${counts.all} blueprint${counts.all === 1 ? "" : "s"}`}
          {namesPending ? " · reading names…" : ""}
          <span className="blueprint-browser-keys">Arrows move · Enter {modal.actionLabel.toLowerCase()}s · Esc closes</span>
        </div>
        {modal.onBlueprintClone ? (
          <ForgeButton
            disabled={!selected}
            title={selected ? `Copy ${selected.resref} into the project under a name of its own, to change it` : undefined}
            onClick={() => selected && modal.cloneBlueprint(selected)}
          >Clone…</ForgeButton>
        ) : null}
        <ForgeButton onClick={() => modal.close()}>Close</ForgeButton>
        <ForgeButton variant="primary" disabled={!selected} onClick={() => choose(selected)}>
          {modal.actionLabel}
        </ForgeButton>
      </ForgeDialog.Footer>
    </ForgeDialog>
  );
};
