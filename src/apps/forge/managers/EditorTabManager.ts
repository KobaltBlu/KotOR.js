import { EditorFile } from "@apps/forge/EditorFile";
import { EventListenerModel } from "@apps/forge/EventListenerModel";
import type { RecoveryCopy } from "@apps/forge/recovery/recoveryStore";
import { TabStoreState } from "@apps/forge/interfaces/TabStoreState";
import { 
  TabAREEditorState, TabBIKPlayerState, TabCombatSimState, TabDLGEditorState, TabERFEditorState, TabGFFEditorState, TabGUIEditorState,
  TabHexEditorState, TabIFOEditorState, TabImageViewerState, TabJRLEditorState, TabLIPEditorState, TabLYTEditorState,
  TabModelViewerState, TabPTHEditorState, TabQuickStartState, TabSaveGameEditorState, TabSpellBuilderState, TabSpellDesignerState, TabSSFEditorState, TabTextEditorState,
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
  TabAREEditorState, TabBIKPlayerState, TabCombatSimState, TabDLGEditorState, TabERFEditorState, TabGFFEditorState, TabGUIEditorState,
  TabHexEditorState, TabIFOEditorState, TabImageViewerState, TabJRLEditorState, TabLIPEditorState, TabLYTEditorState,
  TabModelViewerState, TabPTHEditorState, TabQuickStartState, TabSaveGameEditorState, TabSpellBuilderState, TabSpellDesignerState, TabSSFEditorState, TabTextEditorState,
  TabTLKEditorState, TabTwoDAEditorState, TabUTCEditorState, TabUTDEditorState, TabUTEEditorState, TabUTIEditorState,
  TabUTMEditorState, TabUTPEditorState, TabUTSEditorState, TabUTTEditorState, TabUTWEditorState, TabWOKEditorState,
} as Record<string, RestorableTab>)[type];

/** Canvases measure themselves again when the window says it changed size. */
const resizeEditors = () => {
  if(typeof window !== 'undefined' && window.dispatchEvent) setTimeout(() => window.dispatchEvent(new Event('resize')));
};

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
  /** The tab shown on the right, when two are shown side by side. */
  sideTab?: TabState;
  /** The tab shown in the main place. The current tab is this one or the side one. */
  mainTab?: TabState;
  /** Part of the width the main place takes when split. */
  splitRatio = 0.5;
  private closed: TabStoreState[] = [];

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
    if(tabIndex >= 0 && restorableTab(tab.type)) this.rememberClosed(tab);

    for(let i = 0; i < length; i++){
      if(tab == this.tabs[i]){
        console.log('removeTab', 'Tab found. Deleting');
        tab.destroy();
        this.tabs.splice(i, 1);
        break;
      }
    }
    try{
      const wasCurrent = this.currentTab == tab;
      if(this.sideTab == tab){
        this.sideTab = undefined;
        if(this.mainTab) this.mainTab.show();
        resizeEditors();
      }else if(this.mainTab == tab){
        this.mainTab = undefined;
        const others = this.tabs.filter((other) => other !== this.sideTab);
        const next = others[Math.max(0, Math.min(tabIndex, others.length) - 1)];
        if(next){
          const side = this.sideTab;
          next.show();
          if(side && !wasCurrent) this.focusTab(side);
        }else if(this.sideTab){
          this.unsplit();
        }
      }
      if(!this.tabs.length) this.currentTab = undefined;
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

  /** Make way for a tab about to be shown: the other side stays as it is. */
  makeRoomFor(tab: TabState){
    if(tab !== this.sideTab) this.mainTab = tab;
    const other = tab === this.sideTab ? this.mainTab : this.sideTab;
    for(const open of this.tabs){
      if(open === other) open.releaseKeys();
      else open.hide();
    }
  }

  /** Make a tab that is already on screen the one commands and keys go to. */
  focusTab(tab: TabState){
    if(tab === this.currentTab || !tab.visible) return;
    this.currentTab?.releaseKeys();
    this.currentTab = tab;
    tab.takeKeys();
    this.processEventListener('onTabShow', [tab]);
  }

  canSplit(tab?: TabState): boolean {
    return !!tab && tab !== this.sideTab && this.tabs.length > 1;
  }

  /** Show a tab on the right, next to another one. */
  splitWith(tab: TabState){
    if(!this.canSplit(tab)) return;
    const before = this.sideTab;
    const index = this.tabs.indexOf(tab);
    const main = this.mainTab && this.mainTab !== tab
      ? this.mainTab
      : before ?? this.tabs[index - 1] ?? this.tabs[index + 1];
    this.sideTab = undefined;
    main.show();
    this.sideTab = tab;
    tab.show();
    resizeEditors();
  }

  unsplit(){
    const keep = this.currentTab && this.tabs.includes(this.currentTab) ? this.currentTab : this.sideTab;
    this.sideTab = undefined;
    keep?.show();
    resizeEditors();
  }

  focusOtherSide(){
    const other = this.currentTab === this.sideTab ? this.mainTab : this.sideTab;
    if(other) this.focusTab(other);
  }

  setSplitRatio(ratio: number){
    this.splitRatio = Math.min(0.8, Math.max(0.2, ratio));
    this.processEventListener('onTabsReordered');
    resizeEditors();
  }

  private rememberClosed(tab: TabState){
    const file = tab.file?.toStored?.() as unknown as EditorFile;
    // A file that was never saved has nothing to open again.
    if(!file || !tab.file?.toReferenceURI?.()) return;
    this.closed = [...this.closed.filter((other) => JSON.stringify(other.file) !== JSON.stringify(file)), { type: tab.type, file }].slice(-20);
  }

  /** Take closed files off the list that Reopen Closed Editor uses. */
  forgetClosed(which: (file: EditorFile) => boolean){
    this.closed = this.closed.filter((state) => !state.file || !which(state.file as EditorFile));
  }

  canReopenClosed(): boolean {
    return this.closed.length > 0;
  }

  reopenClosed(){
    const last = this.closed.pop();
    if(last) this.restoreTabState(last);
  }

  /** Remove every tab without firing tab lifecycle events (used during app re-init / HMR). */
  clearAllTabs(){
    for(let i = this.tabs.length - 1; i >= 0; i--){
      this.tabs[i].destroy();
    }
    this.tabs.length = 0;
    this.currentTab = undefined;
    this.sideTab = undefined;
    this.mainTab = undefined;
  }

  /** Open a recovery copy in its editor, as unsaved changes. */
  restoreCopy(copy: RecoveryCopy): TabState | undefined {
    const Tab = restorableTab(copy.tabType);
    if(!Tab) return;
    const file = EditorFile.revive({ ...copy.file });
    const tab = new Tab({ editorFile: file });
    if(this.addTab(tab) !== tab) return;
    if(copy.state !== undefined){
      const apply = () => {
        tab.removeEventListener('onEditorFileLoad', apply);
        tab.applyRecoveryState(copy.state);
      };
      tab.addEventListener('onEditorFileLoad', apply);
    }
    file.unsaved_changes = true;
    return tab;
  }

  restoreTabState(tabState: TabStoreState): TabState | undefined {
    if(tabState.file){
      tabState.file = EditorFile.revive(tabState.file as Partial<EditorFile>);
      console.log('file', tabState.file);
    }
    const Tab = restorableTab(tabState.type);
    if(Tab){
      return this.addTab(new Tab({editorFile: tabState.file}));
    }
  }

}
