import { askConfirm, askText, notifyError } from "@apps/forge/messages/ForgeMessages";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { BaseTabProps } from "@apps/forge/interfaces/BaseTabProps";
import { useEffectOnce } from "@apps/forge/helpers/useEffectOnce";
import { TabGFFEditorState, TabProjectExplorerState, TabSpellDesignerState } from "@apps/forge/states/tabs";
import { FileTypeManager } from "@apps/forge/FileTypeManager";
import { EditorFile } from "@apps/forge/EditorFile";
import { FileBrowserNode } from "@apps/forge/FileBrowserNode";
import { ForgeTreeView } from "@apps/forge/components/tree-view/ForgeTreeView";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { Project } from "@apps/forge/Project";
import { ModalNewProjectState } from "@apps/forge/states/modal/ModalNewProjectState";
import { compileAllNssInProject } from "@apps/forge/helpers/ForgeNWScriptCompile";
import { openImportModuleWizard } from "@apps/forge/helpers/openImportModuleWizard";
import { ModalBulkNSSCompileResultsState } from "@apps/forge/states/modal/ModalBulkNSSCompileResultsState";
import { ListItemNode } from "@apps/forge/components/tree-view/ListItemNode";
import { ContextMenuItem, useContextMenu } from "@apps/forge/components/common/ContextMenu";
import { ForgeButton, ForgeInput } from "@apps/forge/components/ui";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { RecentProject } from "@apps/forge/RecentProject";
import {
  ListedVirtualProjectFolder,
  deleteStoredVirtualProjectFolder,
  isOriginPrivateFileSystemAvailable,
  loadVirtualProjectFoldersForRestore,
} from "@apps/forge/virtual/VirtualProjectFolder";
import {
  copyTextToClipboard,
  explorerCopyPath,
  explorerCopyRelativePath,
  explorerNodeRelPath,
  explorerTargetDir,
  isExplorerRootNode,
  isProtectedExplorerPath,
  joinProjectRel,
  sanitizeProjectEntryName,
} from "@apps/forge/helpers/projectExplorerActions";
import { renameBlueprintSource } from "@apps/forge/module-editor/blueprints/blueprintClone";
import { retargetOpenProjectEditors } from "@apps/forge/helpers/retargetProjectTabs";
import { canUndoDelete, deleteProjectEntry, duplicateName, importFilesInto, moveProjectEntry, namesIn, undoDelete } from "@apps/forge/helpers/projectFileActions";
import { TabSearchState } from "@apps/forge/states/tabs/TabSearchState";
import "@/apps/forge/components/tabs/tab-project-explorer/TabProjectExplorer.scss";

const GFF_LIKE_EXTENSIONS = new Set([
  "are",
  "bic",
  "dlg",
  "fac",
  "git",
  "gff",
  "ifo",
  "jrl",
  "res",
  "utc",
  "utd",
  "ute",
  "uti",
  "utm",
  "utp",
  "uts",
  "utt",
  "utw",
]);

function folderExpanded(expanded: Record<string, boolean>, relKey: string): boolean {
  if (expanded[relKey] !== undefined) return expanded[relKey] as boolean;
  return relKey === "";
}

/** What an entry dragged inside the tree carries: its path. */
const DRAG_TYPE = "application/x-forge-project-entry";

/** Drag handlers of a row: any entry but the project itself can be moved, and a folder takes entries and files. */
type RowDrag = (node: FileBrowserNode) => React.HTMLAttributes<HTMLDivElement> & { draggable?: boolean };

function ExplorerTreeBranch(props: {
  node: FileBrowserNode;
  expanded: Record<string, boolean>;
  setExpanded: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  depth: number;
  onNodeContextMenu?: (event: React.MouseEvent, node: FileBrowserNode) => void;
  rowDrag: RowDrag;
  dropDir?: string;
}) {
  const { node, expanded, setExpanded, depth, onNodeContextMenu, rowDrag, dropDir } = props;
  const isFolder = node.type === "group";

  if (!isFolder) {
    const resPath = node.data?.path as string | undefined;
    return (
      <ListItemNode
        id={`file:${String(node.data?.relPath ?? resPath ?? node.name)}`}
        name={node.name}
        depth={depth}
        dragProps={rowDrag(node)}
        hasChildren={false}
        isExpanded={false}
        iconType="file"
        onContextMenu={(e) => {
          if (typeof onNodeContextMenu === "function") {
            onNodeContextMenu(e, node);
          }
        }}
        onDoubleClick={() => {
          if (!resPath) return;
          FileTypeManager.onOpenResource(
            new EditorFile({
              path: resPath,
              useProjectFileSystem: true,
            })
          );
        }}
      />
    );
  }

  const relKey = String(node.data?.relPath ?? "");
  const isExp = folderExpanded(expanded, relKey);

  const toggle = () => {
    setExpanded((prev) => {
      const cur = folderExpanded(prev, relKey);
      return { ...prev, [relKey]: !cur };
    });
  };

  return (
    <ListItemNode
      id={`folder:${relKey || "__root__"}`}
      name={node.name}
      depth={depth}
      dragProps={rowDrag(node)}
      className={dropDir === relKey ? "project-explorer__drop-target" : ""}
      hasChildren={true}
      isExpanded={isExp}
      iconType="folder"
      onToggle={toggle}
      onClick={toggle}
      onContextMenu={(e) => {
        if (typeof onNodeContextMenu === "function") {
          onNodeContextMenu(e, node);
        }
      }}
    >
      {node.nodes.map((child: FileBrowserNode) => (
        <ExplorerTreeBranch
          key={`${child.type}-${child.data?.relPath ?? child.data?.path ?? ""}-${child.id}`}
          node={child}
          expanded={expanded}
          setExpanded={setExpanded}
          depth={depth + 1}
          onNodeContextMenu={onNodeContextMenu}
          rowDrag={rowDrag}
          dropDir={dropDir}
        />
      ))}
    </ListItemNode>
  );
}

async function promptEntryName(title: string, initial: string, confirmLabel: string): Promise<string | undefined> {
  const raw = await askText({
    title,
    label: "Name",
    value: initial,
    confirmLabel,
    problem: (value) => sanitizeProjectEntryName(value)
      ? undefined
      : "The name cannot be empty or contain \\ / : * ? \" < > |",
  });
  return raw === undefined ? undefined : sanitizeProjectEntryName(raw);
}

export const TabProjectExplorer = function (props: BaseTabProps) {
  const [resourceList, setResourceList] = useState<FileBrowserNode[]>([]);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ "": true });
  const [virtualProjects, setVirtualProjects] = useState<ListedVirtualProjectFolder[]>([]);
  const [restoringName, setRestoringName] = useState<string | null>(null);
  const { showContextMenu, ContextMenuComponent } = useContextMenu();

  const refreshExplorer = useCallback(async () => {
    await TabProjectExplorerState.RefreshQuiet(props.tab as TabProjectExplorerState);
  }, [props.tab]);

  const refreshVirtualProjects = useCallback(async () => {
    const listed = await loadVirtualProjectFoldersForRestore(ForgeState.recentProjects);
    setVirtualProjects(listed);
  }, []);

  const createFileAt = useCallback(async (dirRel: string) => {
    const name = await promptEntryName("New File", "untitled.txt", "Create");
    if (!name) {
      return;
    }
    const rel = joinProjectRel(dirRel, name);
    if (await ProjectFileSystem.exists(rel)) {
      notifyError(`A file or folder named "${name}" already exists.`);
      return;
    }
    const parent = dirRel;
    if (parent && !(await ProjectFileSystem.exists(parent))) {
      const made = await ProjectFileSystem.mkdir(parent, { recursive: true });
      if (!made) {
        notifyError("Could not create the parent folder.");
        return;
      }
    }
    const written = await ProjectFileSystem.writeFile(rel, new Uint8Array(0));
    if (!written) {
      notifyError("Could not create the file.");
      return;
    }
    setExpanded((prev) => ({ ...prev, [dirRel]: true }));
    await refreshExplorer();
    FileTypeManager.onOpenResource(
      new EditorFile({
        path: EditorFile.referenceURIForProjectRelative(rel),
        useProjectFileSystem: true,
      })
    );
  }, [refreshExplorer]);

  const createFolderAt = useCallback(async (dirRel: string) => {
    const name = await promptEntryName("New Folder", "New Folder", "Create");
    if (!name) {
      return;
    }
    const rel = joinProjectRel(dirRel, name);
    if (await ProjectFileSystem.exists(rel)) {
      notifyError(`A file or folder named "${name}" already exists.`);
      return;
    }
    const made = await ProjectFileSystem.mkdir(rel, { recursive: true });
    if (!made) {
      notifyError("Could not create the folder.");
      return;
    }
    setExpanded((prev) => ({ ...prev, [dirRel]: true, [rel]: true }));
    await refreshExplorer();
  }, [refreshExplorer]);

  const renameNode = useCallback(async (node: FileBrowserNode) => {
    if (isExplorerRootNode(node)) {
      return;
    }
    const rel = explorerNodeRelPath(node);
    if (!rel.length || isProtectedExplorerPath(rel)) {
      return;
    }
    const name = await promptEntryName(`Rename ${node.name}`, node.name, "Rename");
    if (!name || name === node.name) {
      return;
    }
    const parentDir = node.type === "group"
      ? (rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "")
      : explorerTargetDir(node);
    const dest = joinProjectRel(parentDir, name);
    // Changing only the capitals finds the file itself.
    if (dest.toLowerCase() !== rel.toLowerCase() && await ProjectFileSystem.exists(dest)) {
      notifyError(`A file or folder named "${name}" already exists.`);
      return;
    }
    const ok = await ProjectFileSystem.rename(rel, dest);
    if (!ok) {
      notifyError("Could not rename.");
      return;
    }
    retargetOpenProjectEditors(rel, dest);
    if (node.type !== "group") {
      await renameBlueprintSource(rel, dest).catch((e) => console.error("renameBlueprintSource", e));
    }
    await refreshExplorer();
  }, [refreshExplorer]);

  const deleteNode = useCallback(async (node: FileBrowserNode) => {
    const rel = explorerNodeRelPath(node);
    if (isExplorerRootNode(node) || !rel.length || isProtectedExplorerPath(rel)) {
      return;
    }
    if (await deleteProjectEntry(rel, node.type === "group")) {
      await refreshExplorer();
    }
  }, [refreshExplorer]);

  const duplicateNode = useCallback(async (node: FileBrowserNode) => {
    const rel = explorerNodeRelPath(node);
    const dir = explorerTargetDir(node);
    const taken = await namesIn(dir);
    const name = await askText({
      title: `Duplicate ${node.name}`,
      label: "Name of the copy",
      value: duplicateName(node.name, (candidate) => taken.has(candidate)),
      confirmLabel: "Duplicate",
      problem: (value) => !sanitizeProjectEntryName(value)
        ? "The name cannot be empty or contain \\ / : * ? \" < > |"
        : taken.has(value.trim().toLowerCase()) ? "There is already a file with that name." : undefined,
    });
    if (!name) {
      return;
    }
    try {
      const data = await ProjectFileSystem.readFile(rel);
      if (!(await ProjectFileSystem.writeFile(joinProjectRel(dir, name.trim()), data))) {
        throw new Error("The copy could not be written.");
      }
    } catch (e: any) {
      notifyError(`${node.name} was not duplicated. ${e?.message || e}`);
      return;
    }
    await refreshExplorer();
  }, [refreshExplorer]);

  /** The same as dragging, for the keyboard. */
  const moveNode = useCallback(async (node: FileBrowserNode) => {
    const folders = new Map<string, string>([["", ""]]);
    const collect = (group: FileBrowserNode) => {
      const rel = explorerNodeRelPath(group);
      if (group.type === "group" && !isProtectedExplorerPath(rel)) {
        folders.set(rel.toLowerCase(), rel);
        group.nodes.forEach(collect);
      }
    };
    resourceList.forEach(collect);
    const wanted = (value: string) => folders.get(value.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").toLowerCase());
    const rel = explorerNodeRelPath(node);
    const dir = await askText({
      title: `Move ${node.name}`,
      message: "Leave the folder empty to move it to the top of the project.",
      label: "Folder in the project",
      value: rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "",
      confirmLabel: "Move",
      problem: (value) => (wanted(value) === undefined ? "There is no folder like that in the project." : undefined),
    });
    if (typeof dir === "string" && await moveProjectEntry(rel, wanted(dir) ?? "")) {
      await refreshExplorer();
    }
  }, [refreshExplorer, resourceList]);

  const importDir = useRef("");
  const importInput = useRef<HTMLInputElement>(null);
  const importInto = useCallback((dir: string) => {
    importDir.current = dir;
    importInput.current?.click();
  }, []);

  const importFiles = useCallback(async (dir: string, files: File[]) => {
    if (files.length && (await importFilesInto(dir, files)).length) {
      setExpanded((prev) => ({ ...prev, [dir]: true }));
      await refreshExplorer();
    }
  }, [refreshExplorer]);

  const [dropDir, setDropDir] = useState<string | undefined>(undefined);
  const rowDrag: RowDrag = (node) => {
    const rel = explorerNodeRelPath(node);
    const dir = explorerTargetDir(node);
    const takes = (e: React.DragEvent) =>
      e.dataTransfer.types.includes(DRAG_TYPE) || e.dataTransfer.types.includes("Files");
    const mayMove = !isExplorerRootNode(node) && !isProtectedExplorerPath(rel);
    return {
      draggable: mayMove,
      onDragStart: (e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData(DRAG_TYPE, rel);
      },
      onDragOver: (e) => {
        if (!takes(e) || isProtectedExplorerPath(dir)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = e.dataTransfer.types.includes(DRAG_TYPE) ? "move" : "copy";
        if (dropDir !== dir) setDropDir(dir);
      },
      onDragLeave: () => setDropDir(undefined),
      onDragEnd: () => setDropDir(undefined),
      onDrop: (e) => {
        if (!takes(e) || isProtectedExplorerPath(dir)) return;
        e.preventDefault();
        setDropDir(undefined);
        const moved = e.dataTransfer.getData(DRAG_TYPE);
        if (moved) {
          void moveProjectEntry(moved, dir).then((ok) => (ok ? refreshExplorer() : undefined));
          return;
        }
        void importFiles(dir, Array.from(e.dataTransfer.files));
      },
    };
  };

  const [filter, setFilter] = useState("");
  const [found, setFound] = useState<FileBrowserNode[]>([]);
  useEffect(() => {
    const query = filter.trim();
    if (!query) {
      setFound([]);
      return;
    }
    let live = true;
    void Promise.all(resourceList.map((root) => root.searchFor(query))).then((lists) => {
      if (live) setFound(lists.flat());
    });
    return () => { live = false; };
  }, [filter, resourceList]);

  const onNodeContextMenu = useCallback(
    (event: React.MouseEvent, node: FileBrowserNode) => {
      const isRoot = isExplorerRootNode(node);
      const isFolder = node.type === "group";
      const rel = explorerNodeRelPath(node);
      const protectedPath = isRoot || isProtectedExplorerPath(rel);
      const nodeExt = (node.name?.split(".").pop() || "").toLowerCase();
      const canOpenWithGff = !isFolder && !!node.data?.path && GFF_LIKE_EXTENSIONS.has(nodeExt);
      const canOpenWithHex = !isFolder && !!node.data?.path;
      const targetDir = explorerTargetDir(node);

      const items: ContextMenuItem[] = [
        {
          id: "new-file",
          label: "New File...",
          onClick: () => { void createFileAt(targetDir); },
        },
        {
          id: "new-folder",
          label: "New Folder...",
          onClick: () => { void createFolderAt(targetDir); },
        },
      ];
      items.push({
        id: "import-files",
        label: "Import Files...",
        onClick: () => importInto(targetDir),
      });
      if (isRoot) {
        items.push(
          {
            id: "import-module",
            label: "Import Module...",
            onClick: () => openImportModuleWizard(),
          },
          {
            id: "refresh",
            label: "Refresh",
            onClick: () => { void runRefreshExplorer(); },
          },
          {
            id: "compile-all",
            label: "Compile All Scripts",
            onClick: () => { void runBulkCompileAllNss(); },
          },
        );
      }
      const deleted = canUndoDelete();
      if (deleted) {
        items.push({
          id: "undo-delete",
          label: `Undo Delete ${deleted.split("/").pop()}`,
          onClick: () => { void undoDelete().then((ok) => (ok ? refreshExplorer() : undefined)); },
        });
      }

      if (!isFolder && node.data?.path) {
        items.push(
          { id: "sep-open", separator: true },
          {
            id: "open",
            label: "Open",
            onClick: () => {
              FileTypeManager.onOpenResource(
                new EditorFile({
                  path: node.data.path,
                  useProjectFileSystem: true,
                }),
              );
            },
          },
        );
        if (/\.mdl$/i.test(node.data.path)) {
          items.push({
            id: "open-with-designer",
            label: "Open in Spell Designer",
            onClick: () => TabSpellDesignerState.OpenFile(new EditorFile({ path: node.data!.path, useProjectFileSystem: true })),
          });
        }
        if (canOpenWithGff) {
          items.push({
            id: "open-with-gff",
            label: "Open with GFF",
            onClick: () => {
              ForgeState.tabManager.addTab(
                new TabGFFEditorState({
                  editorFile: new EditorFile({
                    path: node.data!.path,
                    useProjectFileSystem: true,
                  }),
                }),
              );
            },
          });
        }
        if (canOpenWithHex) {
          items.push({
            id: "open-with-hex",
            label: "Open in Hex Editor",
            onClick: () => {
              FileTypeManager.openHexEditor({
                path: node.data!.path,
                useProjectFileSystem: true,
              });
            },
          });
        }
      }

      items.push(
        { id: "sep-copy", separator: true },
        {
          id: "copy-path",
          label: "Copy Path",
          onClick: () => { void copyTextToClipboard(explorerCopyPath(node, ProjectFileSystem.rootDirectoryPath)); },
        },
        {
          id: "copy-relative-path",
          label: "Copy Relative Path",
          onClick: () => { void copyTextToClipboard(explorerCopyRelativePath(node)); },
        },
        { id: "sep-mutate", separator: true },
        ...(isFolder ? [] : [
          {
            id: "find-uses",
            label: "Where Is This Used?",
            onClick: () => TabSearchState.FindUses(node.name),
          },
          {
            id: "duplicate",
            label: "Duplicate...",
            disabled: protectedPath,
            onClick: () => { void duplicateNode(node); },
          },
        ]),
        {
          id: "rename",
          label: "Rename...",
          disabled: protectedPath,
          onClick: () => { void renameNode(node); },
        },
        {
          id: "move",
          label: "Move to Folder...",
          disabled: protectedPath,
          onClick: () => { void moveNode(node); },
        },
        {
          id: "delete",
          label: "Delete...",
          disabled: protectedPath,
          onClick: () => { void deleteNode(node); },
        },
      );

      showContextMenu(event.clientX, event.clientY, items);
    },
    [createFileAt, createFolderAt, deleteNode, duplicateNode, importInto, moveNode, refreshExplorer, renameNode, showContextMenu],
  );

  useEffectOnce(() => {
    const tab = props.tab as TabProjectExplorerState;
    if (tab) {
      tab.onReload = () => {
        setResourceList([...TabProjectExplorerState.Resources]);
        if (!ForgeState.project) {
          void refreshVirtualProjects();
        }
      };
      setResourceList([...TabProjectExplorerState.Resources]);
    }
    ForgeState.addEventListener("onRecentProjectsUpdated", refreshVirtualProjects);
    void refreshVirtualProjects();
    return () => {
      ForgeState.removeEventListener("onRecentProjectsUpdated", refreshVirtualProjects);
    };
  });

  const handleOpenProject = () => {
    Project.OpenByDirectory();
  };

  const handleNewProject = () => {
    const newProjectModalState = new ModalNewProjectState();
    ForgeState.modalManager.addModal(newProjectModalState);
    newProjectModalState.open();
  };

  const restoreVirtualProject = async (entry: ListedVirtualProjectFolder) => {
    if (restoringName || ForgeState.project) {
      return;
    }
    setRestoringName(entry.name);
    try {
      const opened = await Project.OpenRecent(new RecentProject({
        name: entry.name,
        handle: entry.handle,
        virtual: true,
      }));
      if (!opened) await refreshVirtualProjects();
    } finally {
      setRestoringName(null);
    }
  };

  const deleteVirtualProject = async (entry: ListedVirtualProjectFolder) => {
    if (restoringName || ForgeState.project) {
      return;
    }
    if (!(await askConfirm({
      title: `Delete the project "${entry.name}"?`,
      message: "Every file in it is deleted from this browser. This cannot be undone.",
      confirmLabel: "Delete",
      danger: true,
    }))) {
      return;
    }
    setRestoringName(entry.name);
    try {
      const deleted = await deleteStoredVirtualProjectFolder(entry.name);
      if (!deleted) {
        notifyError(`Could not delete "${entry.name}".`);
        return;
      }
      await ForgeState.removeRecentProject(new RecentProject({
        name: entry.name,
        handle: entry.handle,
        virtual: true,
      }));
      await refreshVirtualProjects();
    } finally {
      setRestoringName(null);
    }
  };

  const runBulkCompileAllNss = async () => {
    if (bulkRunning) return;
    setBulkRunning(true);
    ForgeState.loaderShow('Compiling scripts...');
    try {
      const outcome = await compileAllNssInProject();
      const modal = new ModalBulkNSSCompileResultsState(outcome);
      modal.attachToModalManager(ForgeState.modalManager);
      modal.open();
    } finally {
      ForgeState.loaderHide();
      setBulkRunning(false);
    }
  };

  const runRefreshExplorer = async () => {
    if (refreshing || !ForgeState.project) return;
    setRefreshing(true);
    try {
      await TabProjectExplorerState.GenerateResourceList(ForgeState.projectExplorerTab);
    } finally {
      setRefreshing(false);
    }
  };

  const hasProject = !!ForgeState.project;
  if (!hasProject) {
    const canListVirtual = isOriginPrivateFileSystemAvailable() || virtualProjects.length > 0;
    return (
      <div className="project-explorer-welcome">
        <div className="project-explorer-welcome__message">
          No project is currently open.
        </div>
        <div className="project-explorer-welcome__actions">
          <ForgeButton variant="primary" onClick={handleNewProject}>
            New Project
          </ForgeButton>
          <ForgeButton variant="primary" onClick={handleOpenProject}>
            Open Project
          </ForgeButton>
        </div>
        {canListVirtual ? (
          <div className="project-explorer-welcome__virtual">
            <h2 className="project-explorer-welcome__virtual-title">Virtual Projects</h2>
            {virtualProjects.length > 0 ? (
              <ul className="project-explorer-welcome__virtual-list">
                {virtualProjects.map((entry) => (
                  <li key={entry.name} className="project-explorer-welcome__virtual-row">
                    <button
                      type="button"
                      className="project-explorer-welcome__virtual-item"
                      disabled={!!restoringName}
                      title={`Restore ${entry.name}`}
                      onClick={() => { void restoreVirtualProject(entry); }}
                    >
                      <i className="fa-solid fa-folder" aria-hidden="true" />
                      <span className="project-explorer-welcome__virtual-name">{entry.name}</span>
                      <span className="project-explorer-welcome__virtual-action">
                        {restoringName === entry.name ? "Working..." : "Restore"}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="project-explorer-welcome__virtual-delete"
                      disabled={!!restoringName}
                      title={`Delete ${entry.name}`}
                      aria-label={`Delete ${entry.name}`}
                      onClick={() => { void deleteVirtualProject(entry); }}
                    >
                      <i className="fa-solid fa-xmark" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="project-explorer-welcome__virtual-hint">
                Virtual folders created in this browser are kept here so you can restore them later.
              </p>
            )}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="project-explorer">
      <div className="project-explorer__bar">
        <ForgeInput
          type="search"
          value={filter}
          placeholder="Filter project files"
          aria-label="Filter project files"
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFilter(e.target.value)}
        />
        <div className="project-explorer__tools" role="toolbar" aria-label="Project files">
          {([
            ["New file", "fa-file-circle-plus", () => { void createFileAt(""); }, false],
            ["New folder", "fa-folder-plus", () => { void createFolderAt(""); }, false],
            ["Import files", "fa-file-import", () => importInto(""), false],
            ["Compile all scripts", "fa-hammer", () => { void runBulkCompileAllNss(); }, bulkRunning],
            ["Refresh", "fa-rotate-right", () => { void runRefreshExplorer(); }, refreshing],
          ] as const).map(([label, icon, run, busy]) => (
            <button key={label} type="button" className="project-explorer__tool" title={label} aria-label={label} disabled={busy} onClick={run}>
              <i className={`fa-solid ${icon}`} aria-hidden="true" />
            </button>
          ))}
        </div>
        <input
          ref={importInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            // The same file can be picked again later.
            e.target.value = "";
            void importFiles(importDir.current, files);
          }}
        />
      </div>
      <div className="project-explorer__tree scroll-container">
        {filter.trim() ? (
          found.length ? (
            <ForgeTreeView>
              {found.map((node) => (
                <ListItemNode
                  key={node.id}
                  id={`found:${explorerNodeRelPath(node)}`}
                  name={node.name}
                  labelContent={(
                    <span title={explorerNodeRelPath(node)}>
                      {node.name}
                      <span className="project-explorer__source">{explorerTargetDir(node)}</span>
                    </span>
                  )}
                  onContextMenu={(e) => onNodeContextMenu(e, node)}
                  onDoubleClick={() => FileTypeManager.onOpenResource(new EditorFile({ path: node.data.path, useProjectFileSystem: true }))}
                />
              ))}
            </ForgeTreeView>
          ) : (
            <p className="project-explorer__empty" role="status">No file in this project is named like that.</p>
          )
        ) : null}
        <ForgeTreeView>
          {(filter.trim() ? [] : resourceList).map((root: FileBrowserNode) => (
            <ExplorerTreeBranch
              key={`root-${root.id}`}
              node={root}
              expanded={expanded}
              setExpanded={setExpanded}
              depth={0}
              onNodeContextMenu={onNodeContextMenu}
              rowDrag={rowDrag}
              dropDir={dropDir}
            />
          ))}
        </ForgeTreeView>
      </div>
      {ContextMenuComponent}
    </div>
  );
};
