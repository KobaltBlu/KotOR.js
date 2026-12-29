import React from "react";
import { TabState } from "@apps/forge/states/tabs/TabState";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { TabERFEditor } from "@apps/forge/components/tabs/tab-erf-editor/TabERFEditor";
import { EditorFile } from "@apps/forge/EditorFile";
import { FileBrowserNode } from "@apps/forge/FileBrowserNode";
import {
  compareERFBrowserNodes,
  filterERFBrowserNodes,
  type ERFBrowserSortDir,
  type ERFBrowserSortKey,
  type ERFBrowserViewMode,
} from "@apps/forge/components/tabs/tab-erf-editor/ERFBrowserTypes";
import { archiveEntries, openArchive, type BrowsableArchive } from "@apps/forge/helpers/browsableArchive";
import { archiveBytesFor, archiveNameFor, editArchive, sameEntry, type ArchiveFile, type ArchiveLevel } from "@apps/forge/helpers/archiveEdit";
import { exportArchiveEntries } from "@apps/forge/helpers/exportArchiveEntries";
import { askOverwrite } from "@apps/forge/helpers/askOverwrite";
import { askText, notifyError } from "@apps/forge/messages/ForgeMessages";
import { forgeArchivesSettings } from "@apps/forge/settings/forgeEditorsSettings";

import * as KotOR from "@apps/forge/KotOR";

const arfArchiveTypes = [
  KotOR.ResourceTypes["erf"],
  KotOR.ResourceTypes["hak"],
  KotOR.ResourceTypes["mod"],
  KotOR.ResourceTypes["sav"],
  KotOR.ResourceTypes["rim"],
];

const ARCHIVE_DESCRIPTIONS: Record<string, string> = {
  erf: "Encapsulated Resource File (ERF)",
  mod: "Module Archive (MOD)",
  sav: "Saved Module Archive (SAV)",
  hak: "Hak Pak (HAK)",
  rim: "Resource Image (RIM)",
};

/**
 * An archive is saved as the kind it is: the games look for each by its
 * extension. An ERF may be saved as a hak pak too, and the other way round.
 */
function archiveSaveTypes(ext: string = ""): FilePickerAcceptType[] {
  const kind = ext.toLowerCase() in ARCHIVE_DESCRIPTIONS ? ext.toLowerCase() : "erf";
  const kinds = kind === "erf" ? ["erf", "hak"] : kind === "hak" ? ["hak", "erf"] : [kind];
  return kinds.map((k) => ({ description: ARCHIVE_DESCRIPTIONS[k], accept: { "application/octet-stream": [`.${k}`] } }));
}

export class TabERFEditorState extends TabState {
  tabName: string = `ERF`;
  erf: BrowsableArchive;
  /** The archive as it would be saved. */
  bytes: Uint8Array = new Uint8Array(0);
  /** Changes are made one after another. */
  private work: Promise<void> = Promise.resolve();

  /** Root group node whose children are the archive listing. */
  root: FileBrowserNode | undefined;
  files: FileBrowserNode[] = [];

  /** Breadcrumb path from root (inclusive) to the current folder. */
  cwdPath: FileBrowserNode[] = [];
  viewMode: ERFBrowserViewMode = "details";
  sortKey: ERFBrowserSortKey = "name";
  sortDir: ERFBrowserSortDir = "asc";
  filterQuery: string = "";
  /** Every selected node of the open folder. */
  private selection: ReadonlySet<FileBrowserNode> = new Set();
  /** The selected node the keyboard moves from. */
  private current: FileBrowserNode | undefined;
  /** Where a range starts. */
  private anchor: FileBrowserNode | undefined;
  browserGeneration: number = 0;

  get selectedNode(): FileBrowserNode | undefined {
    return this.current;
  }

  /** Select this node alone, or nothing. */
  set selectedNode(node: FileBrowserNode | undefined) {
    this.current = this.anchor = node;
    this.selection = new Set(node ? [node] : []);
  }

  constructor(options: BaseTabStateOptions = {}) {
    super(options);
    const archives = forgeArchivesSettings.get();
    this.viewMode = archives.defaultView;
    this.sortKey = archives.sortKey;
    this.sortDir = archives.sortDir;
    this.setContentView(<TabERFEditor tab={this}></TabERFEditor>);
    this.saveTypes = archiveSaveTypes(this.file?.ext);
    this.openFile();
  }

  public async openFile(file?: EditorFile) {
    if (!file && this.file instanceof EditorFile) {
      file = this.file;
    }

    if (!(file instanceof EditorFile)) {
      return undefined;
    }
    if (this.file != file) {
      this.file = file;
    }

    this.tabName = this.file.getFilename();

    const emptyNew =
      !(file.buffer instanceof Uint8Array && file.buffer.length) &&
      !file.path &&
      !file.archive_path;

    if (emptyNew) {
      const erf = this.erf = new KotOR.ERFObject();
      erf.inMemory = true;
      erf.buffer = new Uint8Array(0);
      const kind = file.reskey === KotOR.ResourceTypes.mod ? "mod" : file.reskey === KotOR.ResourceTypes.hak ? "hak" : "erf";
      erf.header.fileType = `${kind.toUpperCase()} `;
      erf.header.fileVersion = "V1.0";
      erf.header.languageCount = 0;
      erf.header.localizedStringSize = 0;
      erf.header.entryCount = 0;
      this.saveTypes = archiveSaveTypes(file.ext);
      this.root = new FileBrowserNode({
        name: this.tabName || kind.toUpperCase(),
        type: "group",
        data: {
          archive: this.erf,
          size: 0,
          offset: 0,
          resId: -1,
          resType: KotOR.ResourceTypes[kind],
          typeLabel: kind,
          isFolder: true,
        },
      });
      this.files = [];
      this.cwdPath = [this.root];
      this.selectedNode = undefined;
      this.bytes = erf.getExportBuffer();
      this.clearUndoHistory();
      this.notifyBrowserChanged();
      this.processEventListener("onEditorFileLoad", [this]);
      return this.erf;
    }

    await this.loadEditorFile(file, undefined, async (response) => {
      this.erf = await openArchive(response.buffer);
      this.bytes = response.buffer;
      this.clearUndoHistory();
      this.saveTypes = archiveSaveTypes(this.erf instanceof KotOR.RIMObject ? "rim" : file.ext);
      this.root = await this.buildFileBrowser(this.erf);
      this.root.name = this.tabName || this.root.name;
      this.files = this.root.nodes;
      this.cwdPath = [this.root];
      this.selectedNode = undefined;
      this.notifyBrowserChanged();
      this.processEventListener("onEditorFileLoad", [this]);
    });
    return this.erf;
  }

  async getExportBuffer(_resref?: string, ext?: string): Promise<Uint8Array> {
    await this.work;
    if (this.erf) {
      return archiveBytesFor(this.bytes, ext);
    }
    return super.getExportBuffer(_resref, ext);
  }

  async buildFileBrowser(archive: BrowsableArchive, parent?: FileBrowserNode) {
    if (!parent) {
      const fileType = (archive.header?.fileType || "ERF ").trim() || "ERF";
      parent = new FileBrowserNode({
        name: fileType,
        type: "group",
        data: {
          archive: archive,
          size: 0,
          offset: 0,
          resId: -1,
          resType: KotOR.ResourceTypes[fileType.toLowerCase()] ?? KotOR.ResourceTypes.erf,
          typeLabel: fileType.toLowerCase(),
          isFolder: true,
        },
      });
    }

    for (const key of archiveEntries(archive)) {
      const nested = arfArchiveTypes.includes(key.resType) ? await this.openNested(archive, key) : undefined;
      const isERF = !!nested;
      const typeLabel = KotOR.ResourceTypes.getKeyByValue(key.resType);
      const info = archive.getResourceInfo(key.resRef, key.resType);
      const node = new FileBrowserNode({
        name: `${key.resRef}.${typeLabel}`,
        type: isERF ? "group" : "resource",
        data: {
          archive: archive,
          resource: key,
          size: info?.size ?? 0,
          offset: info?.offset ?? 0,
          resId: key.resId,
          resType: key.resType,
          typeLabel,
          isFolder: isERF,
        },
      });
      if (nested) {
        node.data.nestedArchive = nested;
        await this.buildFileBrowser(nested, node);
      }
      parent.addChildNode(node);
    }
    return parent;
  }

  /** An archive inside this one. One that can't be read is listed as a plain file. */
  private async openNested(
    archive: BrowsableArchive,
    key: { resRef: string; resType: number },
  ): Promise<BrowsableArchive | undefined> {
    try {
      return await openArchive(await archive.getResourceBufferByResRef(key.resRef, key.resType));
    } catch (e) {
      console.warn("TabERFEditorState: nested archive not opened", key.resRef, e);
      return undefined;
    }
  }

  /** The archives from the file itself to the folder that is open. */
  private levels(): ArchiveLevel[] {
    return this.cwdPath.map((node, i) => i
      ? { archive: node.data.nestedArchive, entry: node.data.resource }
      : { archive: this.erf });
  }

  /** Show other bytes in place of these, staying in the same folder. */
  private async showBytes(bytes: Uint8Array, select?: string): Promise<void> {
    this.bytes = bytes;
    this.erf = await openArchive(bytes);
    const names = this.cwdPath.slice(1).map((node) => node.name);
    const root = await this.buildFileBrowser(this.erf);
    root.name = this.tabName || root.name;
    this.root = root;
    this.files = root.nodes;
    this.cwdPath = [root];
    for (const name of names) {
      const next = this.getCwd()?.nodes.find((node) => node.name === name && node.type === "group");
      if (!next) break;
      this.cwdPath = [...this.cwdPath, next];
    }
    this.selectedNode = this.getCwdChildren().find((node) => node.name === select);
    if (this.file) {
      this.file.buffer = bytes;
      this.file.unsaved_changes = true;
    }
    this.editorFileUpdated();
    this.notifyBrowserChanged();
  }

  private edit(label: string, change: (files: ArchiveFile[]) => ArchiveFile[], select?: string): Promise<void> {
    this.work = this.work.then(async () => {
      const before = this.bytes;
      try {
        const bytes = await editArchive(this.levels(), change);
        this.captureUndoSnapshot({ bytes: before }, label);
        await this.showBytes(bytes, select);
      } catch (e: any) {
        console.error("TabERFEditorState.edit", e);
        notifyError(`${label} failed. ${e?.message || e}`);
      }
    });
    return this.work;
  }

  protected captureUndoState(): { bytes: Uint8Array } | undefined {
    return this.erf ? { bytes: this.bytes } : undefined;
  }

  protected applyUndoState(state: { bytes: Uint8Array }): void {
    this.work = this.work
      .then(() => this.showBytes(state.bytes, this.selectedNode?.name))
      .catch((e) => console.error("TabERFEditorState.applyUndoState", e));
  }

  /** Add files from the computer to the folder that is open. */
  async addFiles(files: File[]): Promise<void> {
    const refused: string[] = [];
    let adding: Array<{ name: string; file: File; resRef: string; resType: number }> = [];
    for (const file of files) {
      const named = archiveNameFor(file.name);
      if ("problem" in named) refused.push(`${file.name}: ${named.problem}`);
      else adding.push({ name: file.name, file, ...named });
    }
    if (refused.length) {
      notifyError(`Not added. ${refused.slice(0, 4).join("; ")}${refused.length > 4 ? `; and ${refused.length - 4} more` : ""}.`);
    }
    if (!adding.length) return;
    const present = this.getCwdChildren().map((node) => node.data.resource);
    const there = adding.filter((item) => present.some((key) => sameEntry(key, item)));
    const answer = await askOverwrite(there.map((item) => item.name), adding.length, "the archive");
    if (answer === "cancel") return;
    if (answer === "keep") adding = adding.filter((item) => !there.includes(item));
    const loaded: ArchiveFile[] = [];
    for (const item of adding) {
      loaded.push({ resRef: item.resRef, resType: item.resType, data: new Uint8Array(await item.file.arrayBuffer()) });
    }
    await this.edit(loaded.length === 1 ? `Add ${adding[0].name}` : `Add ${loaded.length} files`, (old) => [
      ...old.map((file) => loaded.find((item) => sameEntry(file, item)) ?? file),
      ...loaded.filter((item) => !old.some((file) => sameEntry(file, item))),
    ], adding[0].name.toLowerCase());
  }

  /** Put another file's contents in place of an entry's, which keeps its name. */
  async replaceEntry(node: FileBrowserNode, file: File): Promise<void> {
    const key = node.data.resource;
    const data = new Uint8Array(await file.arrayBuffer());
    await this.edit(`Replace ${node.name}`, (files) => files.map((entry) => (sameEntry(entry, key) ? { ...entry, data } : entry)), node.name);
  }

  async removeEntries(nodes: FileBrowserNode[]): Promise<void> {
    const keys = nodes.map((node) => node.data?.resource).filter(Boolean);
    if (!keys.length) return;
    await this.edit(
      nodes.length === 1 ? `Remove ${nodes[0].name}` : `Remove ${nodes.length} files`,
      (files) => files.filter((file) => !keys.some((key) => sameEntry(file, key))),
    );
  }

  async exportEntries(nodes: FileBrowserNode[]): Promise<void> {
    const archive = this.getCurrentArchive();
    if (!archive) return;
    const folder = (this.getCwd()?.name || this.tabName).replace(/\.[^.]*$/, "");
    await exportArchiveEntries(archive, nodes.map((node) => node.data.resource).filter(Boolean), folder);
  }

  async renameEntry(node: FileBrowserNode): Promise<void> {
    const key = node.data.resource;
    const others = this.getCwdChildren().filter((other) => other !== node).map((other) => other.data.resource);
    const name = await askText({
      title: `Rename ${node.name}`,
      label: "Name",
      value: node.name,
      confirmLabel: "Rename",
      problem: (value) => {
        const named = archiveNameFor(value);
        if ("problem" in named) return `This name can't be used: ${named.problem}.`;
        return others.some((other) => sameEntry(other, named)) ? "The archive already has a file with that name." : undefined;
      },
    });
    if (!name) return;
    const named = archiveNameFor(name);
    if ("problem" in named) return;
    await this.edit(`Rename ${node.name}`, (files) => files.map((file) => (sameEntry(file, key) ? { ...file, ...named } : file)), name.trim().toLowerCase());
  }

  getCwd(): FileBrowserNode | undefined {
    return this.cwdPath[this.cwdPath.length - 1];
  }

  getCwdChildren(): FileBrowserNode[] {
    return this.getCwd()?.nodes || [];
  }

  getVisibleNodes(): FileBrowserNode[] {
    const filtered = filterERFBrowserNodes(this.getCwdChildren(), this.filterQuery);
    return [...filtered].sort((a, b) => compareERFBrowserNodes(a, b, this.sortKey, this.sortDir));
  }

  getCurrentArchive(): BrowsableArchive | undefined {
    const cwd = this.getCwd();
    if (cwd?.data?.nestedArchive) {
      return cwd.data.nestedArchive;
    }
    return cwd?.data?.archive || this.erf;
  }

  setViewMode(mode: ERFBrowserViewMode) {
    if (this.viewMode === mode) {
      return;
    }
    this.viewMode = mode;
    forgeArchivesSettings.set({ defaultView: mode });
    this.notifyBrowserChanged();
  }

  setSort(key: ERFBrowserSortKey, dir?: ERFBrowserSortDir) {
    const nextDir =
      dir ??
      (this.sortKey === key ? (this.sortDir === "asc" ? "desc" : "asc") : "asc");
    this.sortKey = key;
    this.sortDir = nextDir;
    forgeArchivesSettings.set({ sortKey: key, sortDir: nextDir });
    this.notifyBrowserChanged();
  }

  setFilterQuery(query: string) {
    this.filterQuery = query;
    this.notifyBrowserChanged();
  }

  /** Select a node alone, add it or take it out, or select up to it from the last one picked. */
  selectNode(node: FileBrowserNode | undefined, how: "only" | "toggle" | "range" = "only") {
    const visible = this.getVisibleNodes();
    const from = this.anchor ? visible.indexOf(this.anchor) : -1;
    const to = node ? visible.indexOf(node) : -1;
    if (how === "range" && from >= 0 && to >= 0) {
      this.selection = new Set(visible.slice(Math.min(from, to), Math.max(from, to) + 1));
      this.current = node;
    } else if (how === "toggle" && node) {
      const selection = new Set(this.selectedNodes);
      if (!selection.delete(node)) selection.add(node);
      this.selection = selection;
      this.anchor = node;
      this.current = selection.has(node) ? node : [...selection].pop();
    } else {
      this.selectedNode = node;
    }
    this.notifyBrowserChanged();
  }

  selectAll() {
    const visible = this.getVisibleNodes();
    this.selection = new Set(visible);
    if (!this.current || !this.selection.has(this.current)) this.current = this.anchor = visible[0];
    this.notifyBrowserChanged();
  }

  /** The selected nodes in the order they are listed. Ones the filter hides don't count. */
  get selectedNodes(): FileBrowserNode[] {
    return this.getVisibleNodes().filter((node) => this.selection.has(node));
  }

  enterFolder(node: FileBrowserNode) {
    if (node.type !== "group" && !node.data?.isFolder) {
      return;
    }
    this.cwdPath = [...this.cwdPath, node];
    this.selectedNode = undefined;
    this.filterQuery = "";
    this.notifyBrowserChanged();
  }

  navigateToBreadcrumb(index: number) {
    if (index < 0 || index >= this.cwdPath.length) {
      return;
    }
    this.cwdPath = this.cwdPath.slice(0, index + 1);
    this.selectedNode = undefined;
    this.filterQuery = "";
    this.notifyBrowserChanged();
  }

  notifyBrowserChanged() {
    this.browserGeneration += 1;
    this.processEventListener("onBrowserChanged", [this]);
  }
}
