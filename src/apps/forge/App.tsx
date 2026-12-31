import React, { useState, useCallback, useRef } from "react";
import TabManager from "@apps/forge/components/tabs/TabManager";
import { TabManagerProvider } from "@apps/forge/context/TabManagerContext";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { ForgeTitlebar } from "@apps/forge/components/shell/ForgeTitlebar";
import { ForgeMessagesHost } from "@apps/forge/components/shell/ForgeMessagesHost";
import { ForgeStatusBar } from "@apps/forge/components/shell/ForgeStatusBar";
import { MenuTop } from "@apps/forge/components/MenuTop";
import { LayoutContainerProvider } from "@apps/forge/context/LayoutContainerContext";
import { LayoutContainer } from "@apps/forge/components/layout-container/LayoutContainer";
import { ModalChangeGame } from "@apps/forge/components/modal/ModalChangeGame";
import { ModalSettings } from "@apps/forge/components/modal/ModalSettings";
import { ModalAbout } from "@apps/forge/components/modal/ModalAbout";
import { CommandPalette } from "@apps/forge/components/CommandPalette";
import { installForgeKeybindings } from "@apps/forge/commands/forgeKeybindings";
import "@/apps/forge/commands/registerForgeCommands";
import { useEffectOnce } from "@apps/forge/helpers/useEffectOnce";
import { PickedFileHandle } from "@apps/forge/helpers/BrowserFiles";
import { useApp } from "@apps/forge/context/AppContext";
import { ModalManager } from "@apps/forge/components/modal/ModalManager";
import { LoadingScreen } from "@apps/common/components/loading-screen/LoadingScreen";
import { TabQuickStartState } from "@apps/forge/states/tabs/TabQuickStartState";
import { ForgeFloatingMiniPlayer } from "@apps/forge/components/ForgeFloatingMiniPlayer";
import { runCombatReport } from "@apps/forge/combat-sim/runCombatReport";
import { TraskTour } from "@apps/forge/tutorial/TraskTour";
import forgeIcon from "@assets/icons/icon.png";
import * as KotOR from "@/KotOR";

export const App = (props: any) => {

  const appContext = useApp();
  const [appReady, setAppReady] = appContext.appReady;
  const [showLoadingScreen] = appContext.showLoadingScreen;
  const [loadingScreenMessage] = appContext.loadingScreenMessage;
  const [isDragOver, setIsDragOver] = useState(false);
  const [westOpen, setWestOpen] = useState(ForgeState.explorerPaneOpen);
  const dragCounter = useRef(0);
  const isFileDragEvent = (e: React.DragEvent<HTMLDivElement>) => {
    const types = e.dataTransfer?.types;
    return !!types && Array.from(types).includes('Files');
  };


  const beginInit = () => {
    ForgeState.InitializeApp().then( () => {
      onInitComplete();
      // For scripts/combat-report.mjs, which waits until it is here.
      (window as any).runCombatReport = runCombatReport;
    });
  };

  const onInitComplete = () => {
    setAppReady(true);
    setTimeout( () => {
      dispatchEvent( new Event('resize'));
    }, 100);

    // console.log('start');
    // TabResourceExplorerState.GenerateResourceList.then(=> {
    // console.log('end');
    // })
  };

  useEffectOnce( () => {
    if (KotOR.ApplicationProfile.profile) {
      ForgeState.loaderShow();
    }

    ForgeState.VerifyGameDirectory(() => {
      console.log('Game Directory', 'verified');
      beginInit();
    }, () => {
      console.warn('Game Directory', 'not found; starting without game data');
      beginInit();
    });

    return () => {
      //Deconstructor
    }
  });

  useEffectOnce(() => {
    const uninstallKeys = installForgeKeybindings();
    const syncWest = () => setWestOpen(ForgeState.explorerPaneOpen);
    ForgeState.addEventListener("onExplorerPaneToggle", syncWest);
    return () => {
      uninstallKeys();
      ForgeState.removeEventListener("onExplorerPaneToggle", syncWest);
    };
  });

  const onDragEnter = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    if (!isFileDragEvent(e)) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current++;
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setIsDragOver(true);
    }
  }, []);

  const onDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    if (!isFileDragEvent(e)) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current--;
    if (dragCounter.current === 0) {
      setIsDragOver(false);
    }
  }, []);

  const onDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    if (!isFileDragEvent(e)) {
      return;
    }
    // The project tree takes files itself, and shows where they will go.
    if (e.defaultPrevented) {
      setIsDragOver(false);
      return;
    }
    setIsDragOver(true);
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  }, []);

  const onDrop = useCallback(async (e: React.DragEvent<HTMLDivElement>) => {
    if (!isFileDragEvent(e)) {
      return;
    }
    dragCounter.current = 0;
    setIsDragOver(false);
    if (e.defaultPrevented) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();

    if (KotOR.ApplicationProfile.ENV === KotOR.ApplicationEnvironment.ELECTRON) {
      await ForgeState.openDiskPaths(Array.from(e.dataTransfer.files).map((file) => (file as any).path));
    } else {
      // Browser: use FileSystemFileHandle via dataTransfer.items.
      // All getAsFileSystemHandle calls must be initiated synchronously before
      // any await, because the browser clears the DataTransfer object on the
      // first yield back to the event loop.
      const items = Array.from(e.dataTransfer.items).filter(item => item.kind === 'file');
      const handlePromises = items
        .filter(item => 'getAsFileSystemHandle' in item)
        .map(item => (item as any).getAsFileSystemHandle() as Promise<FileSystemFileHandle>);
      // Firefox and Safari hand over the files themselves.
      const files = items.filter(item => !('getAsFileSystemHandle' in item)).map(item => (item as DataTransferItem).getAsFile());

      const resolvedHandles = await Promise.all(handlePromises);
      const handles = resolvedHandles.filter(h => h && h.kind === 'file');
      for (const file of files) {
        if (file) handles.push(new PickedFileHandle(file.name, file) as unknown as FileSystemFileHandle);
      }

      await ForgeState.openFileHandles(handles);
    }
  }, []);

  const westContent = (
    <div
      id="tabs-explorer"
      data-trask-target="explorer-pane"
      style={{position: 'absolute', top: 0, left: 0, right: 0, bottom: 0}}
    >
      <TabManagerProvider manager={ForgeState.explorerTabManager}>
        <TabManager></TabManager>
      </TabManagerProvider>
    </div>
  );

  const renderMainTabsEmptyState = () => {
    return (
      <div className="tab-manager-empty-state">
        <img className="tab-manager-empty-state__logo" src={forgeIcon} alt="Forge logo" />
        <button
          type="button"
          className="forge-btn forge-btn--primary"
          onClick={() => ForgeState.tabManager.addTab(new TabQuickStartState())}
        >
          Open Start Page
        </button>
      </div>
    );
  };

  return (
    <>
      <div
        id="app"
        className="forge-shell"
        style={{ opacity: (appReady) ? '1': '0' }}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        onDragOver={onDragOver}
        onDrop={onDrop}
      >
        <ForgeTitlebar>
          <MenuTop />
        </ForgeTitlebar>
        <div id="container" className="forge-workspace">
          <LayoutContainerProvider bindExplorer>
            <LayoutContainer
              westContent={westContent}
              westOpen={westOpen}
              onWestOpenChange={(open) => ForgeState.setExplorerPaneOpen(open)}
            >
              <TabManagerProvider manager={ForgeState.tabManager}>
                <div data-trask-target="main-tabs" style={{ height: "100%", minHeight: 0 }}>
                  <TabManager isEditors renderEmptyState={renderMainTabsEmptyState}></TabManager>
                </div>
              </TabManagerProvider>
            </LayoutContainer>
          </LayoutContainerProvider>
        </div>
        <ForgeStatusBar />
        <ModalSettings></ModalSettings>
        <ModalChangeGame></ModalChangeGame>
        <ModalAbout />
        <CommandPalette />
        <ForgeFloatingMiniPlayer />
        {appReady ? <TraskTour /> : null}
        {isDragOver && (
          <div className="drag-drop-overlay">
            <div className="drag-drop-overlay__content">
              <i className="fas fa-file-import"></i>
              <span>Drop files to open</span>
            </div>
          </div>
        )}
      </div>
      <ModalManager manager={ForgeState.modalManager}></ModalManager>
      <ForgeMessagesHost />
      <LoadingScreen active={showLoadingScreen} message={loadingScreenMessage} tsl={KotOR.ApplicationProfile.GameKey === KotOR.GameEngineType.TSL} />
    </>
  );

};