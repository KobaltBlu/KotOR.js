/**
 * A read-only directory over a path on disk, for the desktop apps. It has the
 * shape checkGameFolder needs, so a folder from the system dialog is searched
 * for the install exactly as a browser pick is.
 *
 * @file PathDirectory.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import * as fs from "fs";
import type { CheckableDirectory } from "@core/filesystem/gameFolderCheck";

export class PathDirectory implements CheckableDirectory {
  readonly name: string;

  constructor(readonly path: string){
    this.name = path.split(/[\\/]/).filter(Boolean).pop() || '';
  }

  /** Keeps the path's own separator: the browser build's `path` only knows '/'. */
  private childPath(name: string): string {
    const separator = this.path.includes('\\') ? '\\' : '/';
    return /[\\/]$/.test(this.path) ? this.path + name : this.path + separator + name;
  }

  async *values(): AsyncIterableIterator<{ kind: 'file' | 'directory'; name: string }> {
    const entries = await new Promise<fs.Dirent[]>((resolve, reject) => {
      fs.readdir(this.path, { withFileTypes: true }, (err, list) => err ? reject(err) : resolve(list));
    });
    for(const entry of entries){
      yield { kind: entry.isDirectory() ? 'directory' : 'file', name: entry.name };
    }
  }

  async getDirectoryHandle(name: string): Promise<PathDirectory> {
    return new PathDirectory(this.childPath(name));
  }

  async getFileHandle(name: string): Promise<{ getFile(): Promise<Blob> }> {
    const path = this.childPath(name);
    return {
      getFile: () => new Promise<Blob>((resolve, reject) => {
        fs.readFile(path, (err, bytes) => err ? reject(err) : resolve(new Blob([new Uint8Array(bytes)])));
      }),
    };
  }
}
