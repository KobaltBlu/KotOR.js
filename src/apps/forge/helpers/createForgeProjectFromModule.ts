/**
 * Create a Forge project and unpack a module archive into it.
 *
 * @file createForgeProjectFromModule.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { ProjectType } from "@apps/forge/enum/ProjectType";
import { createForgeProject, discardNewProject } from "@apps/forge/helpers/createForgeProject";
import type { CreateForgeProjectOptions } from "@apps/forge/helpers/projectCreateOptions";
import {
  importModuleArchive,
  type ImportModuleArchiveResult,
} from "@apps/forge/helpers/importModuleArchive";
import { Project } from "@apps/forge/Project";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { copyProjectModuleRooms } from "@apps/forge/module-editor/room/copyModuleRooms";

export interface CreateForgeProjectFromModuleOptions extends CreateForgeProjectOptions {
  buffer: Uint8Array;
  filename: string;
  companions?: Uint8Array[];
  openEditor?: boolean;
  /**
   * Copy the module's rooms under names starting with this (the project's
   * name, say), so they never stand in for the game's rooms of the same
   * name. Unset keeps the rooms as they are.
   */
  copyRoomsAs?: string;
  /** Told what is being done. Steps that can't be counted have no `total`. */
  onProgress?: (progress: { step: string; current?: number; total?: number }) => void;
}

export interface CreateForgeProjectFromModuleResult {
  ok: boolean;
  reason?: string;
  project?: Project;
  import?: ImportModuleArchiveResult;
  /** Layout/VIS warnings from unpack (also on `import.warnings`). */
  warnings?: string[];
  /** Rooms copied under the project's names: source name → copy name. */
  roomCopies?: Map<string, string>;
}

/** Suggest a project name from an archive filename (e.g. m19aa.mod → m19aa). */
export function projectNameFromModuleArchive(filename: string): string {
  const normalized = String(filename || "").replace(/\\/g, "/");
  const base = normalized.slice(normalized.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  const stem = (dot > 0 ? base.slice(0, dot) : base).trim();
  return stem.length ? stem : "Untitled Module";
}

/**
 * Create project settings/folder, unpack the archive, open the project, optionally open the module editor.
 */
export async function createForgeProjectFromModule(
  options: CreateForgeProjectFromModuleOptions,
): Promise<CreateForgeProjectFromModuleResult> {
  let project: Project;
  options.onProgress?.({ step: "Creating the project" });
  try {
    project = await createForgeProject(options);
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
  const imported = await importModuleArchive({
    buffer: options.buffer,
    filename: options.filename,
    companions: options.companions,
    overwriteExisting: true,
    onProgress: (current, total) => options.onProgress?.({ step: "Writing the module's files", current, total }),
  }).catch(async (e) => {
    await discardNewProject();
    throw e;
  });
  if (!imported.ok) {
    await discardNewProject();
    return {
      ok: false,
      reason: imported.reason || "Failed to unpack module archive.",
      project,
      import: imported,
      warnings: imported.warnings || [],
    };
  }

  const warnings = [...(imported.warnings || [])];
  let roomCopies: Map<string, string> | undefined;
  if (options.copyRoomsAs && imported.entryArea) {
    try {
      const copied = await copyProjectModuleRooms(
        imported.entryArea,
        options.copyRoomsAs,
        (current, total, room) => options.onProgress?.({ step: `Copying room ${room}`, current, total }),
      );
      roomCopies = copied.renamed;
      for (const skipped of copied.skipped) warnings.push(`Room not copied: ${skipped}`);
    } catch (e) {
      console.error("createForgeProjectFromModule: failed to copy the rooms", e);
      warnings.push(`The rooms couldn't be copied: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  project.settings.type = ProjectType.MODULE;
  options.onProgress?.({ step: "Opening the project" });
  await project.saveSettings();
  await project.open();
  await ProjectFileSystem.initializeProjectExplorer();

  if (options.openEditor !== false && project.hasModule()) {
    options.onProgress?.({ step: "Opening the module editor" });
    try {
      await project.initEditor();
    } catch (e) {
      console.error("createForgeProjectFromModule: failed to open module editor", e);
    }
  }

  return {
    ok: true,
    project,
    import: imported,
    warnings,
    roomCopies,
  };
}
