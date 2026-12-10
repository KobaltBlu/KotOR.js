/**
 * Blueprint browser modal state: the UT* templates of one type from the
 * game, the loaded module's archives, Override and the project.
 *
 * The list shows straight away under the blueprints' names as files; the
 * game's display names are read in the background and kept for the session.
 *
 * @file ModalBlueprintBrowserState.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React from "react";
import { ModalBlueprintBrowser } from "@apps/forge/components/modal/ModalBlueprintBrowser";
import { ModalState } from "@apps/forge/states/modal/ModalState";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { ForgeGameObject } from "@apps/forge/module-editor/ForgeGameObject";
import { invalidateBlueprintSuggestCache } from "@apps/forge/helpers/blueprintResRefSuggest";
import { invalidateBlueprintThumbnailCache } from "@apps/forge/helpers/blueprintThumbnailCache";
import { resolveBlueprintBuffer } from "@apps/forge/helpers/blueprintThumbnailResolve";
import {
  BlueprintCatalogEntry,
  BlueprintCatalogSource,
  blueprintResRefFromPath,
  mergeBlueprintCatalog,
} from "@apps/forge/helpers/blueprintCatalog";
import { moduleArchiveBlueprints } from "@apps/forge/module-editor/blueprints/blueprintClone";
import * as KotOR from "@apps/forge/KotOR";

export type BlueprintType = "utc" | "utd" | "ute" | "uti" | "utp" | "utm" | "uts" | "utt" | "utw";

export interface BlueprintItem {
  resref: string;
  localizedName: string;
  source?: BlueprintCatalogSource;
  path?: string;
  /** For a module blueprint, the modules whose archives hold it. */
  modules?: string[];
  gff?: KotOR.GFFObject;
}

export interface BlueprintBrowserOptions {
  /** Copy a blueprint under a name of its own (shows a Clone button). */
  onClone?: (blueprint: BlueprintItem, type: BlueprintType) => void;
  /** What choosing a blueprint does, for its button: "Place", "Use"… */
  actionLabel?: string;
}

/** Which sources the list shows. */
export type BlueprintSourceFilter = "all" | BlueprintCatalogSource;
export type BlueprintSort = "name" | "resref" | "source";

/** A blueprint's main values, shown beside the list before it is chosen. */
export interface BlueprintDetails {
  fields: Array<{ label: string; value: string }>;
  scripts: Array<{ label: string; value: string }>;
  error?: string;
}

export const BLUEPRINT_TYPE_LABELS: Record<BlueprintType, string> = {
  utc: "Creatures",
  utd: "Doors",
  ute: "Encounters",
  uti: "Items",
  utp: "Placeables",
  utm: "Stores",
  uts: "Sounds",
  utt: "Triggers",
  utw: "Waypoints",
};

/** The values worth seeing for each type, by field label, in order. */
const DETAIL_FIELDS: Record<BlueprintType, Array<[string, string]>> = {
  utc: [["Appearance_Type", "Appearance"], ["FactionID", "Faction"], ["CurrentHitPoints", "Hit points"], ["Conversation", "Conversation"], ["Race", "Race"], ["Gender", "Gender"]],
  utd: [["GenericType", "Door type"], ["Appearance", "Appearance"], ["Locked", "Locked"], ["Plot", "Plot"], ["Conversation", "Conversation"], ["LinkedTo", "Linked to"]],
  ute: [["Faction", "Faction"], ["Difficulty", "Difficulty"], ["Active", "Active"], ["MaxCreatures", "Max creatures"], ["CreatureList", "Creatures"]],
  uti: [["BaseItem", "Base item"], ["Cost", "Cost"], ["Charges", "Charges"], ["StackSize", "Stack size"], ["Plot", "Plot"], ["PropertiesList", "Properties"]],
  utp: [["Appearance", "Appearance"], ["Static", "Static"], ["Useable", "Useable"], ["HasInventory", "Has inventory"], ["Locked", "Locked"], ["Conversation", "Conversation"], ["ItemList", "Items"]],
  utm: [["MarkUp", "Mark-up"], ["MarkDown", "Mark-down"], ["BuySellFlag", "Buys/sells"], ["ItemList", "Items"]],
  uts: [["Active", "Active"], ["Looping", "Looping"], ["Positional", "Positional"], ["Volume", "Volume"], ["MinDistance", "Min distance"], ["MaxDistance", "Max distance"], ["Sounds", "Sounds"]],
  utt: [["Type", "Trigger type"], ["Faction", "Faction"], ["Cursor", "Cursor"], ["LinkedTo", "Linked to"], ["TrapFlag", "Trap"]],
  utw: [["HasMapNote", "Map note"], ["MapNote", "Map note text"], ["Appearance", "Appearance"]],
};

/** How many game blueprints are read at once while their names are filled in. */
const NAME_READS_AT_ONCE = 16;

/**
 * The game's blueprint names are kept between sessions (they only change
 * with the game's own files), one record per game and type.
 */
function storedNamesKey(type: BlueprintType): string {
  return `forge.blueprintNames.v1.${KotOR.ApplicationProfile?.GameKey ?? "game"}.${type}`;
}

function readStoredNames(type: BlueprintType): Map<string, string> {
  try {
    const raw = window.localStorage?.getItem(storedNamesKey(type));
    if (raw) return new Map(Object.entries(JSON.parse(raw) as Record<string, string>));
  } catch {
    // Read again from the game.
  }
  return new Map();
}

function storeNames(type: BlueprintType, names: Map<string, string>): void {
  try {
    window.localStorage?.setItem(storedNamesKey(type), JSON.stringify(Object.fromEntries(names)));
  } catch {
    // Kept for this session only.
  }
}

export function blueprintItemKey(item: BlueprintItem): string {
  return `${item.source || "game"}:${item.resref}`;
}

/** The name a blueprint shows under: its in-game name, else its tag, else its file name. */
export function blueprintDisplayName(root: KotOR.GFFStruct | undefined, fallback: string): string {
  if (!root) return fallback;
  const loc = (label: string): string => {
    if (!root.hasField(label)) return "";
    try {
      return String(root.getFieldByLabel(label).getCExoLocString()?.getValue() || "").trim();
    } catch {
      return "";
    }
  };
  const name = loc("LocalizedName") || [loc("FirstName"), loc("LastName")].filter(Boolean).join(" ");
  if (name) return name;
  if (root.hasField("Tag")) {
    const tag = String(root.getFieldByLabel("Tag").getValue() || "").trim();
    if (tag) return tag;
  }
  return fallback;
}

function fieldText(root: KotOR.GFFStruct, label: string): string {
  const field = root.getFieldByLabel(label);
  if (!field) return "";
  try {
    const type = field.getType();
    if (type === KotOR.GFFDataType.CEXOLOCSTRING) {
      return String(field.getCExoLocString()?.getValue() || "");
    }
    if (type === KotOR.GFFDataType.LIST) {
      return String(field.getChildStructs()?.length ?? 0);
    }
    const value = field.getValue();
    return value === undefined || value === null ? "" : String(value);
  } catch {
    return "";
  }
}

export class ModalBlueprintBrowserState extends ModalState {
  /** The game's blueprint names by type, read once a session. */
  static gameNames: Map<BlueprintType, Map<string, string>> = new Map();
  static gameNamesDone: Set<BlueprintType> = new Set();

  selectedBlueprintType: BlueprintType;
  items: BlueprintItem[] = [];
  filteredItems: BlueprintItem[] = [];
  searchQuery: string = "";
  sourceFilter: BlueprintSourceFilter = "all";
  sort: BlueprintSort = "name";
  /** The highlighted blueprint, by {@link blueprintItemKey}. */
  selectedKey: string = "";
  /** The blueprint chosen last time, highlighted when the list first shows. */
  initialResRef: string;
  /** Whether game names are still being read. */
  namesPending = false;
  actionLabel: string;
  onBlueprintSelect?: (blueprint: BlueprintItem, type: BlueprintType) => void;
  onBlueprintClone?: (blueprint: BlueprintItem, type: BlueprintType) => void;

  private loadToken = 0;
  private details = new Map<string, Promise<BlueprintDetails>>();

  static invalidateCache(): void {
    ModalBlueprintBrowserState.gameNames = new Map();
    ModalBlueprintBrowserState.gameNamesDone = new Set();
    ForgeGameObject.invalidateProjectTemplatePathCache();
    invalidateBlueprintSuggestCache();
    void invalidateBlueprintThumbnailCache();
  }

  constructor(
    blueprintType: BlueprintType,
    onBlueprintSelect?: (blueprint: BlueprintItem, type: BlueprintType) => void,
    options?: BlueprintBrowserOptions,
    initial?: string
  ) {
    super();
    this.onBlueprintClone = options?.onClone;
    this.actionLabel = options?.actionLabel || "Choose";
    this.selectedBlueprintType = blueprintType;
    this.initialResRef = String(initial || "").trim().toLowerCase();
    this.title = `Blueprint Browser - ${BLUEPRINT_TYPE_LABELS[blueprintType]}`;
    this.onBlueprintSelect = onBlueprintSelect;
    this.setView(<ModalBlueprintBrowser modal={this} />);
    void this.loadBlueprints();
  }

  /** The names read so far for `type`'s game and module blueprints. */
  static namesFor(type: BlueprintType): Map<string, string> {
    let names = ModalBlueprintBrowserState.gameNames.get(type);
    if (!names) {
      names = readStoredNames(type);
      ModalBlueprintBrowserState.gameNames.set(type, names);
    }
    return names;
  }

  /** The game's blueprints of `type`, under the names read so far. */
  gameBlueprints(type: BlueprintType): Array<{ resref: string; localizedName?: string }> {
    const resType = KotOR.ResourceTypes[type];
    if (!resType) return [];
    const names = ModalBlueprintBrowserState.namesFor(type);
    return (KotOR.KEYManager?.Key?.keys || [])
      .filter((key: KotOR.IKEYEntry) => key.resType === resType)
      .map((key: KotOR.IKEYEntry) => ({ resref: key.resRef, localizedName: names?.get(key.resRef.toLowerCase()) }));
  }

  async loadBlueprints() {
    const type = this.selectedBlueprintType;
    const token = ++this.loadToken;
    try {
      const [overrideEntries, projectEntries] = await Promise.all([
        listDirectoryBlueprintEntries(
          () => KotOR.GameFileSystem.readdir("Override", { recursive: true }),
          type,
          async (rel) => KotOR.GameFileSystem.readFile(rel)
        ),
        listDirectoryBlueprintEntries(
          async () => (ProjectFileSystem.hasRoot() ? ProjectFileSystem.readdir("", { recursive: true }) : []),
          type,
          async (rel) => ProjectFileSystem.readFile(rel)
        ),
      ]);
      if (token !== this.loadToken) return;
      const names = ModalBlueprintBrowserState.namesFor(type);
      const merged = mergeBlueprintCatalog([
        { source: "game", entries: this.gameBlueprints(type) },
        {
          source: "module",
          entries: [...moduleArchiveBlueprints(type)].map(([resref, modules]) => ({ resref, modules, localizedName: names?.get(resref) })),
        },
        { source: "override", entries: overrideEntries },
        { source: "project", entries: projectEntries },
      ]);
      this.items = merged.map((entry: BlueprintCatalogEntry) => ({
        resref: entry.resref,
        localizedName: entry.localizedName || entry.resref,
        source: entry.source,
        path: entry.path,
        modules: entry.modules,
      }));
      if (!this.selectedKey && this.initialResRef) {
        const initial = this.items.find((item) => item.resref.toLowerCase() === this.initialResRef);
        if (initial) this.selectedKey = blueprintItemKey(initial);
      }
      this.applyFilter(false);
      // Done once every game and module blueprint has a name, stored or read this session.
      if (this.items.every((item) => (item.source !== "game" && item.source !== "module") || names.has(item.resref.toLowerCase()))) {
        ModalBlueprintBrowserState.gameNamesDone.add(type);
      }
      this.namesPending = !ModalBlueprintBrowserState.gameNamesDone.has(type);
      this.processEventListener("onBlueprintsLoaded", [this]);
      if (this.namesPending) void this.readGameNames(type, token);
    } catch (error) {
      console.error(`Failed to load ${type} blueprints`, error);
      this.items = [];
      this.filteredItems = [];
      this.processEventListener("onBlueprintsLoaded", [this]);
    }
  }

  /** Read the game's (and module archives') blueprint names, updating the list as they come in. */
  private async readGameNames(type: BlueprintType, token: number): Promise<void> {
    const names = ModalBlueprintBrowserState.namesFor(type);
    const pending = this.items.filter((item) => (item.source === "game" || item.source === "module") && !names.has(item.resref.toLowerCase()));
    let next = 0;
    let sinceUpdate = 0;
    const worker = async () => {
      while (next < pending.length && token === this.loadToken) {
        const item = pending[next++];
        let name = item.resref;
        try {
          const buffer = await resolveBlueprintBuffer(item, type);
          if (buffer?.byteLength) name = blueprintDisplayName(new KotOR.GFFObject(buffer).RootNode, item.resref);
        } catch {
          // Shown under its file name.
        }
        names.set(item.resref.toLowerCase(), name);
        item.localizedName = name;
        if (++sinceUpdate >= 48) {
          sinceUpdate = 0;
          this.applyFilter();
        }
      }
    };
    await Promise.all(Array.from({ length: NAME_READS_AT_ONCE }, worker));
    if (token !== this.loadToken) return;
    ModalBlueprintBrowserState.gameNamesDone.add(type);
    storeNames(type, names);
    this.namesPending = false;
    this.applyFilter();
  }

  private sortItems(items: BlueprintItem[]): BlueprintItem[] {
    const byResref = (a: BlueprintItem, b: BlueprintItem) => a.resref.localeCompare(b.resref);
    if (this.sort === "resref") return items.sort(byResref);
    if (this.sort === "source") {
      const rank: Record<BlueprintCatalogSource, number> = { project: 0, override: 1, module: 2, game: 3 };
      return items.sort((a, b) => rank[a.source || "game"] - rank[b.source || "game"] || byResref(a, b));
    }
    return items.sort((a, b) => a.localizedName.localeCompare(b.localizedName, undefined, { sensitivity: "base" }) || byResref(a, b));
  }

  /** How many blueprints each source has (for the filter buttons). */
  sourceCounts(): Record<BlueprintSourceFilter, number> {
    const counts: Record<BlueprintSourceFilter, number> = { all: this.items.length, project: 0, override: 0, module: 0, game: 0 };
    for (const item of this.items) counts[item.source || "game"]++;
    return counts;
  }

  applyFilter(notify = true) {
    const query = this.searchQuery;
    const filter = this.sourceFilter;
    this.filteredItems = this.sortItems(this.items.filter((item) =>
      (filter === "all" || (item.source || "game") === filter)
      && (!query
        || item.resref.toLowerCase().includes(query)
        || item.localizedName.toLowerCase().includes(query)
        || !!item.modules?.some((module) => module.includes(query)))
    ));
    // A highlight the filter hides moves to the first blueprint left.
    if (this.items.length && !this.filteredItems.some((item) => blueprintItemKey(item) === this.selectedKey)) {
      this.selectedKey = this.filteredItems[0] ? blueprintItemKey(this.filteredItems[0]) : "";
    }
    if (notify) this.processEventListener("onSearchChanged", [this]);
  }

  setSearchQuery(query: string) {
    this.searchQuery = query.toLowerCase();
    this.applyFilter();
  }

  setSourceFilter(filter: BlueprintSourceFilter) {
    this.sourceFilter = filter;
    this.applyFilter();
  }

  setSort(sort: BlueprintSort) {
    this.sort = sort;
    this.applyFilter();
  }

  /** The highlighted blueprint, if it is in the list as filtered. */
  selectedItem(): BlueprintItem | undefined {
    return this.filteredItems.find((item) => blueprintItemKey(item) === this.selectedKey);
  }

  setSelected(item: BlueprintItem | undefined) {
    this.selectedKey = item ? blueprintItemKey(item) : "";
    this.processEventListener("onSelectionChanged", [this]);
  }

  /** A blueprint's main values, read once. */
  loadDetails(item: BlueprintItem): Promise<BlueprintDetails> {
    const key = blueprintItemKey(item);
    let pending = this.details.get(key);
    if (!pending) {
      pending = readBlueprintDetails(item, this.selectedBlueprintType);
      this.details.set(key, pending);
    }
    return pending;
  }

  cloneBlueprint(blueprint: BlueprintItem) {
    if (!this.onBlueprintClone) return;
    this.close();
    this.onBlueprintClone(blueprint, this.selectedBlueprintType);
  }

  selectBlueprint(blueprint: BlueprintItem) {
    if (this.onBlueprintSelect) {
      this.onBlueprintSelect(blueprint, this.selectedBlueprintType);
    }
    this.close();
  }

  close() {
    this.loadToken++;
    super.close();
  }
}

export { resolveBlueprintBuffer };

async function readBlueprintDetails(item: BlueprintItem, type: BlueprintType): Promise<BlueprintDetails> {
  try {
    const buffer = await resolveBlueprintBuffer(item, type);
    if (!buffer?.byteLength) return { fields: [], scripts: [], error: "Couldn't read this blueprint." };
    const root = new KotOR.GFFObject(buffer).RootNode;
    const fields: BlueprintDetails["fields"] = [];
    if (root.hasField("Tag")) fields.push({ label: "Tag", value: fieldText(root, "Tag") });
    for (const [label, title] of DETAIL_FIELDS[type] || []) {
      if (!root.hasField(label)) continue;
      const value = fieldText(root, label);
      if (value !== "") fields.push({ label: title, value });
    }
    const scripts = root.fields
      .filter((field) => /^(On|Script)/.test(field.label) && field.getType() === KotOR.GFFDataType.RESREF)
      .map((field) => ({ label: field.label, value: String(field.getValue() || "") }))
      .filter((entry) => entry.value);
    if (root.hasField("Comment")) {
      const comment = fieldText(root, "Comment").trim();
      if (comment) fields.push({ label: "Comment", value: comment });
    }
    return { fields, scripts };
  } catch (error) {
    return { fields: [], scripts: [], error: error instanceof Error ? error.message : String(error) };
  }
}

async function listDirectoryBlueprintEntries(
  read: () => Promise<string[]>,
  type: BlueprintType,
  readFile: (path: string) => Promise<Uint8Array>
): Promise<Array<{ resref: string; localizedName?: string; path?: string }>> {
  try {
    const entries = await read();
    const matches = entries
      .map((entry) => String(entry || ""))
      .map((rel) => ({ rel, resref: blueprintResRefFromPath(rel, type) }))
      .filter((entry): entry is { rel: string; resref: string } => !!entry.resref);
    return await Promise.all(matches.map(async ({ rel, resref }) => {
      let localizedName = resref;
      try {
        const buffer = await readFile(rel);
        if (buffer?.byteLength) localizedName = blueprintDisplayName(new KotOR.GFFObject(buffer).RootNode, resref);
      } catch {
        // Shown under its file name when it can't be read.
      }
      return { resref, localizedName, path: rel };
    }));
  } catch {
    return [];
  }
}
