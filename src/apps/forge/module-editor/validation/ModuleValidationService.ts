/**
 * Incremental module validation service.
 *
 * @file ModuleValidationService.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { decodeGameText } from "@apps/forge/helpers/gameText";
import { hasNssEntryPoint } from "@apps/forge/helpers/nssSource";
import { EventListenerModel } from "@apps/forge/EventListenerModel";
import type { ForgeModule } from "@apps/forge/module-editor/ForgeModule";
import type { ForgeArea } from "@apps/forge/module-editor/ForgeArea";
import type { ForgeGameObject } from "@apps/forge/module-editor/ForgeGameObject";
import { PerformanceBaseline } from "@apps/forge/module-editor/kernel/PerformanceBaseline";
import {
  emptyValidationReport,
  summarizeIssues,
  ValidationIssue,
  ValidationReport,
} from "@apps/forge/module-editor/validation/ModuleValidationTypes";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import * as KotOR from "@apps/forge/KotOR";
import { modulePackFilename } from "@apps/forge/helpers/exportProjectModule";
import {
  gameHasModule,
  readGameModuleTargets,
  TRANSITION_NONE,
  TRANSITION_TO_DOOR,
  type TransitionTarget,
} from "@apps/forge/module-editor/moduleTransitions";
import { indexProjectFiles, indexProjectScripts, locateConversation, locateScript, scriptSlotsOf } from "@apps/forge/module-editor/moduleScripts";
import { compiledNcsPathForProjectNss } from "@apps/forge/helpers/forgeNcsCompilePaths";
import { sharesBlueprint, uniqueTagRenames, type TaggedObject } from "@apps/forge/module-editor/validation/tagFixes";
import { isBlueprintExt, locateBlueprint, projectFileIndex, type BlueprintExt } from "@apps/forge/module-editor/blueprints/blueprintClone";
import { changedSinceCompiled, dialogScripts, inventoryItems, ProjectFileReader } from "@apps/forge/module-editor/validation/fileReferences";
import { linkRooms } from "@apps/forge/module-editor/room/roomLinks";

let issueSeq = 1;

function issue(
  severity: ValidationIssue["severity"],
  category: ValidationIssue["category"],
  message: string,
  extra: Partial<ValidationIssue> = {},
): ValidationIssue {
  return {
    id: `val-${issueSeq++}`,
    severity,
    category,
    message,
    ...extra,
  };
}

function objectKey(object: ForgeGameObject): string {
  return String((object as any).uuid || (object as any).tag || object.templateResRef || "");
}

/** The editor's name for an object, for issue text. */
function objectName(object: ForgeGameObject): string {
  return object.getEditorName?.() || String((object as any).tag || object.templateResRef || object.constructor.name.replace("Forge", ""));
}

/** Doors and waypoints keep their tag in the GIT, so a new tag is saved with the module. */
function tagIsInstanceField(object: ForgeGameObject): boolean {
  return /^Forge(Door|Waypoint)$/.test(object.constructor?.name || "");
}

/** "a, b, c and 2 more". */
function listed(names: string[]): string {
  return `${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""}`;
}

export class ModuleValidationService extends EventListenerModel {
  private dialogs = new ProjectFileReader(dialogScripts);
  private lastReport: ValidationReport = emptyValidationReport();
  private running: Promise<void> = Promise.resolve();

  getReport(): ValidationReport {
    return this.lastReport;
  }

  async validateModule(module: ForgeModule | undefined): Promise<ValidationReport> {
    // A run under way may have read what has changed since: wait, then look again.
    const previous = this.running;
    let finish = (): void => undefined;
    const current = new Promise<void>((resolve) => { finish = resolve; });
    this.running = previous.then(() => current);
    await previous;
    const start = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      const issues: ValidationIssue[] = [];
      if (!module?.area) {
        issues.push(issue("error", "export", "Module has no area loaded."));
      } else {
        this.validateArea(module.area, issues);
        this.validateRooms(module.area, issues);
        await this.validateTransitions(module, issues);
        await this.validateScriptSlots(module, issues);
        await this.validateDialogScripts(issues);
        await this.validateBlueprints(module.area, issues);
        await this.validateProjectFiles(module.area, issues);
      }
      const end = typeof performance !== "undefined" ? performance.now() : Date.now();
      this.lastReport = summarizeIssues(issues, end - start);
      PerformanceBaseline.mark("validation.run", this.lastReport.durationMs, `${issues.length} issues`);
      this.processEventListener("onValidationCompleted", [this.lastReport]);
      return this.lastReport;
    } finally {
      finish();
    }
  }

  private validateArea(area: ForgeArea, issues: ValidationIssue[]): void {
    const tagCounts = new Map<string, ForgeGameObject[]>();
    const all = this.collectObjects(area);
    for (const object of all) {
      const tag = String((object as any).tag || "").trim();
      if (tag) {
        const list = tagCounts.get(tag.toLowerCase()) || [];
        list.push(object);
        tagCounts.set(tag.toLowerCase(), list);
      }
      const template = String(object.templateResRef || "").trim();
      if (!template && this.requiresTemplate(object)) {
        issues.push(issue("error", "template", `${objectName(object)} has no template ResRef.`, {
          objectUuid: objectKey(object),
          objectTag: tag || undefined,
          objects: [object],
          field: "TemplateResRef",
          fixHint: "Assign a blueprint ResRef in the inspector, or delete the object.",
          fix: { kind: "delete-objects", label: "Delete" },
        }));
      }
      // Triggers and encounters are areas: with fewer than 3 corners nothing can be inside.
      const { vertices } = object as { vertices?: unknown };
      if (Array.isArray(vertices) && vertices.length < 3) {
        issues.push(issue("warning", "geometry", `${objectName(object)} has fewer than 3 vertices.`, {
          objectUuid: objectKey(object),
          objectTag: tag || undefined,
          objects: [object],
          fixHint: "Add vertices in the inspector, or delete the object.",
          fix: { kind: "delete-objects", label: "Delete" },
        }));
      }
    }
    const taken = new Set(tagCounts.keys());
    for (const [tag, list] of tagCounts) {
      if (list.length < 2) continue;
      const tagged = list.map((object) => ({
        object,
        tag: String((object as any).tag || ""),
        templateResRef: String(object.templateResRef || ""),
        kind: object.constructor?.name || "",
        renamable: tagIsInstanceField(object),
      }));
      if (sharesBlueprint(tagged)) {
        issues.push(issue("info", "tag", `${list.length} objects from blueprint "${tagged[0].templateResRef}" share tag "${tag}".`, {
          objectTag: tag,
          objects: list,
          fixHint: "Common for creatures and placeables of one template; scripts can reach each with GetObjectByTag's index.",
        }));
        continue;
      }
      const renames = uniqueTagRenames<TaggedObject & { object: ForgeGameObject }>(tagged, taken);
      issues.push(issue("warning", "tag", `Duplicate tag "${tag}" used by ${list.length} objects.`, {
        objectTag: tag,
        objects: list,
        fixHint: renames.size
          ? `Tags should be unique within a module. The fix renames ${[...renames.values()].join(", ")}.`
          : "Tags should be unique within a module. These objects take their tag from their blueprint: change it there.",
        fix: renames.size
          ? {
            kind: "rename-tags",
            label: renames.size > 1 ? `Rename ${renames.size}` : "Rename",
            renames: new Map([...renames].map(([entry, newTag]) => [entry.object, newTag])),
          }
          : undefined,
      }));
    }

    if (!area.layout) {
      issues.push(issue("warning", "lyt", "Area has no LYT layout loaded.", {
        fixHint: "The game places rooms from the LYT. The fix builds one (and a VIS) from the area's rooms.",
        fix: { kind: "create-layout", label: "Create LYT" },
      }));
    } else if (!area.layout.rooms?.length) {
      issues.push(issue("warning", "lyt", "LYT layout contains no rooms."));
    }

    if (!area.visObject) {
      issues.push(issue("info", "vis", "Area has no VIS visibility graph loaded.", {
        fixHint: "The fix builds a VIS from the area's rooms, each seeing every other.",
        fix: { kind: "create-layout", label: "Create VIS" },
      }));
    }
  }

  /**
   * Rooms: one used twice (it is the same files both times), one with no
   * walkmesh (nothing walks in it), and doorways that meet no room and are
   * walled off.
   */
  private validateRooms(area: ForgeArea, issues: ValidationIssue[]): void {
    const rooms = area.rooms ?? [];
    const byName = new Map<string, typeof rooms>();
    for (const room of rooms) {
      const name = String(room.roomName || "").toLowerCase();
      if (!name) continue;
      const list = byName.get(name) ?? [];
      list.push(room);
      byName.set(name, list);
    }
    for (const [name, list] of byName) {
      if (list.length < 2) continue;
      issues.push(issue("error", "lyt", `Room ${name} is in the area ${list.length} times.`, {
        resource: `${name}.mdl`,
        objects: list.slice(1),
        fixHint: "A room's model and walkmesh are files named after it, so a second copy is the same room. The fix removes the copies.",
        fix: { kind: "delete-objects", label: "Remove Copies" },
      }));
    }
    const repairs = area.roomListRepairs;
    if (repairs?.added.length) {
      issues.push(issue("warning", "lyt", `The area's room list (ARE) left out ${repairs.added.length === 1 ? "a room" : `${repairs.added.length} rooms`} the layout has: ${repairs.added.join(", ")}.`, {
        resource: `${area.getLayoutResRef()}.are`,
        fixHint: "They're kept, with no reverb and full ambient sound; set those in the Rooms section. Saving adds them to the ARE.",
      }));
    }
    if (repairs?.dropped.length) {
      issues.push(issue("warning", "lyt", `The area's room list (ARE) has ${repairs.dropped.length === 1 ? "a room" : `${repairs.dropped.length} rooms`} the layout doesn't: ${repairs.dropped.join(", ")}.`, {
        resource: `${area.getLayoutResRef()}.are`,
        fixHint: "With no place in the layout they can't be shown. Saving takes them out of the ARE; add the room again to keep it.",
      }));
    }
    const walkless = rooms.filter((room) => room.walkmesh && !room.walkmesh.faces?.length);
    // With no walkmesh loaded anywhere (no game data), there's nothing to say.
    const missing = rooms.some((room) => room.walkmesh) ? rooms.filter((room) => !room.walkmesh) : [];
    for (const room of missing) {
      issues.push(issue("info", "wok", `Room ${room.roomName} has no walkmesh: nothing can walk in it.`, {
        resource: `${String(room.roomName).toLowerCase()}.wok`,
        objects: [room],
        fixHint: "Fine for sky and backdrop rooms.",
      }));
    }
    if (walkless.length) {
      issues.push(issue("info", "wok", `${walkless.length} room${walkless.length === 1 ? " has" : "s have"} an empty walkmesh: ${walkless.map((room) => room.roomName).join(", ")}.`, {
        objects: walkless,
        fixHint: "Fine for sky and backdrop rooms; nothing can walk in them.",
      }));
    }
    const links = linkRooms(rooms.map((room) => ({ walkmesh: room.walkmesh, doorways: room.doorways ?? new Set<string>() })));
    const open = new Map<number, number>();
    for (const doorway of links.doorways) {
      if (doorway.joins < 0) open.set(doorway.room, (open.get(doorway.room) ?? 0) + 1);
    }
    for (const [index, count] of open) {
      const room = rooms[index];
      issues.push(issue("warning", "wok", count === 1
        ? `Room ${room.roomName} has a doorway edge that meets no room and is walled off.`
        : `Room ${room.roomName} has ${count} doorway edges that meet no room and are walled off.`, {
        resource: `${String(room.roomName).toLowerCase()}.wok`,
        objects: [room],
        fixHint: "Drag a room up to it (it snaps doorway to doorway), or leave it if that way is meant to be closed. Doorways are drawn red with the walkmesh layer on.",
      }));
    }
  }

  private collectObjects(area: ForgeArea): ForgeGameObject[] {
    const buckets = [
      area.creatures,
      area.doors,
      area.placeables,
      area.triggers,
      area.encounters,
      area.waypoints,
      area.sounds,
      area.stores,
      area.items,
    ];
    const out: ForgeGameObject[] = [];
    for (const bucket of buckets) {
      if (Array.isArray(bucket)) {
        out.push(...bucket);
      }
    }
    return out;
  }

  private requiresTemplate(object: ForgeGameObject): boolean {
    const name = object.constructor?.name || "";
    return /Creature|Door|Placeable|Trigger|Encounter|Waypoint|Sound|Store|Item/i.test(name);
  }

  /**
   * Every script the module, its area and its objects name must be in the
   * project or the game; the game skips a script it can't find, silently.
   */
  private async validateScriptSlots(module: ForgeModule, issues: ValidationIssue[]): Promise<void> {
    const area = module.area;
    if (!area) return;
    type Use = { where: string; objects: ForgeGameObject[] };
    const uses = new Map<string, Use[]>();
    const note = (resref: unknown, where: string, object?: ForgeGameObject) => {
      const lower = String(resref || "").trim().toLowerCase();
      if (!lower) return;
      const list = uses.get(lower) ?? [];
      const same = list.find((u) => u.where === where);
      if (same) { if (object) same.objects.push(object); }
      else list.push({ where, objects: object ? [object] : [] });
      uses.set(lower, list);
    };
    for (const [key, resref] of module.scriptResRefs ?? []) {
      note(resref, `Module ${String(key).replace(/^Mod_/, "")}`);
    }
    for (const event of ["onEnter", "onExit", "onHeartbeat", "onUserDefined"] as const) {
      note((area as any)[event], `Area ${event.charAt(0).toUpperCase()}${event.slice(1)}`);
    }
    for (const object of this.collectObjects(area)) {
      for (const slot of scriptSlotsOf(object)) {
        note((object as any)[slot.property], `${objectName(object)}'s ${slot.label}`, object);
      }
    }
    await this.validateConversations(area, issues);
    if (!uses.size) return;
    const project = await indexProjectScripts();
    for (const [resref, list] of uses) {
      if ((await locateScript(resref, project)) !== "missing") continue;
      const objects = list.flatMap((u) => u.objects);
      const where = list.map((u) => u.where);
      issues.push(issue("warning", "script", `${where.slice(0, 3).join(", ")}${where.length > 3 ? ` and ${where.length - 3} more` : ""} run${where.length === 1 ? "s" : ""} ${resref}, which isn't in the project or the game.`, {
        resource: `${resref}.ncs`,
        objects: objects.length ? objects : undefined,
        objectTag: objects.length === 1 ? String((objects[0] as any).tag || "") || undefined : undefined,
        fixHint: "Use New beside the script slot to write it, or pick an existing script.",
      }));
    }
  }

  /**
   * Each placed object's blueprint must ship with the module: be in the
   * project, or in the game's own data. One read from a module archive
   * while editing is left out of the exported module, and one that isn't
   * found at all means the object can't be made in game.
   */
  private async validateBlueprints(area: ForgeArea, issues: ValidationIssue[]): Promise<void> {
    const uses = new Map<string, { resref: string; ext: BlueprintExt; objects: ForgeGameObject[] }>();
    for (const object of this.collectObjects(area)) {
      const resref = String(object.templateResRef || "").trim().toLowerCase();
      const ext = String(KotOR.ResourceTypes.getKeyByValue?.(object.templateResType) || "").toLowerCase();
      if (!resref || !isBlueprintExt(ext)) continue;
      const key = `${resref}.${ext}`;
      const use = uses.get(key) ?? { resref, ext, objects: [] };
      use.objects.push(object);
      uses.set(key, use);
    }
    if (!uses.size) return;
    const project = await projectFileIndex();
    const items = new Map<string, { holders: string[]; objects: ForgeGameObject[] }>();
    for (const [key, { resref, ext, objects }] of uses) {
      const { location, buffer } = await locateBlueprint(resref, ext, project);
      // What the game's own blueprints hold is the game's to have.
      if (location === "project" && buffer && ["utc", "utp", "utm"].includes(ext)) {
        for (const item of inventoryItems(buffer)) {
          const use = items.get(item) ?? { holders: [], objects: [] };
          use.holders.push(key);
          use.objects.push(...objects);
          items.set(item, use);
        }
      }
      if (location === "project" || location === "game") continue;
      const names = objects.map(objectName);
      const who = `${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""}`;
      const options = {
        resource: key,
        objects,
        objectTag: objects.length === 1 ? String((objects[0] as any).tag || "") || undefined : undefined,
        field: "TemplateResRef",
      };
      if (location === "module") {
        issues.push(issue("warning", "template", `${who} ${names.length === 1 ? "uses" : "use"} ${key}, which comes from a module archive and won't ship with this module.`, {
          ...options,
          fixHint: "Copy it into the project (same name), or clone it to change it.",
          fix: { kind: "copy-blueprint", label: "Copy into Project", resref, ext },
        }));
      } else {
        issues.push(issue("error", "template", `${who} ${names.length === 1 ? "uses" : "use"} ${key}, which isn't in the project or the game.`, {
          ...options,
          fixHint: "Pick another blueprint in the inspector, or delete the objects.",
          fix: { kind: "delete-objects", label: "Delete" },
        }));
      }
    }
    await this.validateInventories(items, project, issues);
  }

  /** Items the project's creatures, placeables and stores hold: one that isn't found is left out in game. */
  private async validateInventories(
    items: Map<string, { holders: string[]; objects: ForgeGameObject[] }>,
    project: Map<string, string>,
    issues: ValidationIssue[],
  ): Promise<void> {
    for (const [item, { holders, objects }] of items) {
      const { location } = await locateBlueprint(item, "uti", project);
      if (location === "project" || location === "game") continue;
      const who = `${listed(holders)} ${holders.length === 1 ? "has" : "have"} item ${item}`;
      const options = { resource: `${item}.uti`, objects, field: "InventoryRes" };
      if (location === "module") {
        issues.push(issue("warning", "template", `${who}, which comes from a module archive and won't ship with this module.`, {
          ...options,
          fixHint: "Copy it into the project (same name).",
          fix: { kind: "copy-blueprint", label: "Copy into Project", resref: item, ext: "uti" },
        }));
      } else {
        issues.push(issue("warning", "template", `${who}, which isn't in the project or the game.`, {
          ...options,
          fixHint: "Open the blueprint and take the item out or pick another.",
        }));
      }
    }
  }

  /** Scripts the project's conversations run or ask: the game skips one it can't find, silently. */
  private async validateDialogScripts(issues: ValidationIssue[]): Promise<void> {
    const uses = new Map<string, string[]>();
    for (const [resref, path] of await indexProjectFiles("dlg")) {
      for (const script of (await this.dialogs.get(path))?.keys() ?? []) {
        uses.set(script, [...(uses.get(script) ?? []), `${resref}.dlg`]);
      }
    }
    if (!uses.size) return;
    const project = await indexProjectScripts();
    for (const [script, dialogs] of uses) {
      if ((await locateScript(script, project)) !== "missing") continue;
      issues.push(issue("warning", "script", `${listed(dialogs)} ${dialogs.length === 1 ? "names" : "name"} script ${script}, which isn't in the project or the game.`, {
        resource: dialogs[0],
        fixHint: `Search the conversation for ${script}, then write that script or pick another.`,
      }));
    }
  }

  /** A conversation an object names must be in the project or the game, or talking to it does nothing. */
  private async validateConversations(area: ForgeArea, issues: ValidationIssue[]): Promise<void> {
    const byConversation = new Map<string, ForgeGameObject[]>();
    for (const object of this.collectObjects(area)) {
      const resref = String((object as any).conversation || "").trim().toLowerCase();
      if (!resref) continue;
      byConversation.set(resref, [...(byConversation.get(resref) ?? []), object]);
    }
    if (!byConversation.size) return;
    const project = await indexProjectFiles("dlg");
    for (const [resref, objects] of byConversation) {
      if ((await locateConversation(resref, project)) !== "missing") continue;
      const names = objects.map(objectName);
      issues.push(issue("warning", "dlg", `${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""} talk${names.length === 1 ? "s" : ""} with ${resref}, which isn't in the project or the game.`, {
        resource: `${resref}.dlg`,
        objects,
        objectTag: objects.length === 1 ? String((objects[0] as any).tag || "") || undefined : undefined,
        fixHint: "Add the conversation to the project, or change it on the blueprint.",
      }));
    }
  }

  /**
   * Doors and triggers that send the party elsewhere must name a module the
   * game has and a door or waypoint in it, or the transition does nothing.
   */
  private async validateTransitions(module: ForgeModule, issues: ValidationIssue[]): Promise<void> {
    const area = module.area;
    if (!area) return;
    const own = modulePackFilename(module.tag).replace(/\.mod$/, "").toLowerCase();
    const live: TransitionTarget[] = [
      ...area.doors.filter((d) => d.tag).map((d) => ({ tag: d.tag, kind: "door" as const })),
      ...area.waypoints.filter((w) => w.tag).map((w) => ({ tag: w.tag, kind: "waypoint" as const })),
    ];
    const objects = [...(area.doors || []), ...(area.triggers || [])];
    for (const object of objects) {
      const flags = Number(object.linkedToFlags) || 0;
      const target = String(object.linkedTo || "").trim();
      const moduleName = String(object.linkedToModule || "").trim().toLowerCase();
      const name = object.getEditorName() || object.tag || object.constructor.name.replace("Forge", "");
      if (flags === TRANSITION_NONE) {
        if (moduleName || target) {
          issues.push(issue("info", "transition", `${name} names a destination but Leads To is Nowhere, so it isn't a transition.`, {
            objects: [object], objectTag: object.tag,
            fixHint: "Set Leads To in its Transition section to a door or waypoint, or clear the module and tag.",
          }));
        }
        continue;
      }
      const kind = flags === TRANSITION_TO_DOOR ? "door" : "waypoint";
      if (!target) {
        issues.push(issue("warning", "transition", `${name} leads to a ${kind} but names none.`, {
          objects: [object], objectTag: object.tag,
          fixHint: `Pick the ${kind} to arrive at in its Transition section.`,
        }));
        continue;
      }
      const same = !moduleName || moduleName === own;
      if (!same && !gameHasModule(moduleName)) {
        issues.push(issue("warning", "transition", `${name} leads to module ${moduleName}, which isn't in the game's Modules folder.`, {
          objects: [object], objectTag: object.tag,
          fixHint: "Check the module name; it is the module's file name without .rim or .mod (danm14ab, say).",
        }));
        continue;
      }
      const targets = same ? live : await readGameModuleTargets(moduleName);
      if (!targets) continue;
      const found = targets.find((t) => t.tag.toLowerCase() === target.toLowerCase());
      if (!found) {
        issues.push(issue("warning", "transition", `${name} leads to ${kind} ${target}, which ${same ? "this module" : moduleName} doesn't have.`, {
          objects: [object], objectTag: object.tag,
          fixHint: same
            ? "Pick a door or waypoint of this module, or place one with that tag (Add Arrival Waypoint on the far side)."
            : `Pick one of ${moduleName}'s doors or waypoints in the Transition section.`,
        }));
      } else if (found.kind !== kind) {
        issues.push(issue("warning", "transition", `${name} leads to ${target} as a ${kind}, but it is a ${found.kind}.`, {
          objects: [object], objectTag: object.tag,
          fixHint: `Set Leads To to "A ${found.kind}".`,
        }));
      }
    }
  }

  /** Checks against the project's files: the area's path file and compiled scripts. */
  private async validateProjectFiles(area: ForgeArea, issues: ValidationIssue[]): Promise<void> {
    if (!ProjectFileSystem.hasRoot()) {
      return;
    }
    let lower: Set<string>;
    let entries: string[];
    try {
      entries = await ProjectFileSystem.readdir("", { recursive: true });
      lower = new Set(entries.map((e) => e.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase()));
    } catch (error) {
      issues.push(issue("info", "script", "Could not scan project scripts for missing NCS files."));
      return;
    }
    this.validatePath(area, lower, issues);
    this.validateMap(area, lower, issues);
    await this.validateScripts(entries, lower, issues);
  }

  /**
   * An area the project holds (its ARE or GIT) needs a path: without one,
   * creatures in it can't find their way around obstacles, in preview or in
   * the game. Checked on the editor's path, so edits count before a save.
   */
  private validateMap(area: ForgeArea, files: Set<string>, issues: ValidationIssue[]): void {
    const resref = String(area.getLayoutResRef?.() || "").trim().toLowerCase();
    if (!resref) return;
    const names = new Set([...files].map((file) => file.slice(file.lastIndexOf("/") + 1)));
    if (!names.has(`${resref}.are`) && !names.has(`${resref}.git`)) return;
    const map = area.areaMap;
    // The game divides by the gaps between the calibration points; with none it can't place anything.
    const placed = !!map && map.mapPt1X !== map.mapPt2X && map.mapPt1Y !== map.mapPt2Y
      && map.worldPt1X !== map.worldPt2X && map.worldPt1Y !== map.worldPt2Y;
    const image = !!area.mapImage || names.has(`lbl_map${resref}.tga`) || names.has(`lbl_map${resref}.tpc`);
    if (!image && !placed) {
      issues.push(issue("warning", "map", `Area has no map (lbl_map${resref}).`, {
        resource: `lbl_map${resref}.tga`,
        fixHint: "The in-game map and minimap stay blank. The fix draws one from the room walkmeshes and sets the ARE map fields to match.",
        fix: { kind: "generate-map", label: "Generate Map" },
      }));
      return;
    }
    if (!placed) {
      issues.push(issue("warning", "map", "The area's map fields don't place anything on the map.", {
        resource: `${resref}.are`,
        fixHint: "Map Pt 1 and 2 and World Pt 1 and 2 must differ in X and in Y for the player and map notes to show. The fix redraws the map and sets them.",
        fix: { kind: "generate-map", label: "Generate Map" },
      }));
    }
  }

  private validatePath(area: ForgeArea, files: Set<string>, issues: ValidationIssue[]): void {
    const resref = String(area.getLayoutResRef?.() || "").trim().toLowerCase();
    if (!resref) return;
    const names = new Set([...files].map((file) => file.slice(file.lastIndexOf("/") + 1)));
    const inProject = names.has(`${resref}.are`) || names.has(`${resref}.git`);
    if (!inProject) return;
    const path = area.path;
    if (!path) {
      issues.push(issue("warning", "pth", `Area has no path (${resref}.pth).`, {
        resource: `${resref}.pth`,
        fixHint: "Creatures walk between path points to get around obstacles. The fix builds one from the room walkmeshes; the Path tool (R) adds points by hand.",
        fix: { kind: "generate-path", label: "Generate Path" },
      }));
      return;
    }
    if (!path.points.length) {
      issues.push(issue("warning", "pth", "Area path has no points.", {
        resource: `${resref}.pth`,
        fixHint: "The fix builds a path from the room walkmeshes. Points can also be added on the floor with the Path tool (R).",
        fix: { kind: "generate-path", label: "Generate Path" },
      }));
      return;
    }
    const alone = path.points.map((_, index) => index).filter((index) => !path.neighbours(index).length);
    if (alone.length && path.points.length > 1) {
      issues.push(issue("info", "pth", `${alone.length} path point${alone.length > 1 ? "s have" : " has"} no links (${alone.slice(0, 6).join(", ")}${alone.length > 6 ? ", ..." : ""}).`, {
        resource: `${resref}.pth`,
        fixHint: "A creature can only walk from a point along its links. In the Path tool, select a point and Shift+click another to link them.",
        fix: { kind: "edit-path", label: "Edit Path" },
      }));
    }
  }

  private async validateScripts(entries: string[], lower: Set<string>, issues: ValidationIssue[]): Promise<void> {
    const missing: string[] = [];
    const stale: { script: string; changed: string }[] = [];
    const paths = new Map<string, string>();
    const sources = new Map<string, string>();
    for (const entry of entries) {
      const path = entry.replace(/\\/g, "/").replace(/^\/+/, "");
      const name = /([^/]+)\.nss$/.exec(path.toLowerCase())?.[1];
      paths.set(path.toLowerCase(), path);
      if (name && !sources.has(name)) sources.set(name, path);
    }
    for (const entry of entries) {
      const script = entry.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
      if (!script.endsWith(".nss") || script.endsWith("nwscript.nss") || script.startsWith("ncs/")) continue;
      // Compiled next to the script, or into the project's ncs folder.
      const sibling = script.replace(/\.nss$/, ".ncs");
      const compiled = [sibling, compiledNcsPathForProjectNss(script).toLowerCase()].filter((path) => lower.has(path));
      if (compiled.length) {
        const changed = await changedSinceCompiled(
          paths.get(script) ?? script,
          compiled.map((path) => paths.get(path) ?? path),
          sources,
        );
        if (changed) stale.push({ script, changed: changed.toLowerCase() });
      } else {
        // A script that is only there to be included has nothing to compile.
        const source = await ProjectFileSystem.readFile(entry).catch((): undefined => undefined);
        if (source && !hasNssEntryPoint(decodeGameText(source))) continue;
        missing.push(script);
      }
    }
    for (const { script, changed } of stale) {
      issues.push(issue("warning", "script", changed === script
        ? `Script "${script}" has changed since it was compiled.`
        : `Script "${script}" includes ${changed}, which has changed since it was compiled.`, {
        resource: script,
        fixHint: "The game runs the compiled copy, so it still does what the script did before.",
        fix: { kind: "compile-scripts", label: stale.length + missing.length > 1 ? "Compile All" : "Compile" },
      }));
    }
    for (const script of missing) {
      issues.push(issue("warning", "script", `Script "${script}" has no compiled .ncs.`, {
        resource: script,
        fixHint: "Compile scripts before preview/export.",
        fix: { kind: "compile-scripts", label: stale.length + missing.length > 1 ? "Compile All" : "Compile" },
      }));
    }
  }
}
