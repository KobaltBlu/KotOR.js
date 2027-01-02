import * as fs from "fs";
import * as path from "path";
import { listFiles, readFile, writeFile, type ExportTarget } from "@apps/forge/helpers/AssetExtraction";

/** A folder to export to. */
export interface ExportFolder {
  name: string;
  list(): Promise<string[]>;
  read(name: string): Promise<Uint8Array>;
  write(name: string, bytes: Uint8Array): Promise<void>;
}

export const exportFolder = (target: ExportTarget): ExportFolder => ({
  name: target.type === "electron" ? target.path : target.handle.name,
  list: () => listFiles(target),
  read: (name) => readFile(name, target),
  write: (name, bytes) => writeFile(name, bytes, target),
});

/** A folder right in another one, however its name is spelled there. */
export async function folderIn(target: ExportTarget, name: string): Promise<ExportTarget | undefined> {
  const isIt = (each: string): boolean => each.toLowerCase() === name.toLowerCase();
  if (target.type === "electron") {
    const found = (await fs.promises.readdir(target.path, { withFileTypes: true })).find((entry) => entry.isDirectory() && isIt(entry.name));
    return found && { type: "electron", path: path.join(target.path, found.name) };
  }
  for await (const entry of target.handle.values()) {
    if (entry.kind === "directory" && isIt(entry.name)) return { type: "browser", handle: entry as FileSystemDirectoryHandle };
  }
  return undefined;
}
