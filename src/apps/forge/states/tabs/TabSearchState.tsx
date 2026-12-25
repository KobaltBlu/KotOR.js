import React from "react";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { TabSearch } from "@apps/forge/components/tabs/tab-search/TabSearch";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { TabState } from "@apps/forge/states/tabs/TabState";

export interface SearchRequest {
  text: string;
  wholeName: boolean;
}

/** Search inside files. Asking for another search uses the tab that is open. */
export class TabSearchState extends TabState {

  tabName: string = `Search`;
  request?: SearchRequest;
  onRequest?: () => void;

  constructor(options: BaseTabStateOptions = {}){
    super(options);
    this.setContentView(<TabSearch tab={this}></TabSearch>);
  }

  static Open(request?: SearchRequest): void {
    const open = ForgeState.tabManager.tabs.find((tab): tab is TabSearchState => tab instanceof TabSearchState);
    const tab = open ?? new TabSearchState();
    if(request) tab.request = request;
    if(open){
      open.show();
      open.onRequest?.();
    }else{
      ForgeState.tabManager.addTab(tab);
    }
  }

  /** Every file that names this one. */
  static FindUses(filename: string): void {
    TabSearchState.Open({ text: filename.replace(/\.[^.]*$/, ''), wholeName: true });
  }
}
