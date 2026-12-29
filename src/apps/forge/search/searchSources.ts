/**
 * The files Forge can search: the open project, Override and the game's
 * archives, and opening one of them.
 *
 * @file searchSources.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import * as KotOR from "@apps/forge/KotOR";
import { EditorFile } from "@apps/forge/EditorFile";
import { FileBrowserNode } from "@apps/forge/FileBrowserNode";
import { FileTypeManager } from "@apps/forge/FileTypeManager";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { nodeSource } from "@apps/forge/components/tree-view/ResourceListNode";
import { ArchiveReadCache } from "@apps/forge/helpers/AssetExtraction";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { TabResourceExplorerState } from "@apps/forge/states/tabs/TabResourceExplorerState";
import { TabTextEditorState } from "@apps/forge/states/tabs/TabTextEditorState";
import { ContentHit, ContentQuery, isSearchable, searchContent } from "@apps/forge/search/contentSearch";

export type SearchScope = "project" | "override" | "game";

export interface SearchFile {
  name: string;
  /** Folder or archive it is in, as shown to the user. */
  source: string;
  scope: SearchScope;
  /** Reference the file is opened by. */
  path: string;
}

export interface FileHits {
  file: SearchFile;
  hits: ContentHit[];
}

const slashes = (path: string) => String(path || "").replace(/\\/g, "/");

export async function projectFiles(): Promise<SearchFile[]> {
  if (!ProjectFileSystem.hasRoot()) return [];
  const paths = await ProjectFileSystem.readdir("", { recursive: true }).catch((): string[] => []);
  return paths.map(slashes).filter((rel) => rel && !rel.startsWith(".forge/")).map((rel) => {
    const cut = rel.lastIndexOf("/");
    return {
      name: rel.slice(cut + 1),
      source: cut < 0 ? "Project" : `Project / ${rel.slice(0, cut)}`,
      scope: "project" as const,
      path: EditorFile.referenceURIForProjectRelative(rel),
    };
  });
}

async function overrideFiles(): Promise<SearchFile[]> {
  if (!ForgeState.hasGameData) return [];
  const paths = await KotOR.GameFileSystem.readdir("Override", { recursive: true }).catch((): string[] => []);
  return paths.map(slashes).map((rel) => ({
    name: rel.split("/").pop() as string,
    source: "Override",
    scope: "override" as const,
    path: EditorFile.referenceURIForGameRelative(rel),
  }));
}

/** Groups whose files hold no text to find, or are covered elsewhere. */
const SKIPPED_GROUPS = new Set(["Override", "Saves", "Texture Packs", "StreamWaves", "StreamSounds", "StreamMusic", "StreamVoice"]);

async function gameFiles(): Promise<SearchFile[]> {
  const out: SearchFile[] = [];
  const walk = async (node: FileBrowserNode): Promise<void> => {
    if (node.type === "resource") {
      if (node.data?.path) out.push({ name: node.name, source: nodeSource(node), scope: "game", path: node.data.path });
      return;
    }
    await node.ensureChildren();
    for (const child of node.nodes) await walk(child);
  };
  for (const node of TabResourceExplorerState.Resources) {
    if (!SKIPPED_GROUPS.has(node.name)) await walk(node);
  }
  return out;
}

export async function filesIn(scopes: SearchScope[]): Promise<SearchFile[]> {
  const lists = await Promise.all(scopes.map((scope) => ({ project: projectFiles, override: overrideFiles, game: gameFiles })[scope]()));
  return lists.flat();
}

const MAX_FILES_WITH_HITS = 500;

/**
 * Look through every file of the scopes. `onFound` gets each file with hits
 * as it is found. Resolves to how many files were read and whether the search
 * stopped early because it found so many.
 */
export async function searchFiles(options: {
  query: ContentQuery;
  scopes: SearchScope[];
  signal: AbortSignal;
  onFound: (result: FileHits) => void;
  onProgress: (done: number, total: number) => void;
}): Promise<{ searched: number; unreadable: number; truncated: boolean }> {
  const { query, scopes, signal, onFound, onProgress } = options;
  const files = (await filesIn(scopes)).filter((file) => isSearchable(file.name));
  const cache = new ArchiveReadCache();
  let found = 0;
  let searched = 0;
  let unreadable = 0;
  let paused = performance.now();
  try {
    for (const file of files) {
      if (signal.aborted) break;
      try {
        const data = file.scope === "project"
          ? await ProjectFileSystem.readFile(projectRelative(file))
          : await cache.read(file.path);
        const hits = searchContent(file.name, data, query);
        if (hits.length) {
          found++;
          onFound({ file, hits });
        }
      } catch (e) {
        unreadable++;
        console.warn("searchFiles", file.path, e);
      }
      searched++;
      if (found >= MAX_FILES_WITH_HITS) return { searched, unreadable, truncated: true };
      // Leave the window time to draw and to answer Stop.
      if (performance.now() - paused > 30) {
        onProgress(searched, files.length);
        await new Promise((resolve) => setTimeout(resolve, 0));
        paused = performance.now();
      }
    }
  } finally {
    await cache.dispose();
  }
  return { searched, unreadable, truncated: false };
}

const projectRelative = (file: SearchFile): string =>
  (file.source === "Project" ? "" : `${file.source.slice("Project / ".length)}/`) + file.name;

/** Open a found file, at a line when it opens as text. */
export async function openSearchFile(file: SearchFile, line?: number): Promise<void> {
  FileTypeManager.onOpenResource(new EditorFile({
    path: file.path,
    useProjectFileSystem: file.scope === "project",
    useGameFileSystem: file.scope !== "project",
  }));
  const tab = ForgeState.tabManager.currentTab;
  if (!line || !(tab instanceof TabTextEditorState)) return;
  // The editor and the file's text arrive a little after the tab does.
  for (let tries = 0; tries < 50; tries++) {
    if ((tab.editor?.getModel()?.getLineCount() ?? 0) >= line) {
      tab.revealNssLine(line);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
