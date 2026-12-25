import React, { useEffect, useRef, useState } from "react";
import TabButton from "@apps/forge/components/tabs/TabButton";
import { useTabManager } from "@apps/forge/context/TabManagerContext";
import { TabState } from "@apps/forge/states/tabs";
import { ContextMenuItem, useContextMenu } from "@apps/forge/components/common/ContextMenu";
import { tabCanOpenAsGff } from "@apps/forge/commands/editorCommandGuards";
import { executeCommand } from "@apps/forge/commands/forgeCommands";

import "./TabManager.scss";

/**
 * Indexes of tabs not wholly inside the strip's visible span, given the
 * strip's left and right edges and each tab's.
 */
export function tabsOutOfView(strip: { left: number; right: number }, items: { left: number; right: number }[]): number[] {
  const hidden: number[] = [];
  items.forEach((item, index) => {
    if(item.left < strip.left - 1 || item.right > strip.right + 1) hidden.push(index);
  });
  return hidden;
}

export interface TabManagerProps {
  renderEmptyState?: () => React.ReactNode;
}

export const TabManager = function(props: TabManagerProps){

  const tabManagerContext = useTabManager();
  const [manager, setTabManager] = tabManagerContext.manager;
  const [tabs, setTabs] = tabManagerContext.tabs;
  const [selectedTab, setSelectedTab] = tabManagerContext.selectedTab;

  const tabsMenuRef = useRef<HTMLUListElement>(null);
  const tabsContainerRef = useRef<HTMLDivElement>(null);
  const dragFromIndexRef = useRef<number>(-1);
  const [dragOverIndex, setDragOverIndex] = useState<number>(-1);
  const { showContextMenu, ContextMenuComponent } = useContextMenu();
  const [hiddenTabs, setHiddenTabs] = useState<number[]>([]);

  useEffect(() => {
    // console.log('tabs', tabs);
  }, [tabs]);

  const syncFromManager = () => {
    setTabs([...(manager?.tabs || [])]);
    setSelectedTab(manager?.currentTab);
  };

  useEffect( () => {
    manager.addEventListener('onTabAdded', syncFromManager);
    manager.addEventListener('onTabRemoved', syncFromManager);
    manager.addEventListener('onTabShow', syncFromManager);
    manager.addEventListener('onTabHide', syncFromManager);
    manager.addEventListener('onTabsReordered', syncFromManager);
    syncFromManager();
    return () => {
      //Destructor
      manager.removeEventListener('onTabAdded', syncFromManager);
      manager.removeEventListener('onTabRemoved', syncFromManager);
      manager.removeEventListener('onTabShow', syncFromManager);
      manager.removeEventListener('onTabHide', syncFromManager);
      manager.removeEventListener('onTabsReordered', syncFromManager);
    }
  }, [manager, setTabs, setSelectedTab])

  const visibleTabs = manager?.tabs || tabs;
  const hasTabs = visibleTabs.length > 0;

  // Which tabs the strip has scrolled out of sight, kept current as it
  // scrolls, resizes or gains and loses tabs.
  useEffect(() => {
    const strip = tabsMenuRef.current;
    if(!strip) return;
    const measure = () => {
      const items = Array.from(strip.querySelectorAll(':scope > li.forge-tab')).map((li) => li.getBoundingClientRect());
      const next = strip.scrollWidth > strip.clientWidth + 1 ? tabsOutOfView(strip.getBoundingClientRect(), items) : [];
      setHiddenTabs((prev) => (prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next));
    };
    measure();
    strip.addEventListener('scroll', measure, { passive: true });
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : undefined;
    observer?.observe(strip);
    return () => {
      strip.removeEventListener('scroll', measure);
      observer?.disconnect();
    };
  }, [visibleTabs.length, tabs, selectedTab]);

  const onOverflowClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const managerTabs: TabState[] = manager?.tabs || [];
    const hidden = new Set(hiddenTabs);
    const entry = (tab: TabState): ContextMenuItem => ({
      id: `overflow-${tab.id}`,
      label: `${tab === selectedTab ? '• ' : ''}${tab.tabName}`,
      onClick: () => { tab.show(); setSelectedTab(tab); },
    });
    const items: ContextMenuItem[] = managerTabs.map((tab, index) => ({ tab, index }))
      .filter(({ index }) => hidden.has(index))
      .map(({ tab }) => entry(tab));
    const shown = managerTabs.map((tab, index) => ({ tab, index })).filter(({ index }) => !hidden.has(index));
    if(items.length && shown.length) items.push({ id: 'overflow-sep', separator: true });
    items.push(...shown.map(({ tab }) => entry(tab)));
    showContextMenu(rect.left, rect.bottom, items);
  };

  const closeOthers = async (tab: TabState) => {
    const managerTabs = [...(manager?.tabs || [])];
    for(let i = 0; i < managerTabs.length; i++){
      const t = managerTabs[i];
      if(t !== tab && t.isClosable){
        // Cancelling one stops the rest.
        if(!(await t.remove())) break;
      }
    }
    tab.show();
    setSelectedTab(tab);
  };

  const closeToRight = async (tab: TabState) => {
    const managerTabs = [...(manager?.tabs || [])];
    const selectedIdx = managerTabs.indexOf(tab);
    if(selectedIdx < 0){ return; }
    for(let i = managerTabs.length - 1; i > selectedIdx; i--){
      const t = managerTabs[i];
      if(t?.isClosable){
        // Cancelling one stops the rest.
        if(!(await t.remove())) break;
      }
    }
    tab.show();
    setSelectedTab(tab);
  };

  const onTabContextMenu = (e: React.MouseEvent<HTMLLIElement>, tab: TabState, tabIndex: number) => {
    e.preventDefault();
    e.stopPropagation();
    tab.show();
    setSelectedTab(tab);

    const managerTabs = manager?.tabs || [];
    const rightTabs = managerTabs.slice(tabIndex + 1).filter((t: TabState) => t.isClosable);
    const closableOthers = managerTabs.filter((t: TabState) => t !== tab && t.isClosable);
    const items: ContextMenuItem[] = [
      {
        id: `close-${tab.id}`,
        label: 'Close',
        shortcut: 'Ctrl/Cmd+W',
        disabled: !tab.isClosable,
        onClick: () => tab.remove(),
      },
      {
        id: `close-others-${tab.id}`,
        label: 'Close Others',
        disabled: closableOthers.length === 0,
        onClick: () => closeOthers(tab),
      },
      {
        id: `close-right-${tab.id}`,
        label: 'Close to the Right',
        disabled: rightTabs.length === 0,
        onClick: () => closeToRight(tab),
      },
    ];
    if (tab.file?.resref) {
      items.push(
        { id: `sep-uses-${tab.id}`, separator: true },
        { id: `uses-${tab.id}`, label: 'Where Is This File Used?', onClick: () => { void executeCommand('forge.edit.findUses'); } },
      );
    }
    if (tabCanOpenAsGff(tab)) {
      items.push({ id: `sep-open-gff-${tab.id}`, separator: true });
      items.push({
        id: `open-gff-${tab.id}`,
        label: 'Open as GFF Editor',
        onClick: () => {
          void executeCommand('forge.file.openAsGff');
        },
      });
    }
    showContextMenu(e.clientX, e.clientY, items);
  };

  const onTabDragStart = (e: React.DragEvent<HTMLLIElement>, tabIndex: number) => {
    e.stopPropagation();
    dragFromIndexRef.current = tabIndex;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(tabIndex));
  };

  const onTabDragOver = (e: React.DragEvent<HTMLLIElement>, tabIndex: number) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    if(dragOverIndex !== tabIndex){
      setDragOverIndex(tabIndex);
    }
  };

  const onTabDrop = (e: React.DragEvent<HTMLLIElement>, tabIndex: number) => {
    e.preventDefault();
    e.stopPropagation();
    const fromIndex = dragFromIndexRef.current;
    dragFromIndexRef.current = -1;
    setDragOverIndex(-1);
    if(fromIndex < 0 || fromIndex === tabIndex){
      return;
    }
    manager.moveTab(fromIndex, tabIndex);
    syncFromManager();
  };

  const onTabDragEnd = () => {
    dragFromIndexRef.current = -1;
    setDragOverIndex(-1);
  };

  return (
    <div id="tabs-container">
      <div className="tabManager">
        <div className="tabs-strip">
        <ul ref={tabsMenuRef} className="tabs-menu">
          {
            visibleTabs.map( (tab: any, index: number) => {
              return <TabButton
                key={tab.id}
                tab={tab}
                index={index}
                onContextMenu={onTabContextMenu}
                onDragStart={onTabDragStart}
                onDragOver={onTabDragOver}
                onDrop={onTabDrop}
                onDragEnd={onTabDragEnd}
                dragStateClassName={dragOverIndex === index ? 'drag-over' : ''}
              ></TabButton>
            })
          }
        </ul>
        {hiddenTabs.length ? (
          <button
            type="button"
            className="tabs-overflow"
            title={`${hiddenTabs.length} more tab${hiddenTabs.length === 1 ? '' : 's'}`}
            aria-label={`Show all tabs (${hiddenTabs.length} out of view)`}
            onClick={onOverflowClick}
          >
            <i className="fa-solid fa-angles-right" aria-hidden="true" />
            <span className="tabs-overflow__count">{hiddenTabs.length}</span>
          </button>
        ) : null}
        </div>
        <div ref={tabsContainerRef} className="tabs tab-content">
          {!hasTabs && typeof props.renderEmptyState === 'function' && props.renderEmptyState()}
          {
            visibleTabs.map( (tab: any) => {
              return (
                <div key={tab.id} className={`tab-pane ${tab.constructor.name} ${tab.visible ? 'active' : ''}`}>
                  {tab.render()}
                </div>
              )
            })
          }
        </div> 
      </div>
      {ContextMenuComponent}
    </div>
  );

}

export default TabManager;
