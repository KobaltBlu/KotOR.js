import React, { createContext, useContext, useEffect, useState } from "react";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { EditorTabManager } from "@apps/forge/managers/EditorTabManager";
import { LoadingScreenProvider } from "@apps/forge/context/LoadingScreenContext";

import * as KotOR from "@apps/forge/KotOR";

export interface AppProviderValues {
  // someValue: [any, React.Dispatch<any>];
  tabManager: [EditorTabManager|undefined, React.Dispatch<any>];
  appReady: [boolean, React.Dispatch<any>];
  showGrantModal: [boolean, React.Dispatch<any>];
  showLoadingScreen: [boolean, React.Dispatch<any>];
  loadingScreenMessage: [string, React.Dispatch<any>];
}
export const AppContext = createContext<AppProviderValues>({} as any);

export function useApp(){
  return useContext(AppContext);
}

export const AppProvider = (props: any) => {
  const [tabManager, setTabManager] = useState<EditorTabManager>(ForgeState.tabManager);
  const [appReady, setAppReady] = useState<boolean>(false);
  const [showGrantModal, setShowGrantModal] = useState<boolean>(false);
  const [showLoadingScreen, setShowLoadingScreen] = useState<boolean>(false);
  const [loadingScreenMessage, setLoadingScreenMessage] = useState<string>('');

  const onLoadingScreenMessage = (message: string) => {
    setLoadingScreenMessage(message);
  }
  const onLoadingScreenShow = () => {
    setShowLoadingScreen(true);
  }
  const onLoadingScreenHide = () => {
    setShowLoadingScreen(false);
  }

  useEffect(() => { 
    // ForgeState.tabManager = tabManager;
    ForgeState.addEventListener('on-loader-message', onLoadingScreenMessage);
    ForgeState.addEventListener('on-loader-show', onLoadingScreenShow);
    ForgeState.addEventListener('on-loader-hide', onLoadingScreenHide);
    return () => {
      ForgeState.removeEventListener('on-loader-message', onLoadingScreenMessage);
      ForgeState.removeEventListener('on-loader-show', onLoadingScreenShow);
      ForgeState.removeEventListener('on-loader-hide', onLoadingScreenHide);
    };
  }, []);

  const providerValue: AppProviderValues = {
    tabManager: [tabManager, setTabManager],
    appReady: [appReady, setAppReady],
    showGrantModal: [showGrantModal, setShowGrantModal],
    showLoadingScreen: [showLoadingScreen, setShowLoadingScreen],
    loadingScreenMessage: [loadingScreenMessage, setLoadingScreenMessage],
  };

  return (
    <AppContext.Provider value={providerValue}>
      <LoadingScreenProvider>
        {props.children}
      </LoadingScreenProvider>
    </AppContext.Provider>
  );
};
