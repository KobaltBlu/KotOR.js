import React from "react";
import { TabProjectExplorer } from "@apps/forge/components/tabs/tab-project-explorer/TabProjectExplorer";
import { TabState } from "@apps/forge/states/tabs";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { FileBrowserNode } from "@apps/forge/FileBrowserNode";
import { buildProjectExplorerTree } from "@apps/forge/helpers/projectExplorerTree";

export class TabProjectExplorerState extends TabState {

  tabName: string = `Project`;
  onReload?: Function;
  static Resources: FileBrowserNode[] = [];
  resourceNodes: FileBrowserNode[] = [];

  /** Files the tree lists, in lower case, to tell a new file from one saved again. */
  private static listed = new Set<string>();
  private static refreshTimer: ReturnType<typeof setTimeout> | undefined;

  /** List files made anywhere in Forge (saved, copied, compiled) without being asked. */
  static WatchProject(): void {
    ProjectFileSystem.onChanged((rel) => {
      if(!rel || rel.startsWith('.forge/') || TabProjectExplorerState.listed.has(rel.toLowerCase())) return;
      clearTimeout(TabProjectExplorerState.refreshTimer);
      TabProjectExplorerState.refreshTimer = setTimeout(() => {
        if(ProjectFileSystem.hasRoot()) void TabProjectExplorerState.RefreshQuiet();
      }, 300);
    });
  }

  constructor(options: BaseTabStateOptions = {}){
    super(options);
    // this.singleInstance = true;
    this.isClosable = false;

    this.setContentView(<TabProjectExplorer tab={this}></TabProjectExplorer>);
  }

  reload(){
    if(typeof this.onReload === 'function'){
      this.onReload();
    }
  }

  static async GenerateResourceList( state: TabProjectExplorerState ){

    ForgeState.loaderShow('Listing the project files...');
    await TabProjectExplorerState.LoadFiles();

    state.reload();
    ForgeState.loaderHide();
    return TabProjectExplorerState.Resources;
  }

  static async RefreshQuiet(state?: TabProjectExplorerState) {
    await TabProjectExplorerState.LoadFiles();
    const tab = state || ForgeState.projectExplorerTab;
    tab?.reload();
  }

  static LoadFiles(): Promise<void> {
    const nodeList = TabProjectExplorerState.Resources;
    return Promise.all([
      ProjectFileSystem.readdir("", { recursive: true }).catch(() => [] as string[]),
      ProjectFileSystem.readdir("", { recursive: true, list_dirs: true }).catch(() => [] as string[]),
    ]).then(([files, dirs]) => {
      TabProjectExplorerState.listed = new Set(files.map((file) => String(file).replace(/\\/g, "/").toLowerCase()));
      try {
        const root = buildProjectExplorerTree(files, dirs);
        nodeList.splice(0, nodeList.length, root);
      } catch (e) {
        console.error("TabProjectExplorerState.LoadFiles", e);
      }
    }).catch((e: unknown) => {
      console.error("TabProjectExplorerState.LoadFiles", e);
      try {
        nodeList.splice(0, nodeList.length, buildProjectExplorerTree([]));
      } catch {
        /* noop */
      }
    });
  }
}
