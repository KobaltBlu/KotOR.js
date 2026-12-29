import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js';
(window as any).monaco = monaco;
import { TXILanguageService } from "@apps/forge/states/TXILanguageService";
import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import "@/apps/forge/app.scss";
import { AppProvider, useApp } from "@apps/forge/context/AppContext";
import * as KotOR from "@apps/forge/KotOR";
import { App } from "@apps/forge/App";
import { Launcher } from "@apps/launcher/context/Launcher";
import { applyProfileSeo } from "@apps/common/seo/applyProfileSeo";
import { buildProfileSeo } from "@apps/common/seo/profileSeo";
import { applyForgeTheme } from "@apps/forge/settings/forgeTheme";
import { restoreGameDirectoryHandlesToProfiles } from "@core/filesystem/gameDirectoryAccess";
import { installFilePickers } from "@apps/forge/helpers/BrowserFiles";
import { WebAppOffline } from "@core/utility/WebAppOffline";
import { projectAssets } from "@apps/forge/helpers/projectAssets";

TXILanguageService.initTXILanguage();

window.addEventListener('load', () => {
  WebAppOffline.register();
});

const query = new URLSearchParams(window.location.search);

// Forge opened without a game (a taskbar shortcut, or a KotOR file opened
// from the desktop) uses the game it was last opened for.
const LAST_GAME_KEY = 'forge.lastGameKey';
const readLastGameKey = (): string | null => {
  try { return window.localStorage.getItem(LAST_GAME_KEY); } catch { return null; }
};

switch(query.get('key')){
  case 'kotor':
  case 'tsl':
    try { window.localStorage.setItem(LAST_GAME_KEY, query.get('key')!); } catch { /* storage unavailable */ }
  break;
  default: {
    const last = readLastGameKey();
    query.set('key', last === 'tsl' ? 'tsl' : 'kotor');
  }
  break;
}

installFilePickers();

const loadReactApplication = () => {
  const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);
  ( async () => {
    root.render(
      // <React.StrictMode>
        <AppProvider>
          <App />
        </AppProvider>
      // </React.StrictMode>
    );
  })();
}

( async () => {
  KotOR.BootTimeline.reset();
  KotOR.BootTimeline.mark('page');
  // Forge may export binary models; keep source bytes for MDL passthrough.
  KotOR.MDLLoader.preserveSourceBinary = true;
  KotOR.ResourceLoader.ProjectFiles = projectAssets;
  await KotOR.ConfigClient.Init(KotOR.configClientDefaults);
  await Launcher.InitProfiles();
  await restoreGameDirectoryHandlesToProfiles();
  const getProfile = () => {
    const rawKey = query.get("key");
    const key =
      rawKey && ['kotor', 'tsl'].includes(rawKey) ? rawKey : "kotor";
    return Launcher.GetProfileByKey(key);
  };

  const profileKey = query.get("key") && ['kotor', 'tsl'].includes(query.get("key")!) ? query.get("key")! : "kotor";

  const profile = getProfile();
  if (!profile) {
    throw new Error('Failed to load Forge profile context');
  }

  KotOR.ApplicationProfile.SetProfile(profile);
  KotOR.ApplicationProfile.InitEnvironment();

  applyProfileSeo(buildProfileSeo(profile, {
    appPath: '/forge/',
    profileKey,
  }));

  document.documentElement.classList.add(KotOR.ApplicationProfile.GameKey);
  document.body.classList.add(KotOR.ApplicationProfile.GameKey);
  applyForgeTheme();
  loadReactApplication();
})();

const plChangeCallback = (e: any) => {
  // document.pointerLockElement = this.element;
  // console.log('ModelViewerControls', e);
  if(document.pointerLockElement instanceof HTMLCanvasElement) {
    //console.log('The pointer lock status is now locked');
    document.body.addEventListener("mousemove", plMouseMove, true);
    KotOR.Mouse.Dragging = true;
  } else {
    //console.log('The pointer lock status is now unlocked');
    document.body.removeEventListener("mousemove", plMouseMove, true);
    //this.plMoveEvent = undefined;
    KotOR.Mouse.Dragging = false;
    //document.removeEventListener('pointerlockchange', this.plEvent, true);
  }
}

const plMouseMove = (event: any) => {
  if(KotOR.Mouse.Dragging && (event.movementX || event.movementY)){
    let range = 1000;
    //console.log(event.movementX, event.movementY);
    if(event.movementX > -range && event.movementX < range){
      KotOR.Mouse.OffsetX = event.movementX || 0;
    }else{console.log('x', event.movementX)}
    if(event.movementY > -range && event.movementY < range){
      KotOR.Mouse.OffsetY = (event.movementY || 0)*-1.0;
    }else{console.log('y', event.movementY)}
  }
}

document.addEventListener('pointerlockchange', plChangeCallback, true);
document.addEventListener('pointerlockerror', (e) => {
  console.error(e);
}, true);
