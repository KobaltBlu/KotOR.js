import React, { useState, useCallback, memo, useMemo, useEffect, CSSProperties } from "react";
import { createPortal } from "react-dom";
import { SceneGraphNode, SceneGraphNodeEventListenerTypes } from "@apps/forge/SceneGraphNode";
import { SceneGraphTreeViewManager } from "@apps/forge/managers/SceneGraphTreeViewManager";
import { ForgeTreeView } from "@apps/forge/components/tree-view/ForgeTreeView";
import { ListItemNode } from "@apps/forge/components/tree-view/ListItemNode";
import type { TabModuleEditorState } from "@apps/forge/states/tabs/TabModuleEditorState";
import { ForgeGameObject } from "@apps/forge/module-editor/ForgeGameObject";
import { useContextMenu, type ContextMenuItem } from "@apps/forge/components/common/ContextMenu";
import { selectionMenuItems } from "@apps/forge/components/tabs/tab-module-editor/selectionMenuItems";
import { GroupType } from "@apps/forge/UI3DRenderer";
import * as KotOR from "@apps/forge/KotOR";

export interface SceneGraphTreeViewProps {
  manager: SceneGraphTreeViewManager;
  /** Overrides default 350px list height (e.g. side panels with their own scroll host). */
  listStyle?: CSSProperties;
  filter?: string;
  /** When set, only show this group type (and its children). */
  typeFilter?: GroupType | '';
  tab?: TabModuleEditorState;
  /** Right-click items for rows that aren't module objects (e.g. a model's nodes). */
  nodeMenu?: (node: SceneGraphNode) => ContextMenuItem[] | undefined;
  /** Rows that can be dragged onto other rows, and what dropping one does. */
  nodeDrag?: {
    canDrag: (node: SceneGraphNode) => boolean;
    canDrop: (dragged: SceneGraphNode, target: SceneGraphNode) => boolean;
    drop: (dragged: SceneGraphNode, target: SceneGraphNode) => void;
  };
}

/** The row being dragged (a drag can't carry the object itself). */
let draggedNode: SceneGraphNode | undefined;

export const SceneGraphTreeView = function (props: SceneGraphTreeViewProps) {
  const manager = props.manager;
  const listStyle = props.listStyle;
  const filter = String(props.filter || '').trim().toLowerCase();
  const typeFilter = props.typeFilter || '';
  const [nodes, setNodes] = useState<SceneGraphNode[]>([]);
  const [validationTick, setValidationTick] = useState(0);

  const onBuild = useCallback((built: SceneGraphNode[]) => {
    setNodes([...built]);
  }, []);

  useEffect( () => {
    if(!manager){ return; }
    manager.addEventListener('onBuild', onBuild);
    // onBuild may have run before this component mounted (e.g. UI3DRenderer setCanvas); sync roots now.
    setNodes([...(manager.parentNodes ?? [])]);
    return () => {
      manager.removeEventListener('onBuild', onBuild);
    }
  }, [manager, onBuild]);

  useEffect(() => {
    if(!props.tab){ return; }
    const bump = () => setValidationTick((n) => n + 1);
    props.tab.addEventListener('onSelectionChanged', bump);
    props.tab.addEventListener('onModuleLoaded', bump);
    props.tab.addEventListener('onObjectStateChanged', bump);
    return () => {
      props.tab?.removeEventListener('onSelectionChanged', bump);
      props.tab?.removeEventListener('onModuleLoaded', bump);
      props.tab?.removeEventListener('onObjectStateChanged', bump);
    };
  }, [props.tab]);

  const tagCounts = useMemo(() => {
    void validationTick;
    const counts = new Map<string, number>();
    const area = props.tab?.module?.area;
    if(!area){ return counts; }
    const objects: ForgeGameObject[] = [
      ...area.cameras, ...area.creatures, ...area.doors, ...area.encounters,
      ...area.items, ...area.placeables, ...area.sounds, ...area.stores,
      ...area.triggers, ...area.waypoints,
    ];
    for(let i = 0; i < objects.length; i++){
      const tag = String((objects[i] as any).tag || '').trim().toLowerCase();
      if(tag){
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }
    }
    return counts;
  }, [props.tab, validationTick]);

  return (
    <ForgeTreeView style={listStyle ?? { height: '350px', overflow: 'auto'}}>
    {
      nodes.filter((node) => nodeMatchesFilters(node, filter, typeFilter, manager)).map( (node: SceneGraphNode) => {
        return (
          <SceneGraphTreeViewNode
            manager={manager}
            key={node.id}
            node={node}
            filter={filter}
            typeFilter={typeFilter}
            tab={props.tab}
            tagCounts={tagCounts}
            nodeMenu={props.nodeMenu}
            nodeDrag={props.nodeDrag}
          />
        )
      })
    }
    </ForgeTreeView>
  );
}

function nodeMatchesFilters(
  node: SceneGraphNode,
  filter: string,
  typeFilter: GroupType | '',
  manager?: SceneGraphTreeViewManager
): boolean {
  if(typeFilter && manager){
    for(const [key, groupNode] of manager.groupNodes){
      if(groupNode === node && key !== typeFilter){
        return false;
      }
    }
  }
  if(!filter || node.name.toLowerCase().includes(filter)){
    return true;
  }
  return node.nodes.some((child) => nodeMatchesFilters(child, filter, typeFilter, manager));
}

function validationBadgeFor(
  node: SceneGraphNode,
  tagCounts: Map<string, number>
): { text: string; kind: 'warn' | 'error' } | null {
  const obj = node.data instanceof ForgeGameObject ? node.data : undefined;
  if(!obj){ return null; }
  if(obj.templateResType !== KotOR.ResourceTypes.NA && !String(obj.templateResRef || '').trim()){
    return { text: 'no tpl', kind: 'error' };
  }
  const tag = String((obj as any).tag || '').trim().toLowerCase();
  if(tag && (tagCounts.get(tag) || 0) > 1){
    return { text: 'dup tag', kind: 'warn' };
  }
  return null;
}

export const SceneGraphTreeViewNode = memo(function SceneGraphTreeViewNode(props: any) {
  const manager: SceneGraphTreeViewManager = props.manager;
  const node: SceneGraphNode = props.node;
  const depth: number = props.depth || 0;
  const filter: string = props.filter || '';
  const typeFilter: GroupType | '' = props.typeFilter || '';
  const tab: TabModuleEditorState | undefined = props.tab;
  const tagCounts: Map<string, number> = props.tagCounts || new Map();
  const [nodes, setNodes] = useState<SceneGraphNode[]>([...node.nodes]);
  const [openState, setOpenState] = useState<boolean>(node.open);
  const [isSelected, setIsSelected] = useState<boolean>(node.selected);
  const [render, rerender] = useState<boolean>(false);

  const onNameChange = useCallback(() => {
    rerender(!render);
  }, [render]);

  const onExpandStateChange = useCallback(() => {
    setOpenState(node.open);
  }, [node.open]);

  const onNodesChange = useCallback(() => {
    setNodes([...node.nodes]);
  }, [node]);

  const onSelectStateChange = useCallback(() => {
    setIsSelected(node.selected);
  }, [node]);

  useEffect( () => {
    // Initialize state from current node.nodes
    setNodes([...node.nodes]);
    setOpenState(node.open);
    setIsSelected(node.selected);
    
    node.addEventListener<SceneGraphNodeEventListenerTypes>('onNameChange', onNameChange);
    node.addEventListener<SceneGraphNodeEventListenerTypes>('onExpandStateChange', onExpandStateChange);
    node.addEventListener<SceneGraphNodeEventListenerTypes>('onNodesChange', onNodesChange);
    node.addEventListener<SceneGraphNodeEventListenerTypes>('onSelectStateChange', onSelectStateChange);
    return () => {
      node.removeEventListener<SceneGraphNodeEventListenerTypes>('onNameChange', onNameChange);
      node.removeEventListener<SceneGraphNodeEventListenerTypes>('onExpandStateChange', onExpandStateChange);
      node.removeEventListener<SceneGraphNodeEventListenerTypes>('onNodesChange', onNodesChange);
      node.removeEventListener<SceneGraphNodeEventListenerTypes>('onSelectStateChange', onSelectStateChange);
    }
  }, [node, onNameChange, onExpandStateChange, onNodesChange, onSelectStateChange]);

  const handleClick = useCallback((event?: React.MouseEvent) => {
    const forge = node.data instanceof ForgeGameObject ? node.data : undefined;
    if(forge && tab){
      // Ctrl/Cmd+click toggles, Shift+click adds, as in the viewport.
      tab.clickSelect(forge, { add: !!event?.shiftKey, toggle: !!(event?.ctrlKey || event?.metaKey) });
      return;
    }
    if(typeof node.onClick === 'function'){
      node.onClick(node);
    }
  }, [node, tab]);

  // While a filter is typed, rows open to show what matched (until collapsed by hand).
  const filtering = !!filter;
  const [collapsedWhileFiltering, setCollapsedWhileFiltering] = useState(false);
  useEffect(() => setCollapsedWhileFiltering(false), [filter]);
  const expanded = filtering ? !collapsedWhileFiltering : openState;

  const handleToggle = useCallback(() => {
    if(filtering){
      setCollapsedWhileFiltering(prev => !prev);
      return;
    }
    setOpenState(prev => !prev);
  }, [filtering]);

  const handleDoubleClick = useCallback(() => {
    const object = node.data?.container ?? node.data;
    if(object){
      manager.context.frameObjects([object]);
    }
  }, [manager, node]);

  const { showContextMenu, ContextMenuComponent } = useContextMenu();

  const nodeMenu = props.nodeMenu as SceneGraphTreeViewProps['nodeMenu'];
  const nodeDrag = props.nodeDrag as SceneGraphTreeViewProps['nodeDrag'];
  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    const forge = node.data instanceof ForgeGameObject ? node.data : undefined;
    if(!forge && nodeMenu){
      const own = nodeMenu(node);
      if(own?.length) showContextMenu(e.clientX, e.clientY, own);
      return;
    }
    if(!forge || !tab) return;
    // Act on the row that was right-clicked, keeping a selection it is part of.
    if(!tab.selectedGameObjects.includes(forge) && tab.selectedGameObject !== forge){
      tab.selectGameObject(forge);
    }
    const items = selectionMenuItems(tab);
    if(items.length) showContextMenu(e.clientX, e.clientY, items);
  }, [node, tab, showContextMenu, nodeMenu]);

  const [dropTarget, setDropTarget] = useState(false);
  const dragProps = nodeDrag ? {
    draggable: nodeDrag.canDrag(node),
    onDragStart: (e: React.DragEvent) => { draggedNode = node; e.dataTransfer.effectAllowed = 'move'; e.stopPropagation(); },
    onDragEnd: () => { draggedNode = undefined; },
    onDragOver: (e: React.DragEvent) => {
      if(!draggedNode || draggedNode === node || !nodeDrag.canDrop(draggedNode, node)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if(!dropTarget) setDropTarget(true);
    },
    onDragLeave: () => setDropTarget(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDropTarget(false);
      const dragged = draggedNode;
      draggedNode = undefined;
      if(dragged && dragged !== node && nodeDrag.canDrop(dragged, node)) nodeDrag.drop(dragged, node);
    },
  } : undefined;

  const handleSelect = useCallback((nodeId: string) => {
    handleClick();
  }, [handleClick]);

  // Memoize child nodes to prevent unnecessary re-renders
  const matchingNodes = useMemo(
    () => nodes.filter((child) => nodeMatchesFilters(child, filter, typeFilter, manager)),
    [nodes, filter, typeFilter, manager],
  );
  const childNodes = useMemo(() => {
    if (!expanded || !matchingNodes.length) return null;
    return matchingNodes.map((child: SceneGraphNode) => (
      <SceneGraphTreeViewNode 
        key={child.id} 
        node={child} 
        manager={manager}
        depth={depth + 1}
        filter={filter}
        typeFilter={typeFilter}
        tab={tab}
        tagCounts={tagCounts}
        nodeMenu={props.nodeMenu}
        nodeDrag={props.nodeDrag}
      />
    ));
  }, [expanded, matchingNodes, manager, depth, filter, typeFilter, tab, tagCounts, props.nodeMenu, props.nodeDrag]);

  const hasChildren = nodes.length > 0;
  const badge = validationBadgeFor(node, tagCounts);

  // Prepare data attributes
  const dataAttributes = {
    'data-path': node.data?.path,
  };

  // Category rows (Creatures, Doors, ...) show how many objects they hold.
  const isCategory = !!tab && depth === 1 && !(node.data instanceof ForgeGameObject);
  const labelContent = badge || isCategory ? (
    <span className="scene-graph-node-label">
      <span>{node.name}</span>
      {isCategory ? (
        <span className="scene-graph-node-count" title={filtering ? `${matchingNodes.length} of ${nodes.length} match` : undefined}>
          {filtering ? `${matchingNodes.length}/${nodes.length}` : nodes.length}
        </span>
      ) : null}
      {badge ? <span className={`scene-graph-node-badge scene-graph-node-badge--${badge.kind}`}>{badge.text}</span> : null}
    </span>
  ) : undefined;

  // Eye and lock toggles: an object's own, or a category's for all it holds.
  const toggleTargets = tab
    ? (node.data instanceof ForgeGameObject
      ? [node.data]
      : (isCategory ? nodes.map((child) => child.data).filter((data): data is ForgeGameObject => data instanceof ForgeGameObject) : []))
    : [];
  const hiddenCount = tab ? toggleTargets.filter((object) => tab.isObjectHidden(object)).length : 0;
  const lockedCount = tab ? toggleTargets.filter((object) => tab.isObjectLocked(object)).length : 0;
  const actions = tab && toggleTargets.length ? (
    <>
      <SceneGraphToggle
        icon={hiddenCount ? 'fa-eye-slash' : 'fa-eye'}
        count={hiddenCount}
        total={toggleTargets.length}
        title={hiddenCount === toggleTargets.length ? 'Show in viewport (Alt+H shows all)' : 'Hide in viewport (H)'}
        onToggle={() => tab.setObjectsHidden(toggleTargets, hiddenCount !== toggleTargets.length)}
      />
      <SceneGraphToggle
        icon={lockedCount ? 'fa-lock' : 'fa-lock-open'}
        count={lockedCount}
        total={toggleTargets.length}
        title={lockedCount === toggleTargets.length ? 'Unlock: clickable in the viewport' : 'Lock: viewport clicks pass through'}
        onToggle={() => tab.setObjectsLocked(toggleTargets, lockedCount !== toggleTargets.length)}
      />
    </>
  ) : undefined;
  const rowHidden = node.data instanceof ForgeGameObject && hiddenCount > 0;

  return (
    <>
    <ListItemNode
      id={node.id.toString()}
      name={node.name}
      hasChildren={hasChildren}
      isExpanded={expanded}
      isSelected={isSelected}
      depth={depth}
      icon={node.icon}
      iconType={hasChildren ? 'folder' : 'file'}
      labelContent={labelContent}
      actions={actions}
      className={[rowHidden ? 'scene-graph-hidden' : '', dropTarget ? 'scene-graph-drop-target' : ''].filter(Boolean).join(' ')}
      dragProps={dragProps}
      onToggle={handleToggle}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      onContextMenu={handleContextMenu}
      onSelect={handleSelect}
      dataAttributes={dataAttributes}
    >
      {childNodes}
    </ListItemNode>
    {ContextMenuComponent ? createPortal(ContextMenuComponent, document.body) : null}
    </>
  );
});

/**
 * A hide or lock toggle on a scene tree row. On a category it shows whether
 * all, some (dimmed) or none of the objects in it are hidden or locked.
 */
function SceneGraphToggle(props: { icon: string; count: number; total: number; title: string; onToggle: () => void }) {
  const state = props.count === 0 ? '' : props.count === props.total ? 'is-on' : 'is-mixed';
  return (
    <button
      type="button"
      className={`scene-graph-toggle ${state}`.trim()}
      title={props.title}
      aria-pressed={props.count === props.total}
      onClick={(event) => { event.stopPropagation(); props.onToggle(); }}
      onDoubleClick={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <i className={`fa-solid ${props.icon}`} aria-hidden />
    </button>
  );
}
