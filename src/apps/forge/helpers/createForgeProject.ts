/**
 * Create a Forge project folder and settings without module files.
 *
 * @file createForgeProject.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { isMissingPathError } from "@core/filesystem/GameFileSystem";
import * as fs from "fs";
import * as path from "path";
import { Project } from "@apps/forge/Project";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import {
  canCreateForgeProject,
  newProjectSettings,
  resolveProjectGame,
  type CreateForgeProjectOptions,
} from "@apps/forge/helpers/projectCreateOptions";
import {
  createOrOpenVirtualProjectFolder,
  listStoredVirtualProjectFolders,
  sanitizeVirtualProjectName,
} from "@apps/forge/virtual/VirtualProjectFolder";

export {
  canCreateForgeProject,
  newProjectSettings,
  resolveProjectGame,
} from "@apps/forge/helpers/projectCreateOptions";
export type {
  CreateForgeProjectDirectory,
  CreateForgeProjectOptions,
  ProjectStorageMode,
} from "@apps/forge/helpers/projectCreateOptions";

const SETTINGS_FILE = ".forge/settings.json";

async function handleHoldsProject(handle: FileSystemDirectoryHandle): Promise<boolean> {
  try {
    const forge = await handle.getDirectoryHandle(".forge");
    await forge.getFileHandle("settings.json");
    return true;
  } catch (e) {
    if ((e as { name?: string })?.name === "NotFoundError") return false;
    // Can't tell, so don't risk writing over one.
    throw e;
  }
}

/** True when the place chosen for a new project already holds one. Changes nothing. */
async function holdsProject(options: CreateForgeProjectOptions): Promise<boolean> {
  if (options.storage === "virtual") {
    const name = sanitizeVirtualProjectName(options.name).toLowerCase();
    const folder = (await listStoredVirtualProjectFolders()).find((stored) => stored.name.toLowerCase() === name);
    return !!folder?.handle && handleHoldsProject(folder.handle);
  }
  if (options.directory?.handle) {
    return handleHoldsProject(options.directory.handle);
  }
  const root = options.directory?.path;
  if (!root) return false;
  return new Promise<boolean>((resolve, reject) => {
    fs.stat(path.join(root, SETTINGS_FILE), (err) => {
      if (!err) resolve(true);
      else if (isMissingPathError(err)) resolve(false);
      else reject(err);
    });
  });
}

/** After a failed import: remove the new project's settings, so trying again isn't refused. */
export async function discardNewProject(): Promise<void> {
  await ProjectFileSystem.unlink(SETTINGS_FILE);
}

/**
 * Attach the project filesystem and write `.forge/settings.json`.
 * Does not open the project (no game Init / explorer). Throws, with everything
 * as it was, when the folder already holds a project.
 */
export async function createForgeProject(options: CreateForgeProjectOptions): Promise<Project> {
  const name = String(options.name || "").trim();
  if (!canCreateForgeProject({ ...options, name })) {
    throw new Error("Project name and storage location are required");
  }

  if (await holdsProject({ ...options, name })) {
    throw new Error(options.storage === "virtual"
      ? `There is already a virtual project named "${sanitizeVirtualProjectName(name)}". Open it instead, or choose another name.`
      : "This folder already holds a Forge project. Open it instead, or choose another folder.");
  }

  if (!(await Project.closeCurrent())) {
    throw new Error("Close the current project to continue.");
  }

  ProjectFileSystem.clearDirectoryCache();
  if (options.storage === "virtual") {
    const folder = await createOrOpenVirtualProjectFolder(name);
    ProjectFileSystem.rootDirectoryHandle = folder.handle;
    ProjectFileSystem.rootDirectoryPath = undefined as unknown as string;
    ProjectFileSystem.isVirtual = true;
  } else if (options.directory?.handle) {
    ProjectFileSystem.rootDirectoryHandle = options.directory.handle;
    ProjectFileSystem.rootDirectoryPath = undefined as unknown as string;
    ProjectFileSystem.isVirtual = false;
  } else if (options.directory?.path) {
    ProjectFileSystem.rootDirectoryPath = options.directory.path;
    ProjectFileSystem.rootDirectoryHandle = undefined as unknown as FileSystemDirectoryHandle;
    ProjectFileSystem.isVirtual = false;
  } else {
    throw new Error("Project directory path or handle is required");
  }

  const project = new Project();
  project.settings = newProjectSettings(name, resolveProjectGame(options.game));
  await project.saveSettings();
  return project;
}
