import { notifyError } from "@apps/forge/messages/ForgeMessages";
import React, { useCallback, useMemo, useRef, useState } from "react";
import { TabResourceExplorerState } from "@apps/forge/states/tabs";
import { useEffectOnce } from "@apps/forge/helpers/useEffectOnce";
import { BaseTabProps } from "@apps/forge/interfaces/BaseTabProps";
import { FileTypeManager } from "@apps/forge/FileTypeManager";
import { EditorFile } from "@apps/forge/EditorFile";
import { ForgeProgress, ForgeInput, ForgeInputGroup, ForgeButton } from "@apps/forge/components/ui";
import { executeCommand } from "@apps/forge/commands/forgeCommands";
import  "@/apps/forge/components/tabs/tab-resource-explorer/TabResourceExplorer.scss";
import { FileBrowserNode } from "@apps/forge/FileBrowserNode";
import { ForgeTreeView } from "@apps/forge/components/tree-view/ForgeTreeView";
import { ResourceListNode } from "@apps/forge/components/tree-view/ResourceListNode";
import { useContextMenu, ContextMenuItem } from "@apps/forge/components/common/ContextMenu";
import { promptForDirectory, fileExists, writeFile, ArchiveReadCache, createThrottledProgress, createConcurrencyGate, WRITE_CONCURRENCY } from "@apps/forge/helpers/AssetExtraction";
import { whileExporting } from "@apps/forge/helpers/runningExports";
import { createProgressModal, showExtractionResults } from "@apps/forge/helpers/AssetExtraction";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { TabSearchState } from "@apps/forge/states/tabs/TabSearchState";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { copyResources, withCompanions, type CopyDestination } from "@apps/forge/helpers/copyResources";
import { TabERFEditorState, TabGFFEditorState, TabSSFEditorState, TabTLKEditorState } from "@apps/forge/states/tabs";


export interface TabResourceExplorerProps extends BaseTabProps {
  tab: TabResourceExplorerState;
  nodes: FileBrowserNode[];
}

export const TabResourceExplorer = function(props: TabResourceExplorerProps){
  const [resourceList, setResourceList] = useState<FileBrowserNode[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [visibleItems, setVisibleItems] = useState<FileBrowserNode[]>([]);
  const [currentPage, setCurrentPage] = useState<number>(0);
  const [hasGameData, setHasGameData] = useState(ForgeState.hasGameData);
  const ITEMS_PER_PAGE = 100; // Virtual scrolling chunk size
  const { showContextMenu, ContextMenuComponent } = useContextMenu();
  /** What the list shows the results of; empty when it shows the whole tree. */
  const [searched, setSearched] = useState('');
  const searchRef = useRef<{ id: number; query: string; timer?: ReturnType<typeof setTimeout> }>({ id: 0, query: '' });

  const joinRelativePath = (...parts: string[]) => {
    return parts
      .filter(Boolean)
      .join('/')
      .replace(/\/+/g, '/')
      .replace(/^\/+|\/+$/g, '');
  };

  const collectNodeResources = useCallback(async (node: FileBrowserNode, basePath = ''): Promise<Array<{ relativePath: string; path: string }>> => {
    await node.ensureChildren();
    if (node.type === 'resource' && node.data?.path) {
      return [{
        relativePath: joinRelativePath(basePath, node.name),
        path: node.data.path,
      }];
    }

    const nextBase = node.type === 'group' ? joinRelativePath(basePath, node.name) : basePath;
    let results: Array<{ relativePath: string; path: string }> = [];
    for (const child of node.nodes || []) {
      results = results.concat(await collectNodeResources(child, nextBase));
    }
    return results;
  }, []);

  const exportEntries = useCallback((entries: Array<{ relativePath: string; path: string }>, defaultName: string) => whileExporting(async () => {
    if (!entries.length) {
      notifyError('No exportable resources found.');
      return;
    }

    const target = await promptForDirectory(defaultName);
    if (!target) {
      return;
    }

    const exportedFiles: string[] = [];
    const skippedFiles: string[] = [];
    const failedFiles: string[] = [];
    const progressModal = createProgressModal();
    const total = entries.length;
    const progress = createThrottledProgress((current, tot, message) => {
      progressModal.setProgress(current, tot, message);
    });
    const writeGate = createConcurrencyGate(WRITE_CONCURRENCY);
    const pendingWrites: Promise<void>[] = [];
    const archiveCache = new ArchiveReadCache();

    try {
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const current = i + 1;
        progress(current, total, `Exporting: ${entry.relativePath}`);
        try {
          const exists = await fileExists(entry.relativePath, target);
          if (exists) {
            skippedFiles.push(entry.relativePath);
            continue;
          }

          const buffer = await archiveCache.read(entry.path);
          if (!buffer?.length) {
            failedFiles.push(entry.relativePath);
            continue;
          }

          await writeGate.acquire();
          pendingWrites.push((async () => {
            try {
              await writeFile(entry.relativePath, buffer, target);
              exportedFiles.push(entry.relativePath);
            } catch (e) {
              console.error('Resource export failed for', entry.relativePath, e);
              failedFiles.push(entry.relativePath);
            } finally {
              writeGate.release();
            }
          })());
        } catch (e) {
          console.error('Resource export failed for', entry.relativePath, e);
          failedFiles.push(entry.relativePath);
        }
      }
      await Promise.all(pendingWrites);
    } finally {
      progress.flush();
      await archiveCache.dispose();
      showExtractionResults({
        modelName: defaultName,
        modelCount: 0,
        textureCount: 0,
        exportedFiles,
        skippedFiles,
        failedFiles,
      }, progressModal);
    }
  }), []);

  const handleExportNode = useCallback(async (node: FileBrowserNode) => {
    const baseName = (node.name || 'resource-export').replace(/[\\/:*?"<>|]/g, '_');
    if (node.type === 'resource') {
      await exportEntries([{ relativePath: node.name, path: node.data?.path }], baseName);
      return;
    }
    await exportEntries(await collectNodeResources(node), baseName);
  }, [collectNodeResources, exportEntries]);

  const handleExportAllFromNode = useCallback(async (node: FileBrowserNode) => {
    const exportRoot = node.type === 'resource' && node.parent ? node.parent : node;
    const baseName = (exportRoot.name || 'resource-export').replace(/[\\/:*?"<>|]/g, '_');
    await exportEntries(await collectNodeResources(exportRoot), baseName);
  }, [collectNodeResources, exportEntries]);

  const copyNode = useCallback(async (node: FileBrowserNode, destination: CopyDestination) => {
    const files = (await collectNodeResources(node))
      .map((entry) => ({ name: entry.relativePath.split('/').pop() as string, path: entry.path }));
    if ((await copyResources(withCompanions(files), destination)).length && destination === 'override') {
      await TabResourceExplorerState.RefreshOverride();
    }
  }, [collectNodeResources]);

  const onNodeContextMenu = useCallback((event: React.MouseEvent, node: FileBrowserNode) => {
    const nodeExt = (node.name?.split('.').pop() || '').toLowerCase();
    const gffLikeExtensions = new Set([
      'are', 'bic', 'dlg', 'fac', 'git', 'gff', 'ifo', 'jrl', 'res',
      'utc', 'utd', 'ute', 'uti', 'utm', 'utp', 'uts', 'utt', 'utw'
    ]);
    const canOpenWithGff = node.type === 'resource' && !!node.data?.path && gffLikeExtensions.has(nodeExt);
    const canOpenWithSsf = node.type === 'resource' && !!node.data?.path && nodeExt === 'ssf';
    const canOpenWithTlk = node.type === 'resource' && !!node.data?.path && nodeExt === 'tlk';
    const canOpenWithHex = !!node.data?.path && (node.type === 'resource' || !!node.data?.saveGameFolder);
    const canOpenWithErf = !!node.data?.path && (
      !!node.data?.saveGameFolder ||
      (node.type === 'resource' && (nodeExt === 'sav' || nodeExt === 'erf' || nodeExt === 'hak' || nodeExt === 'mod' || nodeExt === 'rim'))
    );

    const items: ContextMenuItem[] = [
      {
        id: 'export-node',
        label: 'Export...',
        onClick: () => {
          void handleExportNode(node);
        },
      },
      {
        id: 'export-all',
        label: node.type === 'resource' ? `Export All in "${node.parent?.name}"...` : 'Export All...',
        disabled: node.type === 'resource' && !node.parent,
        onClick: () => {
          void handleExportAllFromNode(node);
        },
      },
    ];
    // On a folder both would do the same.
    if (node.type !== 'resource') items.shift();

    if (node.type !== 'resource' || node.data?.path) {
      const all = node.type === 'resource' ? '' : 'All ';
      items.unshift(
        {
          id: 'copy-to-project',
          label: ProjectFileSystem.hasRoot() ? `Copy ${all}to Project` : `Copy ${all}to Project (open a project first)`,
          disabled: !ProjectFileSystem.hasRoot(),
          onClick: () => { void copyNode(node, 'project'); },
        },
        {
          id: 'copy-to-override',
          label: `Copy ${all}to Override`,
          onClick: () => { void copyNode(node, 'override'); },
        },
        { id: 'sep-copy', separator: true },
      );
    }

    if (node.type === 'resource') {
      items.push(
        { id: 'sep-uses', separator: true },
        { id: 'find-uses', label: 'Where Is This Used?', onClick: () => TabSearchState.FindUses(node.name) },
      );
    }

    if (canOpenWithGff) {
      items.push(
        { id: 'sep-open-with-gff', separator: true },
        {
          id: 'open-with-gff',
          label: 'Open with GFF',
          onClick: () => {
            ForgeState.tabManager.addTab(new TabGFFEditorState({
              editorFile: new EditorFile({
                path: node.data.path,
                useGameFileSystem: true,
              }),
            }));
          },
        }
      );
    }

    if (canOpenWithSsf) {
      items.push(
        { id: 'sep-open-with-ssf', separator: true },
        {
          id: 'open-with-ssf',
          label: 'Open with Sound Set Editor',
          onClick: () => {
            ForgeState.tabManager.addTab(new TabSSFEditorState({
              editorFile: new EditorFile({
                path: node.data.path,
                useGameFileSystem: true,
              }),
            }));
          },
        }
      );
    }

    if (canOpenWithTlk) {
      items.push(
        { id: 'sep-open-with-tlk', separator: true },
        {
          id: 'open-with-tlk',
          label: 'Open with TLK Editor',
          onClick: () => {
            ForgeState.tabManager.addTab(new TabTLKEditorState({
              editorFile: new EditorFile({
                path: node.data.path,
                useGameFileSystem: true,
              }),
            }));
          },
        }
      );
    }

    if (canOpenWithErf) {
      items.push(
        { id: 'sep-open-with-erf', separator: true },
        {
          id: 'open-with-erf',
          label: 'Open as Archive',
          onClick: () => {
            ForgeState.tabManager.addTab(new TabERFEditorState({
              editorFile: new EditorFile({
                path: node.data.path,
                useGameFileSystem: true,
              }),
            }));
          },
        },
      );
    }

    if (canOpenWithHex) {
      items.push(
        { id: 'sep-open-with-hex', separator: true },
        {
          id: 'open-with-hex',
          label: 'Open in hex editor',
          onClick: () => {
            FileTypeManager.openHexEditor({
              path: node.data!.path,
              useGameFileSystem: true,
            });
          },
        },
      );
    }

    showContextMenu(event.clientX, event.clientY, items);
  }, [handleExportNode, handleExportAllFromNode, copyNode, showContextMenu]);

  const onNodeToggle = useCallback(async (node: FileBrowserNode) => {
    await node.ensureChildren();
    if (node.data?.lazyArchive && !node.data?.lazyLoaded) {
      await TabResourceExplorerState.ExpandLazyArchiveNode(node);
    }
  }, []);

  useEffectOnce(() => {
    const tab = props.tab as TabResourceExplorerState;
    if(tab){
      tab.onReload = () => {
        void search(searchRef.current.query);
      }
    }
    const onGameData = () => setHasGameData(ForgeState.hasGameData);
    ForgeState.addEventListener("onGameDataChanged", onGameData);
    return () => {
      ForgeState.removeEventListener("onGameDataChanged", onGameData);
    };
  });

  const search = useCallback(async (value: string) => {
    // A newer search, or a tree that was reloaded, drops this one's results.
    const searchId = ++searchRef.current.id;
    let found: FileBrowserNode[] = TabResourceExplorerState.Resources;
    if (value.length) {
      try {
        found = (await Promise.all(TabResourceExplorerState.Resources.map((node) => node.searchFor(value)))).flat();
      } catch (error) {
        console.error('Search error:', error);
        found = [];
      }
      if (searchId !== searchRef.current.id) return;
    }
    setSearched(value);
    updateVisibleItems(found);
    setLoading(false);
  }, []);

  const onSearchInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value.trim();
    clearTimeout(searchRef.current.timer);
    searchRef.current.query = value;
    setLoading(true);
    searchRef.current.timer = setTimeout(() => { void search(value); }, 300);
  }, [search]);

  // Handle pagination for large lists
  const updateVisibleItems = useCallback((items: FileBrowserNode[]) => {
    setResourceList(items);
    setCurrentPage(0);
    setVisibleItems(items.slice(0, ITEMS_PER_PAGE));
  }, [ITEMS_PER_PAGE]);

  const loadMoreItems = useCallback(() => {
    const nextPage = currentPage + 1;
    const startIndex = nextPage * ITEMS_PER_PAGE;
    const endIndex = startIndex + ITEMS_PER_PAGE;
    const newItems = resourceList.slice(startIndex, endIndex);
    
    if (newItems.length > 0) {
      setVisibleItems(prev => [...prev, ...newItems]);
      setCurrentPage(nextPage);
    }
  }, [currentPage, resourceList, ITEMS_PER_PAGE]);

  // Memoize the resource list rendering to prevent unnecessary re-renders
  const resourceListItems = useMemo(() => {
    return visibleItems.map((node: FileBrowserNode) => (
      <ResourceListNode
        key={node.id}
        node={node}
        depth={0}
        onContextMenu={onNodeContextMenu}
        onToggleNode={onNodeToggle}
        showSource={!!searched}
      />
    ));
  }, [visibleItems, searched, onNodeContextMenu, onNodeToggle]);
  
  return (
    <div className="resource-explorer">
      <div className="resource-explorer__search">
        <ForgeInputGroup>
          <ForgeInputGroup.Text>
            <i className="fa-solid fa-magnifying-glass" />
          </ForgeInputGroup.Text>
          <ForgeInput
            type="search"
            placeholder="Search game files"
            aria-label="Search game files"
            onChange={onSearchInput}
          />
        </ForgeInputGroup>
      </div>

      {loading ? (
        <div className="resource-explorer__progress">
          <ForgeProgress striped animated={true} value={100} label="Searching..." />
        </div>
      ) : !hasGameData && resourceList.length === 0 ? (
        <div className="resource-explorer__empty">
          <p>No game directory is loaded. Open your game directory to browse resources and level up your editing experience.</p>
          <ForgeButton
            size="sm"
            variant="secondary"
            onClick={() => { void executeCommand("forge.file.loadGameData"); }}
          >
            Load Game Directory…
          </ForgeButton>
        </div>
      ) : searched && resourceList.length === 0 ? (
        <div className="resource-explorer__empty" role="status">
          <p>No game file is named like &ldquo;{searched}&rdquo;. Use * and ? to match part of a name, such as <code>p_*.utc</code>.</p>
        </div>
      ) : (
        <div className="resource-explorer__tree">
          {searched ? (
            <p className="resource-explorer__count" role="status">
              {resourceList.length.toLocaleString()} {resourceList.length === 1 ? 'file' : 'files'}
            </p>
          ) : null}
          <ForgeTreeView>
            {resourceListItems}
          </ForgeTreeView>
          {resourceList.length > visibleItems.length && (
            <div className="resource-explorer__load-more">
              <button
                className="forge-btn forge-btn--sm"
                onClick={loadMoreItems}
              >
                Load More ({resourceList.length - visibleItems.length} remaining)
              </button>
            </div>
          )}
        </div>
      )}
      {ContextMenuComponent}
    </div>
  );

};

