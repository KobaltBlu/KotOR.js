import { BrowserWindow } from "electron";
import * as path from "path";
import { PRELOAD_PATH, RENDERER_ROOT, isTrustedAppUrl, openExternalSafely } from "./security";

export class LauncherWindow {

  browserWindow?: BrowserWindow;

  constructor(){
    if(this.browserWindow instanceof BrowserWindow){
      this.browserWindow.show();
      this.browserWindow.focus();
      return;
    }

    // Create the browser window.
    this.browserWindow = new BrowserWindow({
      width: 1200,
      height: 600,
      minHeight: 600,
      minWidth: 1000,
      frame: false,
      title: 'KotOR Launcher',
      transparent: true,
      backgroundColor: '#00FFFFFF',
      webPreferences: {
        preload: PRELOAD_PATH,
        webviewTag: false,
        // The launcher reaches Node only through the preload bridge.
        nodeIntegration: false,
        contextIsolation: true,
        // The preload needs Node's fs to give the app's pages file access.
        sandbox: false,
      }
    });
    // and load the index.html of the app.
    this.browserWindow.loadFile(path.join(RENDERER_ROOT, 'launcher', 'index.html'));

    // Links the launcher opens in a new window go to the user's browser;
    // only the app's own pages may open as windows.
    this.browserWindow.webContents.setWindowOpenHandler((details) => {
      if(details.frameName !== '_new' && isTrustedAppUrl(details.url)){
        return { action: 'allow' };
      }
      openExternalSafely(details.url);
      return { action: 'deny' };
    });

    this.browserWindow.on('minimize',() => {
      if(this.browserWindow) this.browserWindow.hide();
    });
  }

  toggleWindow(){
    if(this.browserWindow)
      this.browserWindow.isVisible() ?
        this.browserWindow.hide() : this.browserWindow.show();
  }

  hide(){
    if(this.browserWindow) this.browserWindow.hide();
  }

  show(){
    if(this.browserWindow) this.browserWindow.show();
  }

  send(event: string, data: any) {
    if(this.browserWindow)
      this.browserWindow.webContents.send(event, data);
  }

}
