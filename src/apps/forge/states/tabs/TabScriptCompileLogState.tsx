import React from "react";
import { TabState } from "@apps/forge/states/tabs";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { TabScriptCompileLog } from "@apps/forge/components/tabs/tab-script-compile-log/TabScriptCompileLog";
import type { TabTextEditorState } from "@apps/forge/states/tabs/TabTextEditorState";
import type { NssProblem } from "@apps/forge/helpers/nssSource";

const MAX_ENTRIES = 50;

export interface CompileLogEntry {
  id: number;
  time: Date;
  ok: boolean;
  message: string;
  problems: NssProblem[];
}

export class TabScriptCompileLogState extends TabState {

  tabName: string = `Compile Log`;
  /** Newest first. */
  entries: CompileLogEntry[] = [];
  #nextId: number = 1;

  constructor(options: BaseTabStateOptions = {}){
    super(options);

    this.setContentView(<TabScriptCompileLog tab={this} parentTab={options.parentTab as TabTextEditorState}></TabScriptCompileLog>);
  }

  add(entry: { ok: boolean; message: string; problems?: NssProblem[] }): void {
    this.entries = [{ id: this.#nextId++, time: new Date(), problems: [], ...entry }, ...this.entries].slice(0, MAX_ENTRIES);
    this.processEventListener('onLogChanged', []);
  }

}
