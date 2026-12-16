import * as fs from "fs";
import {electron} from "electron";

// Add data types to window.navigator ambiently for implicit use in the entire project. See https://www.typescriptlang.org/docs/handbook/triple-slash-directives.html#-reference-types- for more info.
/// <reference types="user-agent-data-types" />

export {};

declare module '*.html' {
  const content: string;
  export default content;
}

interface ElectronContextBridge {
  isMac: () => boolean;
  minimize: (profile?: any) => Promise<any>;
  maximize: (profile?: any) => Promise<any>;
  close: () => Promise<any>;
  /** The chosen folder, or undefined when the dialog is cancelled. */
  locate_game_directory: (profile: any) => Promise<string | undefined>;
  launchProfile: (profile: any) => Promise<any>;
  /** Opens web and mail links in the user's default app; resolves false for other links. */
  openExternal: (src: string, options?: any) => Promise<boolean>;
}

interface DialogContextBridge extends Electron.Dialog {
  /** The chosen folder, or undefined when the dialog is cancelled. */
  locateDirectoryDialog: (profile?: any) => Promise<string | undefined>
}

declare global {
  interface String {
    titleCase() : string;
    equalsIgnoreCase(value: string): boolean;
  }
}
declare global {
  interface Window { 
    electron: ElectronContextBridge;
    dialog: DialogContextBridge;
    fs: typeof fs;
    /** Set by the Tauri desktop shell before any page script runs. */
    __KOTOR_DESKTOP__?: { shell: 'tauri'; platform: string };
  }
}
