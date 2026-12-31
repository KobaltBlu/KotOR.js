import ReactDOM from "react-dom/client";
import React from "react";
import * as KotOR from "@apps/game/KotOR";
import { AppProvider } from "@apps/game/context/AppContext";
import { GameApp } from "@apps/game/app";
import "@/apps/game/app.scss";
import "@apps/game/realFonts";
import { WebAppOffline } from "@core/utility/WebAppOffline";
import { installFullscreenKeyboard } from "@apps/game/fullscreenKeyboard";

window.addEventListener('load', () => {
  WebAppOffline.register();
});

// The desktop shells handle full screen themselves.
if (process.env.BUILD_TARGET === 'web') {
  installFullscreenKeyboard();
}

let mayClose = false;

window.addEventListener('beforeunload', (e) => {
  try{
    if(process.env.BUILD_TARGET === 'electron'){
      if(!mayClose && KotOR.askBeforeClosing(() => { mayClose = true; window.close(); })){
        e.preventDefault();
        e.returnValue = false;
        return;
      }
    }else if(process.env.BUILD_TARGET === 'web' && process.env.NODE_ENV === 'production' && KotOR.isGameUnderWay()){
      // A tab can only be held open by the browser's own question.
      e.preventDefault();
      e.returnValue = true;
    }
  }catch(err){
    console.error(err);
  }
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
