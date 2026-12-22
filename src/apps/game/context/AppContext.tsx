import React, { createContext, useContext, useEffect, useState } from "react";
import { AppState } from "@apps/game/states/AppState";
import { LoadingScreen } from "@apps/common/components/loading-screen/LoadingScreen";
import * as KotOR from "@apps/game/KotOR";

export interface AppProviderValues {
  appState: [typeof AppState];
  gameKey: [KotOR.GameEngineType, React.Dispatch<KotOR.GameEngineType>];
  appReady: [boolean, React.Dispatch<boolean>];
  gameLoaded: [boolean, React.Dispatch<boolean>];
  showEULAModal: [boolean, React.Dispatch<boolean>];
  showGrantModal: [boolean, React.Dispatch<boolean>];
  showCompatModal: [boolean, React.Dispatch<boolean>];
  showClickToBeginModal: [boolean, React.Dispatch<boolean>];
  showCheatConsole: [boolean, React.Dispatch<boolean>];
  showPerformanceMonitor: [boolean, React.Dispatch<boolean>];
  showLoadingScreen: [boolean, React.Dispatch<boolean>];
  loadingScreenMessage: [string, React.Dispatch<string>];
  loadingScreenProgress: [number|null, React.Dispatch<number|null>];
}
export const AppContext = createContext<AppProviderValues>({} as any);

export function useApp(){
  return useContext(AppContext);
}

/** The page's game from ?key=, before the profile has loaded. */
const gameKeyFromURL = (): KotOR.GameEngineType => {
  const key = new URLSearchParams(window.location.search).get('key');
  return key === 'tsl' ? KotOR.GameEngineType.TSL : KotOR.GameEngineType.KOTOR;
};

export const AppProvider = (props: any) => {
  const [gameKey, setGameKey] = useState<KotOR.GameEngineType>(props.gameKey || gameKeyFromURL());
  const [appReady, setAppReady] = useState<boolean>(false);
  const [gameLoaded, setGameLoaded] = useState<boolean>(false);
  const [showEULAModal, setShowEULAModal] = useState<boolean>(props.showEULAModal || false);
  const [showGrantModal, setShowGrantModal] = useState<boolean>(props.showGrantModal || false);
  const [showCompatModal, setShowCompatModal] = useState<boolean>(false);
  const [showClickToBeginModal, setShowClickToBeginModal] = useState<boolean>(false);
  // The engine's console owns whether the debug menu is open (the console key works in the canvas).
  const [showCheatConsole, setShowCheatConsoleState] = useState<boolean>(false);
  const setShowCheatConsole = (open: boolean) => KotOR.gameConsole().setOpen(open);
  const [showPerformanceMonitor, setShowPerformanceMonitor] = useState<boolean>(false);

  const [showLoadingScreen, setShowLoadingScreen] = useState<boolean>(true);
  const [loadingScreenMessage, setLoadingScreenMessage] = useState<string>('Loading...');
  const [loadingScreenProgress, setLoadingScreenProgress] = useState<number|null>(null);

  const syncModalVisibility = () => {
    const showEula = !AppState.eulaAccepted;
    // A compatibility problem is shown in place of the grant modal, before anything loads.
    const showCompat = AppState.eulaAccepted && AppState.needsCompatModal();
    const showGrant = AppState.eulaAccepted && !showCompat && !AppState.directoryLocated;
    const showClickToBegin = AppState.eulaAccepted && !showCompat && AppState.shouldDeferForAudioUnlock();
    setShowEULAModal(showEula);
    setShowCompatModal(showCompat);
    setShowGrantModal(showGrant);
    setShowClickToBeginModal(showClickToBegin && !showEula && !showGrant);
  };

  const onAppReady = () => {
    console.log('onAppReady', AppState.eulaAccepted, AppState.directoryLocated);
    setAppReady(true);
    setGameKey(AppState.gameKey);
    syncModalVisibility();
  }

  const onPreload = () => {
    console.log('onPreload', AppState.eulaAccepted, AppState.directoryLocated);
    syncModalVisibility();
  }

  const onGameLoaded = () => {
    setGameLoaded(true);
  }

  const onLoadingScreenShow = () => {
    setShowLoadingScreen(true);
  }

  const onLoadingScreenHide = () => {
    setShowLoadingScreen(false);
  }

  const onLoadingScreenProgress = (progress: number|null) => {
    setLoadingScreenProgress(progress);
  }

  const onLoadingScreenMessage = (message: string) => {
    setLoadingScreenMessage(message);
  }

  useEffect(() => { 
    const offConsole = KotOR.gameConsole().onChange(setShowCheatConsoleState);
    AppState.addEventListener('on-preload', onPreload);
    AppState.addEventListener('on-ready', onAppReady);
    AppState.addEventListener('on-game-loaded', onGameLoaded);
    AppState.addEventListener('on-loader-show', onLoadingScreenShow);
    AppState.addEventListener('on-loader-hide', onLoadingScreenHide);
    AppState.addEventListener('on-loader-progress', onLoadingScreenProgress);
    AppState.addEventListener('on-loader-message', onLoadingScreenMessage);
    AppState.initApp();
    return () => {
      offConsole();
      AppState.removeEventListener('on-preload', onPreload);
      AppState.removeEventListener('on-ready', onAppReady);
      AppState.removeEventListener('on-game-loaded', onGameLoaded);
      AppState.removeEventListener('on-loader-show', onLoadingScreenShow);
      AppState.removeEventListener('on-loader-hide', onLoadingScreenHide);
      AppState.removeEventListener('on-loader-progress', onLoadingScreenProgress);
      AppState.removeEventListener('on-loader-message', onLoadingScreenMessage);
    }
  }, []);

  const providerValue: AppProviderValues = {
    appState: [AppState],
    gameKey: [gameKey, setGameKey],
    appReady: [appReady, setAppReady],
    gameLoaded: [gameLoaded, setGameLoaded],
    showEULAModal: [showEULAModal, setShowEULAModal],
    showGrantModal: [showGrantModal, setShowGrantModal],
    showCompatModal: [showCompatModal, setShowCompatModal],
    showClickToBeginModal: [showClickToBeginModal, setShowClickToBeginModal],
    showCheatConsole: [showCheatConsole, setShowCheatConsole],
    showPerformanceMonitor: [showPerformanceMonitor, setShowPerformanceMonitor],
    showLoadingScreen: [showLoadingScreen, setShowLoadingScreen],
    loadingScreenMessage: [loadingScreenMessage, setLoadingScreenMessage],
    loadingScreenProgress: [loadingScreenProgress, setLoadingScreenProgress],
  };

  return (
    <AppContext.Provider value={providerValue}>
      {appReady && props.children}
      {/* Rendered before the app is ready so it takes over from the page's pre-loader without a gap. */}
      <LoadingScreen
        active={showLoadingScreen}
        message={loadingScreenMessage}
        progress={loadingScreenProgress}
        tsl={gameKey === KotOR.GameEngineType.TSL}
      />
    </AppContext.Provider>
  );
};
