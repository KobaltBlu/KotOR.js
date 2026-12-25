/**
 * Forge host implementation for NSS language providers.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file nssForgeHost.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { FileTypeManager } from "@apps/forge/FileTypeManager";
import { loadNssSourceBuffer, resolveIncludesForNss } from "@apps/forge/helpers/ForgeNWScriptCompile";
import { normalizeNssIncludeResref } from "@apps/forge/helpers/nssIncludeResref";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { decodeGameText, encodeGameText } from "@apps/forge/helpers/gameText";
import type * as monacoEditor from "monaco-editor/esm/vs/editor/editor.api";
import type { NSSEditorTabLike, NSSLanguageHost, ProjectNSSFile } from "./nssLanguageHost";

function isNssTab(tab: unknown): tab is NSSEditorTabLike {
  const candidate = tab as Partial<NSSEditorTabLike> | null | undefined;
  return !!candidate && typeof candidate.show === "function" && candidate.resolvedIncludes instanceof Map;
}

export function createForgeNssLanguageHost(): NSSLanguageHost {
  return {
    getEngineTypes: () => ForgeState.nwScriptParser?.engine_types ?? [],

    findTabForModel: (model: monacoEditor.editor.ITextModel) => {
      const tabs: unknown[] = ForgeState.tabManager?.tabs || [];
      return tabs.find((tab): tab is NSSEditorTabLike => isNssTab(tab) && tab.editor?.getModel() === model);
    },

    listNssTabs: () => {
      const tabs: unknown[] = ForgeState.tabManager?.tabs || [];
      return tabs.filter(isNssTab);
    },

    listProjectNss: async () => {
      const files: ProjectNSSFile[] = [];
      if (!ProjectFileSystem.hasRoot()) {
        return files;
      }
      let entries: string[] = [];
      try {
        entries = await ProjectFileSystem.readdir("", { recursive: true });
      } catch {
        return files;
      }
      for (const entry of entries) {
        if (!entry.toLowerCase().endsWith(".nss")) continue;
        try {
          const buffer = await ProjectFileSystem.readFile(entry);
          const posix = entry.replace(/\\/g, "/");
          const base = posix.split("/").pop() || entry;
          files.push({
            path: entry,
            resref: base.replace(/\.nss$/i, ""),
            text: decodeGameText(buffer),
          });
        } catch {
          // skip unreadable project files
        }
      }
      return files;
    },

    openNss: (resref: string, buffer?: Uint8Array) => {
      FileTypeManager.onOpenFile({
        resref: normalizeNssIncludeResref(resref) || resref,
        reskey: ResourceTypes.nss,
        buffer,
      });
    },

    getNwscriptBuffer: () => ForgeState.nwscript_nss,

    loadNssBuffer: async (resref: string) => {
      try {
        return await loadNssSourceBuffer(resref);
      } catch {
        return undefined;
      }
    },

    writeProjectFile: async (path: string, text: string) => {
      try {
        return await ProjectFileSystem.writeFile(path, encodeGameText(text));
      } catch {
        return false;
      }
    },

    resolveIncludes: async (text: string) => {
      try {
        return await resolveIncludesForNss(text);
      } catch {
        return new Map<string, string>();
      }
    },
  };
}
