import ReactDOM from "react-dom/client";
import React from "react";
import * as KotOR from "@apps/game/KotOR";
import { AppProvider } from "@apps/game/context/AppContext";
import { GameApp } from "@apps/game/app";
import "@/apps/game/app.scss";
import { WebAppOffline } from "@core/utility/WebAppOffline";
import { installFullscreenKeyboard } from "@apps/game/fullscreenKeyboard";

window.addEventListener('load', () => {
  WebAppOffline.register();
});

// The desktop shells handle full screen themselves.
if (process.env.BUILD_TARGET === 'web') {
  installFullscreenKeyboard();
}

window.addEventListener('beforeunload', (e) => {
  try{
    KotOR.GameState.Debugger.close();
  }catch(e){
    console.error(e);
  }
});

window.addEventListener('DOMContentLoaded', () => {
  ( async () => {
    const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);
    root.render(
      <AppProvider>
        <GameApp />
      </AppProvider>
    );
  })();
});
