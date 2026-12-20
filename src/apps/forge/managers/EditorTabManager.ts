import { EditorFile } from "@apps/forge/EditorFile";
import { EventListenerModel } from "@apps/forge/EventListenerModel";
import { TabStoreState } from "@apps/forge/interfaces/TabStoreState";
import { 
  TabAREEditorState, TabBIKPlayerState, TabDLGEditorState, TabERFEditorState, TabGFFEditorState, TabGUIEditorState,
  TabHexEditorState, TabIFOEditorState, TabImageViewerState, TabJRLEditorState, TabLIPEditorState, TabLYTEditorState,
  TabModelViewerState, TabPTHEditorState, TabQuickStartState, TabSaveGameEditorState, TabSSFEditorState, TabTextEditorState,
  TabTLKEditorState, TabTwoDAEditorState, TabUTCEditorState, TabUTDEditorState, TabUTEEditorState, TabUTIEditorState,
  TabUTMEditorState, TabUTPEditorState, TabUTSEditorState, TabUTTEditorState, TabUTWEditorState, TabWOKEditorState, TabState
} from "@apps/forge/states/tabs";

type RestorableTab = new (options: { editorFile?: EditorFile }) => TabState;

/**
 * The tabs that reopen after a reload, by saved type. The module editor is
 * left out: it's restored with its project, never from the saved tabs.
 * Built on first use: the tab modules import this one, so they aren't ready yet
 * when it loads.
 */
const restorableTab = (type: string): RestorableTab | undefined => ({
  TabAREEditorState, TabBIKPlayerState, TabDLGEditorState, TabERFEditorState, TabGFFEditorState, TabGUIEditorState,
  TabHexEditorState, TabIFOEditorState, TabImageViewerState, TabJRLEditorState, TabLIPEditorState, TabLYTEditorState,
  TabModelViewerState, TabPTHEditorState, TabQuickStartState, TabSaveGameEditorState, TabSSFEditorState, TabTextEditorState,
  TabTLKEditorState, TabTwoDAEditorState, TabUTCEditorState, TabUTDEditorState, TabUTEEditorState, TabUTIEditorState,
  TabUTMEditorState, TabUTPEditorState, TabUTSEditorState, TabUTTEditorState, TabUTWEditorState, TabWOKEditorState,
} as Record<string, RestorableTab>)[type];

export type TabManagerEventListenerTypes =
  'onTabAdded'|'onTabRemoved'|'onTabShow'|'onTabHide'|'onTabsReordered';

export interface TabManagerEventListeners {
  onTabAdded: Function[],
  onTabRemoved: Function[],
  onTabShow: Function[],
  onTabHide: Function[],
  onTabsReordered: Function[],
}

export class EditorTabManager extends EventListenerModel {
  currentTab?: TabState;
  tabs: TabState[] = [];

  static __tabId: number = 0;

  static GetNewTabID(): number {
    return EditorTabManager.__tabId++;
  }

  constructor(){
    super();
    this.currentTab = undefined;
    this.tabs = [];
  }

  addTab(tab: TabState){
    //Check to see if the tab has the singleInstance flag set to TRUE
    if(tab.singleInstance){
      if(this.tabTypeExists(tab)){
        this.getTabByType(tab.constructor.name)?.show();
        return; //Return because the TabManager can only have one of these
      }
    }

    let alreadyAdded = this.tabs.find( (_tab: TabState) => _tab.id == tab.id) ? true : false;
    if(alreadyAdded){
      console.warn('Tab already added to the TabManager', tab);
      return;
    }

    //Check to see if a tab is already editing this resource
    let alreadyOpen = this.isResourceIdOpenInTab(tab.getResourceID());
    if(alreadyOpen != null){
      //Show the tab that is already open
      alreadyOpen.show();
      //return so that the rest of the function is not called
      return;
    }

    //The same editor already has this file open: show it rather than open a second copy
    const sameFile = this.findTabEditingSameFile(tab);
    if(sameFile){
      sameFile.show();
      return sameFile;
    }

    this.currentTab = tab;
    tab.attach(this);
    tab.show();
    this.tabs.push(tab);

    this.processEventListener('onTabAdded');

    return tab;
  }

  removeTab(tab: TabState){
    const length = this.tabs.length;
    const tabIndex = this.tabs.indexOf(tab);

    for(let i = 0; i < length; i++){
      if(tab == this.tabs[i]){
        console.log('removeTab', 'Tab found. Deleting');
        tab.destroy();
        this.tabs.splice(i, 1);
        break;
      }
    }
    try{
      if(this.currentTab == tab){
        let tabIndexToSelect = tabIndex-1;
        if(tabIndexToSelect < 0) tabIndexToSelect = 0;
        if(this.tabs.length){
          console.log('removeTab', 'Current tab removed. Trying to show sibling child');
          const t = this.tabs[tabIndexToSelect];
          if(t){
            console.log(t);
            t.show();
          }
        }
      }
    }catch(e){ console.log(e); }

    this.processEventListener('onTabRemoved');

  }

  moveTab(fromIndex: number, toIndex: number){
    if(!Number.isInteger(fromIndex) || !Number.isInteger(toIndex)){
      return false;
    }
    const maxIndex = this.tabs.length - 1;
    if(fromIndex < 0 || toIndex < 0 || fromIndex > maxIndex || toIndex > maxIndex){
      return false;
    }
    if(fromIndex === toIndex){
      return false;
    }

    const [tab] = this.tabs.splice(fromIndex, 1);
    if(!tab){
      return false;
    }
    this.tabs.splice(toIndex, 0, tab);
    this.processEventListener('onTabsReordered', [fromIndex, toIndex, tab]);
    return true;
  }

  //Checks the supplied resource ID against all open tabs and returns tab if it is found
  /** An open tab of the same editor type on the same file as `tab`, if any. */
  findTabEditingSameFile(tab: TabState): TabState | undefined {
    const ref = tab.getFile()?.toReferenceURI?.();
    if(!ref) return undefined;
    return this.tabs.find((open) =>
      open !== tab
      && open.constructor === tab.constructor
      && open.getFile()?.toReferenceURI?.() === ref
    );
  }

  isResourceIdOpenInTab(resID: number){

    if(resID){
      for(let i = 0; i < this.tabs.length; i++){
        if(this.tabs[i].getResourceID() == resID){
          return this.tabs[i];
        }
      }
    }

    return null;

  }

  getTabByType(tabClass: any){
    for(let i = 0; i < this.tabs.length; i++){
      if(this.tabs[i].constructor.name === tabClass)
        return this.tabs[i];
    }
    return;
  }

  tabTypeExists(tab: TabState){
    let tabClass = tab.constructor.name;
    for(let i = 0; i < this.tabs.length; i++){
      if(this.tabs[i].constructor.name === tabClass)
        return true;
    }
    return false;
  }

  hideAll(){
    for(let i = 0; i < this.tabs.length; i++){
      this.tabs[i].hide();
    }
  }

  /** Remove every tab without firing tab lifecycle events (used during app re-init / HMR). */
  clearAllTabs(){
    for(let i = this.tabs.length - 1; i >= 0; i--){
      this.tabs[i].destroy();
    }
    this.tabs.length = 0;
    this.currentTab = undefined;
  }

  restoreTabState(tabState: TabStoreState) {
    if(tabState.file){
      tabState.file = EditorFile.revive(tabState.file as Partial<EditorFile>);
      console.log('file', tabState.file);
    }
    const Tab = restorableTab(tabState.type);
    if(Tab){
      this.addTab(new Tab({editorFile: tabState.file}));
    }
  }

}
