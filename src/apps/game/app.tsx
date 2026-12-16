import React, { useEffect, useState } from "react";
import { useApp } from "@apps/game/context/AppContext";
import { ModalEULA } from "@apps/game/components/modal-eula/modalEULA";
import { ModalGrantAccess } from "@apps/game/components/modal-grant-access/modalGrantAccess";
import { ModalCompatibility } from "@apps/game/components/modal-compatibility/modalCompatibility";
import { ModalClickToBegin } from "@apps/game/components/modal-click-to-begin/modalClickToBegin";
import { CheatConsole } from "@apps/game/components/cheat-console/cheatConsole";
import { ModuleInspectorHost } from "@apps/game/components/module-inspector/ModuleInspectorHost";
import { MachinimaPanel } from "@apps/game/components/machinima/MachinimaPanel";
import { LoadingScreen } from "@apps/common/components/loadingScreen/LoadingScreen";
import * as KotOR from "@apps/game/KotOR";

export const GameApp = () => {
  const appContext = useApp();
  const [showEULAModal] = appContext.showEULAModal;
  const [showGrantModal] = appContext.showGrantModal;
  const [showCompatModal] = appContext.showCompatModal;
  const [showClickToBeginModal] = appContext.showClickToBeginModal;
  const [gameLoaded] = appContext.gameLoaded;
  const [showCheatConsole] = appContext.showCheatConsole;
  const [showLoadingScreen] = appContext.showLoadingScreen;
  const [loadingScreenMessage] = appContext.loadingScreenMessage;
  const [loadingScreenBackgroundURL] = appContext.loadingScreenBackgroundURL;
  const [loadingScreenLogoURL] = appContext.loadingScreenLogoURL;
  const [showModuleInspector, setShowModuleInspector] = useState(false);

  useEffect(() => {
    const dbg = KotOR.GameState.Debugger;
    const onIframeOpen = () => setShowModuleInspector(true);
    const onIframeClose = () => setShowModuleInspector(false);
    dbg.addEventListener('iframe-open', onIframeOpen);
    dbg.addEventListener('iframe-close', onIframeClose);
    dbg.addEventListener('close', onIframeClose);
    if(dbg.hostMode === 'iframe'){
      setShowModuleInspector(true);
    }
    return () => {
      dbg.removeEventListener('iframe-open', onIframeOpen);
      dbg.removeEventListener('iframe-close', onIframeClose);
      dbg.removeEventListener('close', onIframeClose);
    };
  }, []);

  // The debug console and module inspector need the browser's cursor.
  useEffect(() => {
    KotOR.Mouse.holdPointerLock('cheat-console', !!showCheatConsole);
    KotOR.Mouse.holdPointerLock('module-inspector', showModuleInspector);
  }, [showCheatConsole, showModuleInspector]);

  return (
    <>
      {showEULAModal && (
        <ModalEULA />
      )}
      {showCompatModal && (
        <ModalCompatibility />
      )}
      {showGrantModal && (
        <ModalGrantAccess />
      )}
      {showClickToBeginModal && (
        <ModalClickToBegin />
      )}
      {showModuleInspector && (
        <ModuleInspectorHost />
      )}
      {gameLoaded && showCheatConsole && (
        <CheatConsole />
      )}
      {gameLoaded && (
        <MachinimaPanel />
      )}
      <LoadingScreen active={showLoadingScreen} message={loadingScreenMessage} backgroundURL={loadingScreenBackgroundURL} logoURL={loadingScreenLogoURL} />
    </>
  )
}
