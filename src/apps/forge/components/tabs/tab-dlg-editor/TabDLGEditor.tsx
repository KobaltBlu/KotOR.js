import { askDeleteLines, askConfirm } from "@apps/forge/messages/ForgeMessages";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BaseTabProps } from "@apps/forge/interfaces/BaseTabProps";
import { useEffectOnce } from "@apps/forge/helpers/useEffectOnce";
import { LayoutContainer } from "@apps/forge/components/layout-container/LayoutContainer";
import { LayoutContainerProvider } from "@apps/forge/context/LayoutContainerContext";
import { EditorMenu } from "@apps/forge/components/common/EditorMenu";
import type { ForgeMenuItem as MenuItem } from "@apps/forge/components/common/forgeMenuItem";
import { useContextMenu, type ContextMenuItem } from "@apps/forge/components/common/ContextMenu";
import { ForgeButton, ForgeInput } from "@apps/forge/components/ui";
import { executeCommand, isCommandEnabled } from "@apps/forge/commands/forgeCommands";
import { TabDLGEditorState } from "@apps/forge/states/tabs/TabDLGEditorState";
import { dlgTreeRowId, findDlgTreePath } from "@apps/forge/dlg/dlgOutline";
import type { DLGDirection } from "@apps/forge/dlg/dlgSteps";
import { dlgConditionLabel } from "@apps/forge/dlg/dlgConditionLabel";
import { formatDlgNodeLine } from "@apps/forge/dlg/dlgLocString";
import { keepWalk, startWalk, type DLGWalk } from "@apps/forge/dlg/dlgWalk";
import { nextHit, searchDlgNodes, searchDlgSettings, type DLGSearchHit } from "@apps/forge/dlg/dlgSearch";
import { DLGFocusGraph } from "@apps/forge/components/tabs/tab-dlg-editor/DLGFocusGraph";
import { DLGInspector } from "@apps/forge/components/tabs/tab-dlg-editor/DLGInspector";
import { DLGLinePicker } from "@apps/forge/components/tabs/tab-dlg-editor/DLGLinePicker";
import { DLG_TREE_ROOT, DLGTreeView } from "@apps/forge/components/tabs/tab-dlg-editor/DLGTreeView";
import { DLGWalkthrough } from "@apps/forge/components/tabs/tab-dlg-editor/DLGWalkthrough";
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
  const [begunWalk, setWalk] = useState<DLGWalk | null>(null);
  /** Choosing a line: to link under `ownerId`, or for the link `linkId` of it to go to. */
  const [picker, setPicker] = useState<{ ownerId: string; linkId?: string } | null>(null);
  const { showContextMenu, ContextMenuComponent } = useContextMenu();

  const searchRef = useRef<HTMLInputElement>(null);
  const [onlyUnreached, setOnlyUnreached] = useState(false);

  const bump = useCallback(() => setVersion((v) => v + 1), []);

  // What the keys do, as of the last render.
  const actions = useRef({ plainKey: (_key: string, _target: HTMLElement | null): boolean => false });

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
      const typing = !!target?.closest?.("input, textarea, select, [contenteditable=true]");
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === "Enter") {
        e.preventDefault();
        if (e.shiftKey) tab.addLineBeside();
        else tab.addLineUnder();
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !typing && actions.current.plainKey(e.key, target)) {
        e.preventDefault();
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (typing) return;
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

  const walk = useMemo(() => begunWalk && keepWalk(dlg, begunWalk), [begunWalk, dlg, version]);
  const goOnWalk = (next: DLGWalk) => {
    setWalk(next);
    const at = next.trail[next.trail.length - 1];
    if (at) select(at);
  };

  /** "reply" under an entry, "entry" under a reply or among the starts. */
  const kindUnder = (ownerId: string) => (dlg.getNode(ownerId)?.kind === "entry" ? "reply" as const : "entry" as const);
  const beginLink = (ownerId: string, linkId?: string) => setPicker({ ownerId, linkId });
  const pickLine = (targetId: string) => {
    if (!picker) return;
    if (picker.linkId) tab.retargetLink(picker.linkId, targetId);
    else tab.linkExisting(picker.ownerId, targetId);
    setPicker(null);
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
    tab.deleteLines(ids);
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
    tab.deleteLines(ids);
    setOnlyUnreached(false);
    bump();
  };

  /** What a right click on a line offers, in every view. `link` is the one it was reached by, among those of `ownerId`. */
  const lineMenu = (id: string, link?: { id: string; ownerId: string }): ContextMenuItem[] => {
    const node = dlg.getNode(id);
    if (!node) {
      return link ? [
        { id: "target", label: "Change Where It Goes…", onClick: () => beginLink(link.ownerId, link.id) },
        { id: "unlink", label: "Unlink", onClick: () => unlink(link.id) },
      ] : [];
    }
    const next = kindUnder(id);
    return [
      { id: "edit", label: "Edit Text", shortcut: "Enter", onClick: () => tab.editText(id) },
      { id: "add", label: `Add ${next === "reply" ? "Reply" : "Entry"}`, shortcut: "Ctrl+Enter", onClick: () => tab.addLineUnder(id) },
      { id: "link", label: `Link Existing ${next === "reply" ? "Reply" : "Entry"}…`, onClick: () => beginLink(id) },
      ...(node.kind === "entry" ? [{ id: "start", label: "Add as Start", disabled: dlg.isStart(id), onClick: () => tab.addStart(id) }] : []),
      { id: "walk", label: "Walk Through from Here", onClick: () => goOnWalk(startWalk(dlg, id)) },
      { id: "s1", separator: true },
      { id: "copy", label: "Copy with Lines Under It", shortcut: "Ctrl+C", onClick: () => { tab.copyBranch(id); } },
      { id: "paste", label: "Paste Under It", shortcut: "Ctrl+V", disabled: !tab.canPasteBranch(id), onClick: () => { tab.pasteBranch(id); } },
      { id: "dup", label: "Duplicate", shortcut: "Ctrl+D", disabled: !tab.canDuplicateBranch(id), onClick: () => { tab.duplicateBranch(id); } },
      { id: "s2", separator: true },
      ...(link ? [
        { id: "up", label: "Move Earlier", disabled: !dlg.canReorderLink(link.ownerId, link.id, -1), onClick: () => reorderLink(link.ownerId, link.id, -1) },
        { id: "down", label: "Move Later", disabled: !dlg.canReorderLink(link.ownerId, link.id, 1), onClick: () => reorderLink(link.ownerId, link.id, 1) },
        { id: "target", label: "Change Where It Goes…", onClick: () => beginLink(link.ownerId, link.id) },
        { id: "unlink", label: "Unlink", onClick: () => unlink(link.id) },
      ] : []),
      { id: "del", label: "Delete…", shortcut: "Del", onClick: () => { void deleteNode(id); } },
    ];
  };
  const showLineMenu = (e: React.MouseEvent, id: string, link?: { id: string; ownerId: string }) => {
    e.preventDefault();
    e.stopPropagation();
    showContextMenu(e.clientX, e.clientY, lineMenu(id, link));
  };
  const showStartsMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    showContextMenu(e.clientX, e.clientY, [
      { id: "select", label: "Conversation Settings", onClick: () => select("root") },
      { id: "add", label: "Add Start", onClick: () => tab.addLineUnder("start") },
      { id: "link", label: "Link Existing Entry…", onClick: () => beginLink("start") },
      { id: "paste", label: "Paste", disabled: !tab.canPasteBranch("start"), onClick: () => { tab.pasteBranch("start"); } },
    ]);
  };

  const selectedLine = selectedId ? dlg.getNode(selectedId) : undefined;
  const nextKind = kindUnder(selectedId ?? "start") === "reply" ? "Reply" : "Entry";

  /** Delete, Enter and the arrows, when nothing on screen has its own use for them. */
  actions.current.plainKey = (key, target) => {
    if (key === "Delete") {
      if (!selectedLine) return false;
      void deleteNode(selectedLine.id);
      return true;
    }
    // Buttons and rows keep their own keys, but for those of the lines themselves.
    const onLines = !target || target === document.body || !!target.closest(".dlg-center");
    if (!onLines || tab.viewMode === "tree") return false;
    if (key === "Enter") {
      if (!selectedLine || target?.closest("button")) return false;
      tab.editText();
      return true;
    }
    if (tab.viewMode === "catalog") {
      const step = { ArrowDown: 1, ArrowUp: -1 }[key];
      if (!step) return false;
      const line = catalog[catalog.findIndex(({ node }) => node.id === selectedId) + step];
      if (line) select(line.node.id);
      return true;
    }
    const down = tab.graphLayout === "vertical";
    const direction = {
      ArrowUp: down ? "in" : "previous",
      ArrowDown: down ? "out" : "next",
      ArrowLeft: down ? "previous" : "in",
      ArrowRight: down ? "next" : "out",
    }[key] as DLGDirection | undefined;
    if (!direction) return false;
    tab.stepAlong(direction);
    return true;
  };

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
        { label: selectedLine ? `Add ${nextKind} Under It` : "Add Start", shortcut: "Ctrl+Enter", onClick: () => tab.addLineUnder() },
        { label: "Add Line Beside It", shortcut: "Ctrl+Shift+Enter", onClick: () => tab.addLineBeside(), disabled: !selectedLine },
        { label: `Link Existing ${nextKind}...`, onClick: () => beginLink(selectedLine?.id ?? "start") },
        ...(selectedLine ? [{ label: "Add Start", onClick: () => tab.addLineUnder("start") }] : []),
        { label: "Edit Text", shortcut: "Enter", onClick: () => tab.editText(), disabled: !selectedLine },
        { label: "Delete Line...", shortcut: "Del", onClick: () => { if (selectedLine) void deleteNode(selectedLine.id); }, disabled: !selectedLine },
      ],
    },
    {
      label: "View",
      children: [
        { label: "Graph", onClick: () => { tab.setView({ viewMode: "graph" }); }, checked: tab.viewMode === "graph" },
        { label: "Tree", onClick: () => { tab.setView({ viewMode: "tree" }); }, checked: tab.viewMode === "tree" },
        { label: "Catalog", onClick: () => { tab.setView({ viewMode: "catalog" }); }, checked: tab.viewMode === "catalog" },
        {
          label: "Unreachable Lines",
          onClick: () => showUnreached(!(onlyUnreached && tab.viewMode === "catalog")),
          checked: onlyUnreached && tab.viewMode === "catalog",
        },
        { label: "Walkthrough", onClick: () => { if (walk) setWalk(null); else goOnWalk(startWalk(dlg)); }, checked: !!walk },
        { separator: true },
        {
          label: "Horizontal graph",
          onClick: () => { tab.setView({ graphLayout: "horizontal" }); },
          checked: tab.graphLayout === "horizontal",
          disabled: tab.viewMode !== "graph",
        },
        {
          label: "Vertical graph",
          onClick: () => { tab.setView({ graphLayout: "vertical" }); },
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
            onClick={() => { tab.setView({ viewMode: mode }); }}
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
              onContextMenu={(e) => showLineMenu(e, link.targetId, { id: link.id, ownerId: "start" })}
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
        aria-pressed={!!walk}
        onClick={() => { if (walk) setWalk(null); else goOnWalk(startWalk(dlg)); }}
      >
        {walk ? "Stop walkthrough" : "Walkthrough"}
      </ForgeButton>
    </div>
  );

  const renderCatalogRow = ({ node, why }: DLGSearchHit) => (
    <button
      type="button"
      className={`dlg-list-row dlg-list-row--${node.kind}${selectedId === node.id ? " is-selected" : ""}`}
      onClick={() => select(node.id)}
      onContextMenu={(e) => showLineMenu(e, node.id)}
    >
      <span className={`dlg-list-row__kind dlg-list-row__kind--${node.kind}`}>{dlg.lineName(node.id)}</span>
      <span className="dlg-list-row__text">{formatDlgNodeLine(node, tab.textByNodeId) || node.comment || (node.links.length ? "(continue)" : "(end)")}</span>
      {why ? <span className="dlg-chip">{why}</span> : null}
    </button>
  );

  const center = (
    <div className="dlg-center">
      {tab.viewMode === "graph" ? (
        <DLGFocusGraph
          dlg={dlg}
          selectedId={selectedId === "root" ? undefined : selectedId}
          texts={tab.textByNodeId}
          inboundTotal={(id) => dlg.inboundCount(id)}
          onSelect={select}
          onAddChild={() => tab.addLineUnder()}
          onLinkChild={() => beginLink(selectedLine?.id ?? "start")}
          onEditText={() => tab.editText()}
          onLineMenu={showLineMenu}
          onStartsMenu={showStartsMenu}
          onReorderLink={reorderLink}
          onUnlink={unlink}
          onDeleteNode={deleteNode}
          layout={tab.graphLayout}
          onLayoutChange={(next) => { tab.setView({ graphLayout: next }); }}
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
          onLineMenu={showLineMenu}
          onStartsMenu={showStartsMenu}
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
          <LayoutContainer westContent={west} westSize={240} eastContent={<DLGInspector tab={tab} onRequestLink={beginLink} />} eastSize={380}>
            <div className="dlg-main">
              {center}
              {walk ? (
                <DLGWalkthrough
                  dlg={dlg}
                  texts={tab.textByNodeId}
                  walk={walk}
                  selectedId={selectedId}
                  onWalk={goOnWalk}
                  onSelect={select}
                  onClose={() => setWalk(null)}
                />
              ) : null}
            </div>
          </LayoutContainer>
        </LayoutContainerProvider>
      </div>
      {ContextMenuComponent}
      {picker ? (
        <DLGLinePicker
          dlg={dlg}
          kind={kindUnder(picker.ownerId)}
          title={picker.linkId
            ? "Change where the link goes"
            : picker.ownerId === "start"
              ? "Link an existing entry as a start"
              : `Link an existing ${kindUnder(picker.ownerId)}`}
          texts={tab.textByNodeId}
          currentId={picker.linkId && dlg.linksOf(picker.ownerId).find((link) => link.id === picker.linkId)?.targetId}
          linkedIds={new Set(dlg.linksOf(picker.ownerId).map((link) => link.targetId))}
          once={picker.ownerId === "start"}
          onPick={pickLine}
          onHide={() => setPicker(null)}
        />
      ) : null}
    </div>
  );
};
