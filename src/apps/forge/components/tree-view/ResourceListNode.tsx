import React, { useState, useCallback, memo, useMemo } from "react";
import { FileBrowserNode } from "@apps/forge/FileBrowserNode";
import { FileTypeManager } from "@apps/forge/FileTypeManager";
import { EditorFile } from "@apps/forge/EditorFile";
import { ListItemNode } from "@apps/forge/components/tree-view/ListItemNode";

export interface ResourceListNodeProps {
  node: FileBrowserNode;
  depth?: number;
  isSelected?: boolean;
  onSelect?: (node: FileBrowserNode) => void;
  onContextMenu?: (event: React.MouseEvent, node: FileBrowserNode) => void;
  onToggleNode?: (node: FileBrowserNode) => Promise<void> | void;
  /** Say which archive or folder the file is in, for lists without the tree around it. */
  showSource?: boolean;
}

/** Where a file is: "Modules / danm13.rim". */
export function nodeSource(node: FileBrowserNode): string {
  const names: string[] = [];
  const ext = node.name?.split('.').pop()?.toLowerCase();
  for (let parent = node.parent; parent; parent = parent.parent) {
    // Archives list their files under one folder per type, which the name already says.
    if (parent !== node.parent || parent.name?.toLowerCase() !== ext) names.unshift(parent.name);
  }
  return names.join(' / ');
}

export const ResourceListNode = memo(function ResourceListNode(props: ResourceListNodeProps) {
  const { node, depth = 0, isSelected = false, onSelect, onContextMenu, onToggleNode, showSource } = props;
  const [openState, setOpenState] = useState<boolean>(node.open);
  const [loadingChildren, setLoadingChildren] = useState<boolean>(false);

  const hasLazyChildren = node.hasPendingChildren || (!!node.data?.lazyArchive && !node.data?.lazyLoaded);
  const isFolder = hasLazyChildren || (node.nodes && node.nodes.length > 0);
  const hasChildren = isFolder;

  const handleToggle = useCallback(async () => {
    const isExpanding = !openState;
    if (isExpanding && typeof onToggleNode === 'function') {
      setLoadingChildren(true);
      await onToggleNode(node);
      setLoadingChildren(false);
    }
    setOpenState(prev => !prev);
  }, [node, onToggleNode, openState]);

  const handleClick = useCallback(() => {
    if (onSelect) {
      onSelect(node);
    }
  }, [node, onSelect]);

  const handleDoubleClick = useCallback(() => {
    const canOpen = !!node.data?.path && (node.type === 'resource' || !!node.data?.saveGameFolder);
    if (canOpen) {
      FileTypeManager.onOpenResource(
        new EditorFile({
          path: node.data.path,
          useGameFileSystem: true,
        })
      );
    }
  }, [node]);

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    if(typeof onContextMenu === 'function'){
      onContextMenu(e, node);
    }
  }, [node, onContextMenu]);

  const handleSelect = useCallback((nodeId: string) => {
    if (onSelect) {
      onSelect(node);
    }
  }, [node, onSelect]);

  // Memoize child nodes to prevent unnecessary re-renders
  const childNodes = useMemo(() => {
    if (!openState || !hasChildren) return null;
    return node.nodes.map((child: FileBrowserNode) => (
      <ResourceListNode 
        key={child.id} 
        node={child} 
        depth={depth + 1}
        isSelected={false}
        onSelect={onSelect}
        onContextMenu={onContextMenu}
        onToggleNode={onToggleNode}
      />
    ));
  }, [openState, hasChildren, node.nodes, depth, onSelect, onContextMenu, onToggleNode]);

  // Prepare data attributes for the core component
  const dataAttributes = {
    'data-path': node.data?.path,
    'data-resref': node.data?.resref,
    'data-resid': node.data?.resid,
    'data-type': node.data?.type,
    'data-archive': node.data?.archive,
  };

  const source = showSource ? nodeSource(node) : '';

  return (
    <ListItemNode
      id={node.id.toString()}
      name={node.name}
      labelContent={source ? (
        <span title={`${node.name}\n${source}`}>{node.name}<span className="resource-explorer__source">{source}</span></span>
      ) : undefined}
      hasChildren={hasChildren}
      isExpanded={openState}
      isSelected={isSelected}
      isLoading={loadingChildren}
      depth={depth}
      iconType={isFolder ? 'folder' : 'file'}
      fileType={node.name?.split('.').pop()?.toLowerCase()}
      onToggle={handleToggle}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      onContextMenu={handleContextMenu}
      onSelect={handleSelect}
      dataAttributes={dataAttributes}
    >
      {childNodes}
    </ListItemNode>
  );
});