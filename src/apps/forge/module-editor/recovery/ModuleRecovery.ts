/**
 * Autosave / recovery snapshots for the module editor.
 *
 * @file ModuleRecovery.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { ProjectVFS } from "@apps/forge/module-editor/vfs/ProjectVFS";
import type { ProjectVFSWriteRequest } from "@apps/forge/module-editor/vfs/IProjectVFS";
import type { ModuleEditorSnapshot } from "@apps/forge/states/tabs/TabModuleEditorState";

export type ModuleRecoveryReason = "autosave" | "crash" | "manual";

export interface ModuleRecoveryManifest {
  version: 2;
  savedAt: number;
  reason: ModuleRecoveryReason;
  /** The area the copy is of, so it is never offered for another module. */
  area: string;
  /** Snapshot part to file name: "ifo", "wok:<room>", "mdl:<room>" and so on. */
  parts: Record<string, string>;
  /** Copied rooms and the game rooms they came from. */
  roomCopies?: [string, string][];
}

export interface ModuleRecoveryCopy {
  manifest: ModuleRecoveryManifest;
  snapshot: ModuleEditorSnapshot;
}

const RECOVERY_DIR = ".forge/recovery";
const MANIFEST = `${RECOVERY_DIR}/manifest.json`;
/** Copies alternate between these, so the last good one stays whole until the next is written. */
const SLOTS = ["a", "b"];
const SINGLE_PARTS = ["ifo", "are", "git", "lyt", "vis", "pth", "map"] as const;

export class ModuleRecovery {
  /** One operation at a time: a save still running must not land after a clear. */
  private static last: Promise<unknown> = Promise.resolve();

  private static queue<T>(run: () => Promise<T>): Promise<T> {
    const next = ModuleRecovery.last.then(run, run);
    ModuleRecovery.last = next.catch((): undefined => undefined);
    return next;
  }

  /** Resolves once everything asked for so far is done. */
  static async idle(): Promise<void> {
    await ModuleRecovery.last;
  }

  static saveSnapshot(
    snapshot: ModuleEditorSnapshot,
    options: { area: string; reason?: ModuleRecoveryReason; roomCopies?: [string, string][] },
  ): Promise<boolean> {
    return ModuleRecovery.queue(async () => {
      const vfs = ProjectVFS.shared;
      if (!vfs.hasRoot()) {
        return false;
      }
      const previous = await ModuleRecovery.readManifest();
      const usedSlot = Object.values(previous?.parts ?? {})[0]?.split("/")[0];
      const slot = usedSlot === SLOTS[0] ? SLOTS[1] : SLOTS[0];

      const parts: Record<string, string> = {};
      const files: ProjectVFSWriteRequest[] = [];
      const add = (part: string, name: string, data?: Uint8Array) => {
        if (!data) return;
        parts[part] = `${slot}/${name}`;
        files.push({ path: `${RECOVERY_DIR}/${slot}/${name}`, data });
      };
      for (const key of SINGLE_PARTS) {
        add(key, key === "ifo" ? "module.ifo" : key === "map" ? "map.tga" : `area.${key}`, snapshot[key]);
      }
      for (const [room, wok] of Object.entries(snapshot.woks ?? {})) add(`wok:${room}`, `${room}.wok`, wok);
      for (const [room, model] of Object.entries(snapshot.models ?? {})) {
        add(`mdl:${room}`, `${room}.mdl`, model.mdl);
        add(`mdx:${room}`, `${room}.mdx`, model.mdx);
      }

      for (const dir of [".forge", RECOVERY_DIR, `${RECOVERY_DIR}/${slot}`]) {
        if (!(await vfs.exists(dir))) await vfs.mkdir(dir);
      }
      if (!(await vfs.writeFilesAtomic(files))) {
        return false;
      }
      const manifest: ModuleRecoveryManifest = {
        version: 2,
        savedAt: Date.now(),
        reason: options.reason ?? "autosave",
        area: options.area,
        parts,
        ...(options.roomCopies?.length ? { roomCopies: options.roomCopies } : {}),
      };
      // Written last: until it is, the previous copy is the one that counts.
      return vfs.writeFilesAtomic([{
        path: MANIFEST,
        data: new TextEncoder().encode(JSON.stringify(manifest, null, 2)),
      }]);
    });
  }

  static async hasRecovery(): Promise<boolean> {
    return !!(await ModuleRecovery.readManifest());
  }

  /** The current copy's manifest. Copies from earlier versions were partial and never cleared, so they don't count. */
  static async readManifest(): Promise<ModuleRecoveryManifest | undefined> {
    const vfs = ProjectVFS.shared;
    if (!vfs.hasRoot() || !(await vfs.exists(MANIFEST))) {
      return undefined;
    }
    try {
      const manifest = JSON.parse(new TextDecoder().decode(await vfs.readFile(MANIFEST)));
      return manifest?.version === 2 && manifest.parts ? manifest : undefined;
    } catch {
      return undefined;
    }
  }

  /** Read the copy kept for an area. Undefined when there is none or part of it is missing. */
  static load(area: string): Promise<ModuleRecoveryCopy | undefined> {
    return ModuleRecovery.queue(async () => {
      const manifest = await ModuleRecovery.readManifest();
      if (!manifest || manifest.area.toLowerCase() !== area.toLowerCase()) {
        return undefined;
      }
      const snapshot: Partial<ModuleEditorSnapshot> = {};
      try {
        for (const [part, file] of Object.entries(manifest.parts)) {
          const data = await ProjectVFS.shared.readFile(`${RECOVERY_DIR}/${file}`);
          const split = part.indexOf(":");
          if (split < 0) {
            snapshot[part as typeof SINGLE_PARTS[number]] = data;
            continue;
          }
          const room = part.slice(split + 1);
          if (part.startsWith("wok:")) {
            (snapshot.woks ??= {})[room] = data;
          } else {
            const model = ((snapshot.models ??= {})[room] ??= { mdl: new Uint8Array(0), mdx: new Uint8Array(0) });
            model[part.slice(0, split) as "mdl" | "mdx"] = data;
          }
        }
      } catch (e) {
        console.error("ModuleRecovery.load", e);
        return undefined;
      }
      if (!snapshot.ifo || !snapshot.are || !snapshot.git) {
        return undefined;
      }
      return { manifest, snapshot: snapshot as ModuleEditorSnapshot };
    });
  }

  static clear(): Promise<void> {
    return ModuleRecovery.queue(async () => {
      const vfs = ProjectVFS.shared;
      if (!vfs.hasRoot() || !(await vfs.exists(RECOVERY_DIR))) return;
      // The manifest first: without it, whatever is left is not a copy.
      if (await vfs.exists(MANIFEST)) await vfs.unlink(MANIFEST);
      for (const dir of [RECOVERY_DIR, ...SLOTS.map((slot) => `${RECOVERY_DIR}/${slot}`)]) {
        if (!(await vfs.exists(dir))) continue;
        for (const entry of await vfs.readdir(dir)) {
          const name = entry.replace(/\\/g, "/").split("/").pop() || "";
          if (name.includes(".")) await vfs.unlink(`${dir}/${name}`);
        }
      }
    });
  }
}
