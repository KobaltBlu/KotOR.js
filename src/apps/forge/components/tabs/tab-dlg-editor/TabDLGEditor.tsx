import { askDeleteLines, askConfirm } from "@apps/forge/messages/ForgeMessages";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BaseTabProps } from "@apps/forge/interfaces/BaseTabProps";
import { useEffectOnce } from "@apps/forge/helpers/useEffectOnce";
import { LayoutContainer } from "@apps/forge/components/layout-container/LayoutContainer";
import { LayoutContainerProvider } from "@apps/forge/context/LayoutContainerContext";
import { EditorMenu } from "@apps/forge/components/common/EditorMenu";
import type { ForgeMenuItem as MenuItem } from "@apps/forge/components/common/forgeMenuItem";
import { useContextMenu } from "@apps/forge/components/common/ContextMenu";
import { ForgeButton, ForgeInput } from "@apps/forge/components/ui";
import { executeCommand, isCommandEnabled } from "@apps/forge/commands/forgeCommands";
import { TabDLGEditorState } from "@apps/forge/states/tabs/TabDLGEditorState";
import { dlgTreeRowId, findDlgTreePath } from "@apps/forge/dlg/dlgOutline";
import { dlgConditionLabel } from "@apps/forge/dlg/dlgConditionLabel";
import { formatDlgNodeLine } from "@apps/forge/dlg/dlgLocString";
import { nextHit, searchDlgNodes, searchDlgSettings, type DLGSearchHit } from "@apps/forge/dlg/dlgSearch";
import { DLGAddNodePicker } from "@apps/forge/components/tabs/tab-dlg-editor/DLGAddNodePicker";
import { DLGFocusGraph } from "@apps/forge/components/tabs/tab-dlg-editor/DLGFocusGraph";
import { DLGInspector } from "@apps/forge/components/tabs/tab-dlg-editor/DLGInspector";
import { DLG_TREE_ROOT, DLGTreeView } from "@apps/forge/components/tabs/tab-dlg-editor/DLGTreeView";
import { DLGVirtualRows } from "@apps/forge/components/tabs/tab-dlg-editor/DLGVirtualRows";

import "@/apps/forge/components/tabs/tab-dlg-editor/TabDLGEditor.scss";

/**
 * Conversation editor chrome: graph / tree / catalog + inspector.
 *
 * @file TabDLGEditor.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** How many matches the list beside the graph shows; the catalog has them all. */
const LISTED_HITS = 100;

export const TabDLGEditor = function (props: BaseTabProps) {
  const tab = props.tab as TabDLGEditorState;
  const [version, setVersion] = useState(0);
  const [query, setQuery] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set([DLG_TREE_ROOT]));
  const [walkthrough, setWalkthrough] = useState(false);
  const [crumb, setCrumb] = useState<string[]>([]);
  const [addPicker, setAddPicker] = useState<{ ownerId: string; kind: "entry" | "reply" } | null>(null);
  const { showContextMenu, ContextMenuComponent } = useContextMenu();

  const searchRef = useRef<HTMLInputElement>(null);
  const [onlyUnreached, setOnlyUnreached] = useState(false);

  const bump = useCallback(() => setVersion((v) => v + 1), []);

  useEffectOnce(() => {
    tab.addEventListener("onEditorFileLoad", bump);
    tab.addEventListener("onEditorFileChange", bump);
    tab.addEventListener("onUndoApplied", bump);
    tab.addEventListener("onRedoApplied", bump);
    // Something may have been copied in another tab.
    tab.addEventListener("onTabShow", bump);
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.defaultPrevented || target?.closest?.("[role=dialog]")) return;
      if (e.altKey && !e.ctrlKey && !e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        // The browser would leave the page.
        e.preventDefault();
        tab.step(e.key === "ArrowLeft" ? -1 : 1);
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (target?.closest?.("input, textarea, select, [contenteditable=true], [role=dialog]")) return;
      const key = e.key.toLowerCase();
      if (key === "d") {
        // The browser would add a bookmark.
        e.preventDefault();
        tab.duplicateBranch();
      } else if (key === "c" && !window.getSelection()?.toString()) {
        if (tab.copyBranch()) e.preventDefault();
      } else if (key === "v") {
        if (tab.pasteBranch()) e.preventDefault();
      }
    };
    tab.addEventListener("onKeyDown", onKeyDown);
    return () => {
      tab.removeEventListener("onEditorFileLoad", bump);
      tab.removeEventListener("onEditorFileChange", bump);
      tab.removeEventListener("onUndoApplied", bump);
      tab.removeEventListener("onRedoApplied", bump);
      tab.removeEventListener("onTabShow", bump);
      tab.removeEventListener("onKeyDown", onKeyDown);
    };
  });

  useEffect(() => {
    const t = window.setTimeout(() => setActiveQuery(query.trim()), 250);
    return () => window.clearTimeout(t);
  }, [query]);

  void version;

  const dlg = tab.dlg;
  const selectedId = tab.selectedId;

  const unreached = useMemo(() => dlg.unreachedNodes(), [dlg, version]);

  const hits = useMemo(
    () => searchDlgNodes(dlg, activeQuery, tab.textByNodeId),
    [dlg, activeQuery, version, tab.textByNodeId],
  );
  const catalog = useMemo(
    () => {
      if (!onlyUnreached) return hits;
      const shown = new Set(unreached);
      return hits.filter(({ node }) => shown.has(node));
    },
    [hits, onlyUnreached, unreached],
  );
  const settingsHit = searchDlgSettings(dlg, activeQuery);

  const showUnreached = (on: boolean) => {
    setOnlyUnreached(on);
    if (on) tab.viewMode = "catalog";
    bump();
  };

  useEffect(() => {
    setExpanded((prev) => {
      let changed = false;
      const next = new Set(prev);
      if (!next.has(DLG_TREE_ROOT)) {
        next.add(DLG_TREE_ROOT);
        changed = true;
      }
      if (selectedId && selectedId !== "root") {
        const path = findDlgTreePath(dlg, selectedId);
        for (let i = 0; i < path.length; i++) {
          if (!next.has(path[i])) {
            next.add(path[i]);
            changed = true;
          }
        }
      }
      return changed ? next : prev;
    });
  }, [selectedId, tab.viewMode]);

  const toggleTreeRow = (rowId: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) {
        next.delete(rowId);
      } else {
        next.add(rowId);
      }
      return next;
    });
  };

  const select = (id: string | undefined) => {
    tab.select(id);
    bump();
  };

  /** To the next or previous match of what is typed, even before the list has caught up with it. */
  const stepHit = (step: 1 | -1) => {
    setActiveQuery(query.trim());
    const ids = searchDlgNodes(dlg, query, tab.textByNodeId).map(({ node }) => node.id);
    const id = query.trim() ? nextHit(ids, selectedId, step) : undefined;
    if (id) select(id);
  };

  const walkTo = (id: string) => {
    const node = dlg.getNode(id);
    setCrumb((c) => c.concat(id));
    if (node?.kind === "reply" && node.links.length === 1) {
      tab.select(node.links[0].targetId);
    } else {
      tab.select(id);
    }
    bump();
  };

  const beginAdd = (ownerId?: string, kind?: "entry" | "reply") => {
    let resolvedOwner = ownerId ?? (selectedId && selectedId !== "root" ? selectedId : "start");
    let current = resolvedOwner === "start" ? undefined : dlg.getNode(resolvedOwner);
    const resolvedKind = kind ?? (current?.kind === "entry" ? "reply" : "entry");
    if (current && current.kind === resolvedKind) {
      if (resolvedKind !== "entry") {
        return;
      }
      resolvedOwner = "start";
      current = undefined;
    }
    setAddPicker({ ownerId: current ? current.id : "start", kind: resolvedKind });
  };

  const addPickerOwnerLinks = addPicker
    ? (addPicker.ownerId === "start" ? dlg.startingLinks : dlg.getNode(addPicker.ownerId)?.links || [])
    : [];
  const addPickerLinked = new Set(addPickerOwnerLinks.map((link) => link.targetId));

  const createLinkedNode = () => {
    if (!addPicker) {
      return;
    }
    const { ownerId, kind } = addPicker;
    tab.mutate((d) => {
      const created = kind === "entry" ? d.addEntry() : d.addReply();
      if (ownerId === "start") {
        d.addStartingLink(created.id);
      } else {
        d.addLink(ownerId, created.id);
      }
      tab.selectedId = created.id;
    });
    setAddPicker(null);
    bump();
  };

  const linkExistingNode = (targetId: string) => {
    if (!addPicker) {
      return;
    }
    const { ownerId } = addPicker;
    if (ownerId === "start") tab.addStart(targetId);
    else tab.mutate((d) => { d.addLink(ownerId, targetId); });
    setAddPicker(null);
    bump();
  };

  const unlink = (linkId: string) => {
    tab.mutate((d) => { d.removeLink(linkId); });
    bump();
  };

  const reorderLink = (ownerId: string, linkId: string, direction: -1 | 1) => {
    tab.reorderLink(ownerId, linkId, direction);
    bump();
  };

  const deleteNode = async (nodeId: string) => {
    const node = dlg.getNode(nodeId);
    if (!node) {
      return;
    }
    const kind = node.kind === "entry" ? "Entry" : "Reply";
    const preview = formatDlgNodeLine(node, tab.textByNodeId).replace(/\s+/g, " ").trim();
    const inbound = dlg.inboundCount(nodeId);
    const message =
      (preview ? `"${preview.length > 80 ? `${preview.slice(0, 77)}…` : preview}"\n\n` : "") +
      (inbound > 1
        ? `${inbound} links point at this node and will be removed.`
        : "Links pointing at this node will be removed.");
    const title = `Delete this ${kind.toLowerCase()}?`;
    const stranded = dlg.strandedWithout(nodeId);
    const ids = [nodeId];
    if (stranded.length) {
      const answer = await askDeleteLines({
        title,
        message: `${message}\n\n${stranded.length === 1
          ? "One line is only reached through it, and would never be heard if it stayed."
          : `${stranded.length} lines are only reached through it, and would never be heard if they stayed.`}`,
        stranded: stranded.length,
      });
      if (answer === "cancel") return;
      if (answer === "all") ids.push(...stranded);
    } else if (!(await askConfirm({ title, message, confirmLabel: "Delete", danger: true }))) {
      return;
    }
    tab.mutate((d) => {
      d.deleteNodes(ids);
      if (tab.selectedId && tab.selectedId !== "root" && !d.getNode(tab.selectedId)) {
        tab.selectedId = d.startingLinks[0]?.targetId || d.entries[0]?.id;
      }
    });
    setCrumb((c) => c.filter((id) => !ids.includes(id)));
    bump();
  };

  const deleteUnreached = async () => {
    const ids = unreached.map((node) => node.id);
    if (!(await askConfirm({
      title: ids.length === 1 ? "Delete the line nothing leads to?" : `Delete the ${ids.length} lines nothing leads to?`,
      message: "No start of the conversation gets to them, so they are never heard.",
      confirmLabel: "Delete",
      danger: true,
    }))) return;
    tab.mutate((d) => {
      d.deleteNodes(ids);
      if (tab.selectedId && tab.selectedId !== "root" && !d.getNode(tab.selectedId)) {
        tab.selectedId = d.startingLinks[0]?.targetId || d.entries[0]?.id;
      }
    });
    setCrumb((c) => c.filter((id) => !ids.includes(id)));
    setOnlyUnreached(false);
    bump();
  };

  /** Copy, paste and duplicate for a line's own menu. */
  const branchItems = (id: string) => [
    { id: "copy", label: "Copy with lines under it", onClick: () => { tab.copyBranch(id); } },
    { id: "paste", label: "Paste under it", disabled: !tab.canPasteBranch(id), onClick: () => { tab.pasteBranch(id); } },
    { id: "dup", label: "Duplicate", disabled: !tab.canDuplicateBranch(id), onClick: () => { tab.duplicateBranch(id); } },
  ];

  const menuItems: MenuItem[] = [
    {
      label: "File",
      children: [
        { label: "Save", shortcut: "Ctrl+S", onClick: () => { void tab.save(); } },
        { label: "Save As...", onClick: () => { void tab.saveAs(); } },
      ],
    },
    {
      label: "Edit",
      children: [
        { label: "Undo", shortcut: "Ctrl+Z", onClick: () => { void executeCommand("forge.edit.undo"); }, disabled: !isCommandEnabled("forge.edit.undo") },
        { label: "Redo", shortcut: "Ctrl+Y", onClick: () => { void executeCommand("forge.edit.redo"); }, disabled: !isCommandEnabled("forge.edit.redo") },
        { separator: true },
        {
          label: "Copy with Lines Under It",
          shortcut: "Ctrl+C",
          onClick: () => { tab.copyBranch(); },
          disabled: !selectedId || !dlg.getNode(selectedId),
        },
        {
          label: tab.copiedCount > 1 ? `Paste ${tab.copiedCount} Lines` : "Paste",
          shortcut: "Ctrl+V",
          onClick: () => { tab.pasteBranch(); },
          disabled: !tab.canPasteBranch(),
        },
        {
          label: "Duplicate",
          shortcut: "Ctrl+D",
          onClick: () => { tab.duplicateBranch(); },
          disabled: !tab.canDuplicateBranch(),
        },
        { separator: true },
        { label: "Add Entry", onClick: () => beginAdd(undefined, "entry") },
        {
          label: "Add Reply",
          onClick: () => beginAdd(undefined, "reply"),
          disabled: !selectedId || selectedId === "root" || dlg.getNode(selectedId)?.kind !== "entry",
        },
        {
          label: "Delete Node",
          onClick: () => {
            if (!selectedId || selectedId === "root") return;
            deleteNode(selectedId);
          },
          disabled: !selectedId || selectedId === "root",
        },
      ],
    },
    {
      label: "View",
      children: [
        { label: "Graph", onClick: () => { tab.viewMode = "graph"; bump(); }, checked: tab.viewMode === "graph" },
        { label: "Tree", onClick: () => { tab.viewMode = "tree"; bump(); }, checked: tab.viewMode === "tree" },
        { label: "Catalog", onClick: () => { tab.viewMode = "catalog"; bump(); }, checked: tab.viewMode === "catalog" },
        {
          label: "Unreachable Lines",
          onClick: () => showUnreached(!(onlyUnreached && tab.viewMode === "catalog")),
          checked: onlyUnreached && tab.viewMode === "catalog",
        },
        { separator: true },
        {
          label: "Horizontal graph",
          onClick: () => { tab.graphLayout = "horizontal"; bump(); },
          checked: tab.graphLayout === "horizontal",
          disabled: tab.viewMode !== "graph",
        },
        {
          label: "Vertical graph",
          onClick: () => { tab.graphLayout = "vertical"; bump(); },
          checked: tab.graphLayout === "vertical",
          disabled: tab.viewMode !== "graph",
        },
        { separator: true },
        { label: "Back", shortcut: "Alt+Left", onClick: () => { tab.step(-1); }, disabled: !tab.canStep(-1) },
        { label: "Forward", shortcut: "Alt+Right", onClick: () => { tab.step(1); }, disabled: !tab.canStep(1) },
        { label: "Find", shortcut: "Ctrl+F", onClick: () => searchRef.current?.focus() },
        { label: "Conversation settings", onClick: () => select("root") },
      ],
    },
  ];

  const hitAt = hits.findIndex(({ node }) => node.id === selectedId);
  const resultsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    resultsRef.current?.querySelector(".dlg-hit.is-selected")?.scrollIntoView({ block: "nearest" });
  }, [hitAt]);
  const searchResults = (
    <div className="dlg-results" ref={resultsRef}>
      <div className="dlg-results__bar">
        <span role="status">
          {hits.length === 0
            ? (settingsHit ? "No lines match" : "No matches")
            : hitAt >= 0 ? `${hitAt + 1} of ${hits.length}` : hits.length === 1 ? "1 match" : `${hits.length} matches`}
        </span>
        <ForgeButton type="button" size="sm" title="Previous match (Shift+Enter)" aria-label="Previous match" disabled={!hits.length} onClick={() => stepHit(-1)}>
          <i className="fa-solid fa-chevron-up" aria-hidden />
        </ForgeButton>
        <ForgeButton type="button" size="sm" title="Next match (Enter)" aria-label="Next match" disabled={!hits.length} onClick={() => stepHit(1)}>
          <i className="fa-solid fa-chevron-down" aria-hidden />
        </ForgeButton>
      </div>
      {settingsHit ? (
        <button type="button" className={`dlg-hit${selectedId === "root" ? " is-selected" : ""}`} onClick={() => select("root")}>
          <span className="dlg-hit__text">Conversation settings</span>
          <span className="dlg-hit__why">{settingsHit}</span>
        </button>
      ) : null}
      {hits.slice(0, LISTED_HITS).map(({ node, why }) => (
        <button key={node.id} type="button" className={`dlg-hit${selectedId === node.id ? " is-selected" : ""}`} onClick={() => select(node.id)}>
          <span className="dlg-hit__text">
            <span className={`dlg-list-row__kind dlg-list-row__kind--${node.kind}`}>{dlg.lineName(node.id)}</span>{" "}
            {formatDlgNodeLine(node, tab.textByNodeId) || (node.links.length ? "(continue)" : "(end)")}
          </span>
          {why ? <span className="dlg-hit__why">{why}</span> : null}
        </button>
      ))}
      {hits.length > LISTED_HITS ? (
        <ForgeButton type="button" size="sm" onClick={() => { setOnlyUnreached(false); tab.viewMode = "catalog"; bump(); }}>
          Show all {hits.length} in the catalog
        </ForgeButton>
      ) : null}
    </div>
  );

  const west = (
    <div className="dlg-rail">
      <div className="dlg-rail__modes">
        {(["graph", "tree", "catalog"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            className={`dlg-rail__mode${tab.viewMode === mode ? " is-active" : ""}`}
            aria-pressed={tab.viewMode === mode}
            onClick={() => { tab.viewMode = mode; bump(); }}
          >
            {mode}
          </button>
        ))}
      </div>
      <ForgeInput
        ref={searchRef}
        type="search"
        placeholder="Search lines, tags, scripts…"
        aria-label="Search the conversation"
        title="Enter goes to the next match, Shift+Enter to the previous one"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          stepHit(e.shiftKey ? -1 : 1);
        }}
      />
      {activeQuery ? searchResults : <>
      <div className="dlg-rail__label">Starts</div>
      <div className="dlg-starts">
        {dlg.startingLinks.map((link, i) => {
          const node = dlg.getNode(link.targetId);
          const line = formatDlgNodeLine(node, tab.textByNodeId) || node?.speaker || dlg.lineName(link.targetId) || "Missing line";
          const condition = dlgConditionLabel(link);
          return (
            <button
              key={link.id}
              type="button"
              className={`dlg-start-chip${selectedId === link.targetId ? " is-active" : ""}`}
              title={condition ? `${line}\nIf ${condition}` : line}
              onClick={() => select(link.targetId)}
            >
              {i + 1}. {line}
            </button>
          );
        })}
      </div>
      </>}
      <ForgeButton type="button" size="sm" onClick={() => select("root")}>Conversation</ForgeButton>
      {unreached.length ? (
        <ForgeButton type="button" size="sm" onClick={() => showUnreached(true)}>
          {unreached.length === 1 ? "1 unreachable line" : `${unreached.length} unreachable lines`}
        </ForgeButton>
      ) : null}
      <ForgeButton
        type="button"
        size="sm"
        onClick={() => {
          const start = dlg.startingLinks[0]?.targetId;
          setWalkthrough((w) => !w);
          setCrumb(start ? [start] : []);
          if (start) select(start);
        }}
      >
        {walkthrough ? "Stop walkthrough" : "Walkthrough"}
      </ForgeButton>
    </div>
  );

  const renderCatalogRow = ({ node, why }: DLGSearchHit) => (
    <button
      type="button"
      className={`dlg-list-row dlg-list-row--${node.kind}${selectedId === node.id ? " is-selected" : ""}`}
      onClick={() => select(node.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        showContextMenu(e.clientX, e.clientY, [
          { id: "select", label: "Select", onClick: () => select(node.id) },
          { id: "start", label: "Add as start", disabled: node.kind !== "entry" || dlg.isStart(node.id), onClick: () => tab.addStart(node.id) },
          ...branchItems(node.id),
          { id: "del", label: "Delete", onClick: () => deleteNode(node.id) },
        ]);
      }}
    >
      <span className={`dlg-list-row__kind dlg-list-row__kind--${node.kind}`}>{dlg.lineName(node.id)}</span>
      <span className="dlg-list-row__text">{formatDlgNodeLine(node, tab.textByNodeId) || node.comment || (node.links.length ? "(continue)" : "(end)")}</span>
      {why ? <span className="dlg-chip">{why}</span> : null}
    </button>
  );

  const center = (
    <div className="dlg-center">
      {crumb.length && walkthrough ? (
        <div className="dlg-crumb">
          {crumb.map((id) => (
            <button key={id} type="button" className="dlg-crumb__item" onClick={() => select(id)}>
              {formatDlgNodeLine(dlg.getNode(id), tab.textByNodeId).slice(0, 24) || dlg.lineName(id)}
            </button>
          ))}
        </div>
      ) : null}
      {tab.viewMode === "graph" ? (
        <DLGFocusGraph
          dlg={dlg}
          selectedId={selectedId === "root" ? undefined : selectedId}
          texts={tab.textByNodeId}
          inboundTotal={(id) => dlg.inboundCount(id)}
          onSelect={select}
          onWalkTo={walkTo}
          onAddChild={() => beginAdd()}
          onReorderLink={reorderLink}
          onUnlink={unlink}
          onDeleteNode={deleteNode}
          walkthrough={walkthrough}
          layout={tab.graphLayout}
          onLayoutChange={(next) => { tab.graphLayout = next; bump(); }}
        />
      ) : null}
      {tab.viewMode === "tree" ? (
        <DLGTreeView
          dlg={dlg}
          selectedId={selectedId}
          texts={tab.textByNodeId}
          expanded={expanded}
          onToggle={toggleTreeRow}
          onSelect={select}
          onRequestAdd={beginAdd}
          onUnlink={unlink}
          onDeleteNode={deleteNode}
          branchItems={branchItems}
          onAddStart={(nodeId) => tab.addStart(nodeId)}
          onExpandStarts={() => {
            setExpanded((prev) => {
              const next = new Set(prev);
              next.add(DLG_TREE_ROOT);
              for (let i = 0; i < dlg.startingLinks.length; i++) {
                const link = dlg.startingLinks[i];
                next.add(dlgTreeRowId("start", link.id, link.targetId));
              }
              return next;
            });
          }}
          onCollapseAll={() => setExpanded(new Set([DLG_TREE_ROOT]))}
          showContextMenu={showContextMenu}
        />
      ) : null}
      {tab.viewMode === "catalog" && onlyUnreached ? (
        <div className="dlg-unreached">
          <span>
            {unreached.length === 0
              ? "Every line can be reached from a start."
              : `${unreached.length === 1 ? "1 line that no start leads" : `${unreached.length} lines that no start leads`} to. Conditions aren't looked at.`}
          </span>
          {unreached.length ? (
            <ForgeButton type="button" size="sm" variant="danger" onClick={() => { void deleteUnreached(); }}>
              {unreached.length === 1 ? "Delete It" : `Delete All ${unreached.length}`}
            </ForgeButton>
          ) : null}
          <ForgeButton type="button" size="sm" onClick={() => showUnreached(false)}>Show All Lines</ForgeButton>
        </div>
      ) : null}
      {tab.viewMode === "catalog" ? (
        <DLGVirtualRows
          key={onlyUnreached ? "unreached" : "all"}
          className={onlyUnreached ? "dlg-virtual-rows--under-bar" : undefined}
          items={catalog}
          rowHeight={36}
          showIndex={catalog.findIndex(({ node }) => node.id === selectedId)}
          renderRow={renderCatalogRow}
        />
      ) : null}
      {tab.viewMode === "catalog" && !catalog.length && activeQuery ? (
        <div className="dlg-empty">No lines match “{activeQuery}”.</div>
      ) : null}
    </div>
  );

  return (
    <div className="tab-dlg-editor">
      <EditorMenu tab={tab} items={menuItems} />
      <div className="tab-dlg-editor__body">
        <LayoutContainerProvider>
          <LayoutContainer westContent={west} westSize={240} eastContent={<DLGInspector tab={tab} onRequestAdd={beginAdd} />} eastSize={380}>
            {center}
          </LayoutContainer>
        </LayoutContainerProvider>
      </div>
      {ContextMenuComponent}
      <DLGAddNodePicker
        show={!!addPicker}
        kind={addPicker?.kind || "entry"}
        title={
          !addPicker
            ? "Add"
            : addPicker.ownerId === "start"
              ? "Add starting entry"
              : addPicker.kind === "entry"
                ? "Add entry"
                : "Add reply"
        }
        nodes={addPicker?.kind === "reply" ? dlg.replies : dlg.entries}
        nameOf={(id) => dlg.lineName(id)}
        texts={tab.textByNodeId}
        linkedIds={addPickerLinked}
        onCreate={createLinkedNode}
        onPick={linkExistingNode}
        onHide={() => setAddPicker(null)}
      />
    </div>
  );
};
