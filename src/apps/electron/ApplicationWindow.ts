import { BrowserWindow } from "electron";
import { WindowManager } from "./WindowManager";
import { PRELOAD_PATH, RENDERER_ROOT, isTrustedAppUrl, openExternalSafely } from "./security";
import { resolveAppPage } from "./urlPolicy";

export class ApplicationWindow {

  browserWindow: BrowserWindow;
  profile: any;

  constructor(profile: any = {}){
    const launch = profile.launch ?? {};
    const fullscreen = profile.settings?.fullscreen;
    // Create the browser window.
    this.browserWindow = new BrowserWindow({
      width: profile.width ? profile.width : 1200,
      height: profile.height ? profile.height : 600,
      fullscreen: !!(fullscreen?.value ?? fullscreen?.defaultValue),
      frame: !launch.frameless,
      title: profile.name,
      backgroundColor: launch.backgroundColor,
      autoHideMenuBar: false,
      webPreferences: {
        preload: PRELOAD_PATH,
        webviewTag: false,
        nodeIntegration: false,
        contextIsolation: true,
        // The preload needs Node's fs to give the app's pages file access.
        sandbox: false,
      }
    });

    this.profile = profile;

    let queryString = new URLSearchParams();
    if(launch.args && typeof launch.args === 'object'){
      queryString = new URLSearchParams(
        Object.keys(launch.args)
        .map( key => key + '=' + launch.args[key] )
        .join('&')
      );
    }

    queryString.set('key', profile.key);

    // and load the index.html of the app. A profile can only name one of
    // the app's own pages.
    const page = resolveAppPage(RENDERER_ROOT, launch.path);
    if(page){
      this.browserWindow.loadFile(page, { query: Object.fromEntries(queryString.entries()) });
    }else{
      console.error('ApplicationWindow: refusing to load', launch.path);
    }
    this.browserWindow.setMenuBarVisibility(false);

    // Emitted when the window is closed.
    this.browserWindow.on('closed', () => {
      WindowManager.createLauncherWindow();
      WindowManager.removeWindow(this);
    });

    this.browserWindow.webContents.on("did-create-window", (window, details) => {
      if(details.url.indexOf(`debugger/index.html`) !== -1){
        console.log('Debugger: Launched!');
      }
    });

    this.browserWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (isTrustedAppUrl(url) && url.indexOf(`debugger/index.html`) !== -1) {
        console.log('Debugger: Launching...');
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            frame: true,
            fullscreenable: false,
            backgroundColor: 'black',
            webPreferences: {
              preload: PRELOAD_PATH,
              nodeIntegration: false,
              contextIsolation: true,
              sandbox: false,
              devTools: true,
            }
          }
        }
      }
      openExternalSafely(url);
      return { action: "deny" };
    })

    WindowManager.hideLauncher();
    WindowManager.addWindow(this);
  }

  send(event: string, data: any) {
    if(this.browserWindow)
      this.browserWindow.webContents.send(event, data);
  }

}
