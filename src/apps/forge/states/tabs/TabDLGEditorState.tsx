import React from "react";
import { TabState } from "@apps/forge/states/tabs/TabState";
import { EditorFile } from "@apps/forge/EditorFile";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { TabDLGEditor } from "@apps/forge/components/tabs/tab-dlg-editor/TabDLGEditor";
import { ForgeDLG, type ForgeDLGBranch } from "@apps/forge/dlg/ForgeDLG";
import { changedLine } from "@apps/forge/dlg/dlgChange";
import { parentOf, stepLine, type DLGDirection } from "@apps/forge/dlg/dlgSteps";
import { DLGVisits } from "@apps/forge/dlg/dlgVisits";
import { prefetchDlgNodeTexts } from "@apps/forge/dlg/dlgLocString";
import { forgeDlgSettings, type DLGGraphLayout, type DLGViewMode, type ForgeDLGSettings } from "@apps/forge/settings/forgeEditorsSettings";

/**
 * Conversation editor tab for.dlg GFF files.
 *
 * @file TabDLGEditorState.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** A pause this long in typing, in milliseconds, starts a new undo step. */
const TYPING_PAUSE = 1500;

/** The copied lines, for all conversation tabs, and the tab they are from. */
let clipboard: { branch: ForgeDLGBranch; from: TabDLGEditorState } | undefined;

export class TabDLGEditorState extends TabState {
  tabName: string = "DLG";
  dlg: ForgeDLG = ForgeDLG.createUntitled();
  #selectedId: string | undefined;
  /** The line the selected one was reached from, where that leads to it. */
  private via: string | undefined;
  /** Set for the selected line's text to take the cursor once it is on screen. */
  wantsTextFocus = false;
  private visits = new DLGVisits();
  /** Which line was selected when each undo step was taken. */
  private selectedThen = new WeakMap<ForgeDLG, string>();
  viewMode: DLGViewMode = forgeDlgSettings.get().viewMode;
  graphLayout: DLGGraphLayout = forgeDlgSettings.get().graphLayout;
  walkthrough = false;
  textByNodeId: Map<string, string> = new Map();

  constructor(options: BaseTabStateOptions = {}) {
    super(options);
    this.setContentView(<TabDLGEditor tab={this} />);
    this.openFile();
    this.saveTypes = [
      {
        description: "Odyssey Dialog File",
        accept: {
          "application/octet-stream": [".dlg"],
        },
      },
    ];
  }

  /** The selected line, or "root" for the conversation's settings. */
  get selectedId(): string | undefined {
    return this.#selectedId;
  }

  set selectedId(id: string | undefined) {
    this.follow(id);
    if (id) this.visits.visit(id);
  }

  private follow(id: string | undefined): void {
    const from = this.#selectedId === "root" ? "start" : this.#selectedId;
    if (id && from && parentOf(this.dlg, id, from) === from) this.via = from;
    this.#selectedId = id;
  }

  /** The line that leads to the selected one, or "start". */
  get parentId(): string | undefined {
    const id = this.selectedId;
    return id && this.dlg.getNode(id) ? parentOf(this.dlg, id, this.via) : undefined;
  }

  /** Change the view of this tab, and of those opened after it. */
  setView(view: Partial<ForgeDLGSettings>): void {
    Object.assign(this, view);
    forgeDlgSettings.set(view);
    this.processEventListener("onEditorFileChange", [this]);
  }

  private isThere = (id: string): boolean => id === "root" || !!this.dlg.getNode(id);

  canStep(step: -1 | 1): boolean {
    return this.visits.peek(step, this.isThere) !== undefined;
  }

  /** Back (-1) to the line selected before this one, or forward (1) again. */
  step(step: -1 | 1): boolean {
    const id = this.visits.go(step, this.isThere);
    if (!id) return false;
    this.follow(id);
    this.processEventListener("onEditorFileChange", [this]);
    return true;
  }

  protected captureUndoState(): ForgeDLG | undefined {
    if (!this.dlg) {
      return undefined;
    }
    const state = this.dlg.clone();
    if (this.selectedId) this.selectedThen.set(state, this.selectedId);
    return state;
  }

  protected applyUndoState(state: ForgeDLG): void {
    if (!state) {
      return;
    }
    const before = this.dlg;
    this.dlg = state.clone();
    this.refreshTexts();
    // Show what it changed.
    this.selectedId = changedLine(before, this.dlg, this.selectedThen.get(state)) ?? this.selectedId;
    if (this.selectedId && !this.dlg.getNode(this.selectedId) && this.selectedId !== "root") {
      this.selectedId = this.dlg.startingLinks[0]?.targetId || this.dlg.entries[0]?.id;
    }
    if (this.file instanceof EditorFile) {
      this.file.unsaved_changes = true;
    }
    this.processEventListener("onEditorFileChange", [this]);
    this.editorFileUpdated();
  }

  openFile(file?: EditorFile): Promise<ForgeDLG> {
    return new Promise<ForgeDLG>((resolve, reject) => {
      if (!file && this.file instanceof EditorFile) {
        file = this.file;
      }
      if (file instanceof EditorFile) {
        if (this.file != file) {
          this.file = file;
        }
        this.tabName = this.file.getFilename();
        const emptyNew = !(file.buffer instanceof Uint8Array && file.buffer.length)
          && !file.path
          && !file.archive_path;
        if (emptyNew) {
          this.dlg = ForgeDLG.createUntitled();
          this.refreshTexts();
          this.visits.clear();
          this.selectedId = this.dlg.startingLinks[0]?.targetId || this.dlg.entries[0]?.id;
          this.clearUndoHistory();
          this.processEventListener("onEditorFileLoad", [this]);
          resolve(this.dlg);
          return;
        }
        this.loadEditorFile(file, 'gff', (response) => {
          this.dlg = ForgeDLG.fromBuffer(response.buffer);
          this.refreshTexts();
          this.visits.clear();
          this.selectedId = this.dlg.startingLinks[0]?.targetId || this.dlg.entries[0]?.id;
          this.clearUndoHistory();
          this.processEventListener("onEditorFileLoad", [this]);
          resolve(this.dlg);
        }).catch(reject);
      } else {
        this.dlg = ForgeDLG.createUntitled();
        this.refreshTexts();
        this.selectedId = this.dlg.startingLinks[0]?.targetId;
        resolve(this.dlg);
      }
    });
  }

  /** Edits with the same `coalesceKey` in quick succession (typing in a field) are one undo step. */
  mutate(fn: (dlg: ForgeDLG) => void, coalesceKey?: string): void {
    if (coalesceKey) this.captureCoalescedUndo(coalesceKey, TYPING_PAUSE);
    else this.captureUndoSnapshot();
    fn(this.dlg);
    this.dlg.rebuildIndex();
    this.refreshTexts();
    if (this.file instanceof EditorFile) {
      this.file.unsaved_changes = true;
    }
    this.processEventListener("onEditorFileChange", [this]);
    this.editorFileUpdated();
  }

  /** Move a link among its line's, or a start among the starts. At the end of the list there is nothing to do, or to undo. */
  reorderLink(ownerId: string, linkId: string, direction: -1 | 1): void {
    if (!this.dlg.canReorderLink(ownerId, linkId, direction)) return;
    this.mutate((dlg) => { dlg.reorderLink(ownerId, linkId, direction); });
  }

  /** Along the links, as the arrow keys do. */
  stepAlong(direction: DLGDirection): boolean {
    const id = stepLine(this.dlg, this.selectedId ?? "root", direction, this.via);
    if (!id) return false;
    this.select(id);
    // In a loop the line it came back from may lead here too.
    if (direction === "in") this.via = undefined;
    return true;
  }

  /** Point a link at another line. */
  retargetLink(linkId: string, targetId: string): void {
    if (!this.dlg.canRetargetLink(linkId, targetId)) return;
    this.mutate((dlg) => { dlg.retargetLink(linkId, targetId); });
  }

  /** Write a new line under this one, or a new start for "start" or "root", with the cursor in its text. */
  addLineUnder(ownerId: string | undefined = this.selectedId, afterId?: string): void {
    const owner = this.dlg.getNode(ownerId ?? "")?.id ?? "start";
    this.mutate((dlg) => {
      const line = dlg.getNode(owner)?.kind === "entry" ? dlg.addReply() : dlg.addEntry();
      const link = dlg.addLink(owner, line.id);
      const links = dlg.linksOf(owner);
      const after = links.findIndex(({ targetId }) => targetId === afterId);
      if (link && after >= 0) links.splice(after + 1, 0, ...links.splice(links.indexOf(link), 1));
      this.selectedId = line.id;
    });
    this.editText();
  }

  /** Write a new line after the selected one, under the same line. */
  addLineBeside(): void {
    this.addLineUnder(this.parentId ?? "start", this.selectedId);
  }

  linkExisting(ownerId: string, targetId: string): void {
    if (ownerId === "start") this.addStart(targetId);
    else this.mutate((dlg) => { dlg.addLink(ownerId, targetId); });
  }

  /** Delete lines. When the selected one is among them, the line that led to it is selected. */
  deleteLines(ids: string[]): void {
    const parent = this.parentId;
    this.mutate((dlg) => {
      dlg.deleteNodes(ids);
      if (this.selectedId && !this.isThere(this.selectedId)) {
        this.selectedId = parent && this.isThere(parent) ? parent : dlg.startingLinks[0]?.targetId ?? "root";
      }
    });
  }

  /** Put the cursor in the text of the selected line. */
  editText(id: string | undefined = this.selectedId): void {
    this.wantsTextFocus = true;
    this.select(id);
  }

  addStart(id: string): void {
    if (this.dlg.isStart(id)) return;
    this.mutate((dlg) => { dlg.addStartingLink(id); });
  }

  /** How many lines are copied, counting those under the copied one. */
  get copiedCount(): number {
    return clipboard?.branch.nodes.length ?? 0;
  }

  /** Where a paste goes with this line selected: under it, or among the starts when none is. */
  private pasteOwner(id: string | undefined): string {
    return !id || id === "root" ? "start" : id;
  }

  copyBranch(id: string | undefined = this.selectedId): boolean {
    const branch = id ? this.dlg.copyBranch(id) : undefined;
    if (!branch) {
      return false;
    }
    clipboard = { branch, from: this };
    this.processEventListener("onEditorFileChange", [this]);
    return true;
  }

  canPasteBranch(id: string | undefined = this.selectedId): boolean {
    return !!clipboard && this.dlg.canPasteBranch(clipboard.branch, this.pasteOwner(id));
  }

  pasteBranch(id: string | undefined = this.selectedId): boolean {
    const copied = clipboard;
    if (!copied || !this.canPasteBranch(id)) {
      return false;
    }
    this.mutate((dlg) => {
      this.selectedId = dlg.pasteBranch(copied.branch, this.pasteOwner(id), copied.from === this)?.id ?? this.selectedId;
    });
    return true;
  }

  canDuplicateBranch(id: string | undefined = this.selectedId): boolean {
    return !!id && this.dlg.isOwned(id);
  }

  duplicateBranch(id: string | undefined = this.selectedId): boolean {
    if (!id || !this.canDuplicateBranch(id)) {
      return false;
    }
    this.mutate((dlg) => { this.selectedId = dlg.duplicateBranch(id)?.id ?? this.selectedId; });
    return true;
  }

  refreshTexts(): void {
    this.textByNodeId = prefetchDlgNodeTexts(this.dlg);
  }

  select(id: string | undefined): void {
    this.selectedId = id;
    this.processEventListener("onEditorFileChange", [this]);
  }

  updateFile(): void {
    // Export happens through getExportBuffer.
  }

  async getExportBuffer(resref?: string, ext?: string): Promise<Uint8Array> {
    if (this.dlg && (!ext || ext === "dlg")) {
      return this.dlg.getExportBuffer();
    }
    return super.getExportBuffer(resref, ext);
  }
}
