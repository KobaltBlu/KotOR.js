import { BrowserWindow, dialog } from "electron";
import { ApplicationWindow } from "./ApplicationWindow";
import { LauncherWindow } from "./LauncherWindow";
import { initLanIpc } from "./lanIpc";
import { RENDERER_ROOT, isTrustedSender, openExternalSafely } from "./security";
import { resolveAppPage } from "./urlPolicy";
import * as fs from "fs";
import * as path from "path";
//execFile is used for launching the original games from the launcher
import { execFile } from "child_process";

type IpcEvent = Electron.IpcMainEvent | Electron.IpcMainInvokeEvent;

/** The first argument a preload wrapper forwarded, which may arrive wrapped in an array. */
function firstArg<T>(data: unknown): T | undefined {
  return (Array.isArray(data) ? data[0] : data) as T | undefined;
}

/** The window a request came from, so dialogs open on top of it. */
function senderWindow(event: IpcEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(event.sender);
}

export class WindowManager {

  static launcherWindow: LauncherWindow;
  static windows: ApplicationWindow[] = [];

  static createLauncherWindow(){
    if(!WindowManager.launcherWindow){
      WindowManager.launcherWindow = new LauncherWindow();
    }
    WindowManager.launcherWindow.show();
  }

  static toggleLauncherWindow(){
    if(!WindowManager.launcherWindow){
      this.createLauncherWindow();
    }else{
      WindowManager.launcherWindow.toggleWindow();
    }
  }

  static addWindow(window: ApplicationWindow){
    let index = WindowManager.windows.indexOf(window);
    if(index < 0){
      WindowManager.windows.push(window);
    }
  }

  static removeWindow(window: ApplicationWindow){
    let index = WindowManager.windows.indexOf(window);
    if(index >= 0){
      WindowManager.windows.splice(index, 1);
    }
  }

  static hideLauncher(){
    if(WindowManager.launcherWindow){
      WindowManager.launcherWindow.hide();
    }
  }

  static showLauncher(){
    if(!WindowManager.launcherWindow){
      WindowManager.createLauncherWindow();
    }else{
      WindowManager.launcherWindow.show();
    }
  }

  /**
   * Every channel only answers the app's own pages, so an embedded frame or
   * a page the app was tricked into loading can't open dialogs, windows or
   * programs.
   */
  static initIPC(ipcMain: Electron.IpcMain) {
    const on = (channel: string, listener: (event: Electron.IpcMainEvent, ...args: any[]) => void) => {
      ipcMain.on(channel, (event, ...args) => {
        if(!isTrustedSender(event)){
          console.warn(`IPC "${channel}" refused from`, event.senderFrame?.url);
          return;
        }
        listener(event, ...args);
      });
    };
    const handle = (channel: string, listener: (event: Electron.IpcMainInvokeEvent, ...args: any[]) => any) => {
      ipcMain.handle(channel, (event, ...args) => {
        if(!isTrustedSender(event)){
          throw new Error(`IPC "${channel}" refused`);
        }
        return listener(event, ...args);
      });
    };

    initLanIpc(on, handle);

    on('config-changed', (event, data) => {
      for(let i = 0, len = WindowManager.windows.length; i < len; i++){
        WindowManager.windows[i].send('config-changed', data);
      }
      if(WindowManager.launcherWindow instanceof LauncherWindow){
        WindowManager.launcherWindow.send('config-changed', data);
      }
    });

    handle('win-minimize', (event) => {
      const win = senderWindow(event);
      if(!win) return false;
      win.minimize();
      return true;
    });

    handle('win-maximize', (event) => {
      const win = senderWindow(event);
      if(!win) return false;
      if(win.isMaximized()){
        win.unmaximize();
      }else{
        win.maximize();
      }
      return true;
    });

    handle('win-close', (event) => {
      const win = senderWindow(event);
      if(!win) return false;
      win.close();
      return true;
    });

    /** The chosen folder, or undefined when the dialog is cancelled. */
    handle('locate-game-directory', async (event) => {
      const options: Electron.OpenDialogOptions = {
        title: 'KotOR Game Install Folder',
        // On macOS the game is a .app; this lets the player choose it or look inside it.
        properties: ['openDirectory', 'createDirectory', 'treatPackageAsDirectory'],
      };
      const win = senderWindow(event);
      const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
      return !result.canceled && result.filePaths.length ? result.filePaths[0] : undefined;
    });

    handle('open-file-dialog', (event, data) => {
      const options = firstArg<Electron.OpenDialogOptions>(data) ?? {};
      const win = senderWindow(event);
      return win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options);
    });

    handle('save-file-dialog', (event, data) => {
      const options = firstArg<Electron.SaveDialogOptions>(data) ?? {};
      const win = senderWindow(event);
      return win ? dialog.showSaveDialog(win, options) : dialog.showSaveDialog(options);
    });

    handle('open-external', (event, url: unknown) => {
      return typeof url === 'string' && openExternalSafely(url);
    });

    on('launch_profile', (event, profile) => {
      if(!resolveAppPage(RENDERER_ROOT, profile?.launch?.path)){
        console.error('launch_profile: refusing to load', profile?.launch?.path);
        return;
      }
      const window = new ApplicationWindow(profile);
      WindowManager.addWindow(window);
      WindowManager.hideLauncher();
    });

    /**
     * Run an installed copy of the original game. The path goes to the
     * program directly (through wine on Linux), never through a shell, so a
     * path can't smuggle in other commands.
     */
    on('launch_executable', (event, exe_path: unknown) => {
      if(typeof exe_path !== 'string' || !path.isAbsolute(exe_path) || !fs.existsSync(exe_path)){
        console.warn('launch_executable: not an existing absolute path', exe_path);
        return;
      }
      WindowManager.hideLauncher();
      const cwd = path.dirname(exe_path);
      const done = (error: Error | null, stdout: string, stderr: string) => {
        if(error) console.error(error);
        if(stdout) console.log(stdout);
        if(stderr) console.error(stderr);
        WindowManager.showLauncher();
      };
      if(process.platform == 'linux'){
        //Attempt to launch with wine
        execFile('wine', [exe_path], { cwd }, (error, stdout, stderr) => {
          if(error && (error as NodeJS.ErrnoException).code === 'ENOENT'){
            dialog.showMessageBoxSync({
              type: 'error',
              title: 'Error',
              message: 'Wine not found!',
              buttons: ['Ok']
            });
          }
          done(error, stdout, stderr);
        });
      }else{
        console.log('Launching', exe_path, 'in', cwd);
        execFile(exe_path, [], { cwd }, done);
      }
    });
  }

}
