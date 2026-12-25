import React, { useEffect, useRef, useState } from "react";
import { useTabManager } from "@apps/forge/context/TabManagerContext";
import { TabState } from "@apps/forge/states/tabs";

export interface TabButtonProps {
  tab: TabState;
  index: number;
  onContextMenu?: (e: React.MouseEvent<HTMLLIElement>, tab: TabState, index: number) => void;
  onDragStart?: (e: React.DragEvent<HTMLLIElement>, index: number) => void;
  onDragOver?: (e: React.DragEvent<HTMLLIElement>, index: number) => void;
  onDrop?: (e: React.DragEvent<HTMLLIElement>, index: number) => void;
  onDragEnd?: (e: React.DragEvent<HTMLLIElement>) => void;
  dragStateClassName?: string;
}

export const TabButton = function(props: TabButtonProps) {

  const tab: TabState = props.tab;
  const index = props.index;
  const [tabName, setTabName] = useState<string>(tab.tabName);
  const [dirty, setDirty] = useState<boolean>(!!tab.file?.unsaved_changes);

  //tabManager
  const tabManager = useTabManager();
  const [selectedTab, setSelectedTab] = tabManager.selectedTab;
  
  useEffect( () => {
    // console.log('tabName', tab.tabName);
  }, [tabName]);

  const onTabNameChange = () => {
    setTabName(tab.tabName);
    setDirty(!!tab.file?.unsaved_changes);
  };

  const onSaveStateChanged = () => {
    setDirty(!!tab.file?.unsaved_changes);
  };

  useEffect(() => {
    tab.addEventListener('onTabNameChange', onTabNameChange);
    tab.file?.addEventListener('onSaveStateChanged', onSaveStateChanged);
    setDirty(!!tab.file?.unsaved_changes);
    return () => {
      tab.removeEventListener('onTabNameChange', onTabNameChange);
      tab.file?.removeEventListener('onSaveStateChanged', onSaveStateChanged);
    }
  }, [tab, tab.file]);

  // A crowded strip scrolls: keep the open tab in view.
  const active = tab.getTabManager()?.currentTab == tab;
  const itemRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if(active) itemRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active]);

  const onTabClick = (e: React.MouseEvent<HTMLLIElement>) => {
    e.preventDefault();
    tab.show();
    setSelectedTab(tab);
  }

  const onTabCloseClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    tab.remove();
  }

  return (
    <li
      ref={itemRef}
      role="presentation"
      title={tab.file?.toReferenceURI?.() ?? tabName}
      className={`forge-tab ${active ? `active` : ''} ${props.dragStateClassName || ''}`}
      onClick={onTabClick}
      onMouseDown={(e) => { if(e.button === 1) e.preventDefault(); }}
      onAuxClick={(e) => { if(e.button === 1 && tab.isClosable) void tab.remove(); }}
      onContextMenu={(e) => props.onContextMenu?.(e, tab, index)}
      draggable
      onDragStart={(e) => props.onDragStart?.(e, index)}
      onDragOver={(e) => props.onDragOver?.(e, index)}
      onDrop={(e) => props.onDrop?.(e, index)}
      onDragEnd={(e) => props.onDragEnd?.(e)}
    >
      <button
        type="button"
        role="tab"
        className="forge-tab__name"
        data-tab-id={tab.id}
        aria-selected={active}
        aria-controls={`tab-panel-${tab.id}`}
        tabIndex={active ? 0 : -1}
      >
        {dirty ? <span className="dirty-dot" role="img" aria-label="Unsaved: " /> : null}
        {tab === tab.getTabManager()?.sideTab ? <span className="fa-solid fa-table-columns forge-tab__side" title="Shown on the right" aria-hidden="true" /> : null}
        <span>{tabName}</span>
      </button>
      {(
        tab.isClosable ? (
          <button type="button" className="close" tabIndex={-1} aria-label={`Close ${tabName}`} onClick={onTabCloseClick}>
            <span className="fa-solid fa-xmark" aria-hidden="true"></span>
          </button>
        ) : (<></>)
      )}
    </li>
  );

}

export default TabButton;