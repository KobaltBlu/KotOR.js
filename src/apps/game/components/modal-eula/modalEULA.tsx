import React from "react";
import { KotORModal } from "@apps/game/components/modal/modal";
import { useApp } from "@apps/game/context/AppContext";
import { EULA_VERSION, EULA } from "@apps/game/eula";
import * as KotOR from "@apps/game/KotOR";

export const ModalEULA = () => {
  const appContext = useApp();
  const [appState] = appContext.appState;
  const [gameKey] = appContext.gameKey;
  const [showEULAModal] = appContext.showEULAModal;

  const onCancel = () => {
    KotOR.EventManager.FireEvent('eula.cancel');
    alert('KotOR.js needs you to continue past this notice before it can start.');
    appState.quit();
  }

  const onOk = () => {
    KotOR.EventManager.FireEvent('eula.accept');
    console.log("onOk");
    const gameEULAConfig = {
      key: gameKey,
      accepted: true,
      date: new Date().toISOString(),
      version: EULA_VERSION
    };
    const eulaState: any = Object.assign({}, JSON.parse(window.localStorage.getItem('acceptEULA') as string));
    eulaState[gameKey] = gameEULAConfig;
    window.localStorage.setItem('acceptEULA', JSON.stringify(eulaState));
    appState.acceptEULA();
  }

  return (
    <KotORModal 
      title="Before You Begin"
      show={showEULAModal} 
      className="forge-style-modal eula-modal"
      step="notice"
      onCancel={onCancel} 
      onOk={onOk}
      cancelText="EXIT"
      okText="CONTINUE"
    >
      <EULA />
    </KotORModal>
  );
};
