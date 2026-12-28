/**
 * Cached translation-unit API model for the Forge NSS editor.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file NSSEditorApi.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import {
  DEFAULT_LANGUAGE_SPEC,
  mergeTranslationUnit,
  parseEngineApi,
  type EngineApiModel,
  type LanguageSpecSource,
} from "./engineApiModel";

const MAX_CACHED = 60;

export class NSSEditorApi {
  private engineSource: LanguageSpecSource = { ...DEFAULT_LANGUAGE_SPEC };
  private engineModel: EngineApiModel | undefined;
  private readonly documentCache = new Map<string, EngineApiModel>();

  setEngineSource(text: string, label = "nwscript.nss", availability = DEFAULT_LANGUAGE_SPEC.availability): void {
    this.engineSource = {
      label,
      availability,
      text: text ?? "",
      resref: "nwscript",
    };
    this.engineModel = undefined;
    this.documentCache.clear();
  }

  invalidate(): void {
    this.documentCache.clear();
  }

  getEngineModel(): EngineApiModel {
    if (!this.engineModel) {
      this.engineModel = parseEngineApi(this.engineSource);
    }
    return this.engineModel;
  }

  getModel(
    documentText: string,
    documentResref: string,
    includes: ReadonlyMap<string, string> | ReadonlyArray<{ resref: string; source: string }>,
  ): EngineApiModel {
    const key = `${documentResref}|${textKey(documentText)}|${includeKey(includes)}`;
    const cached = this.documentCache.get(key);
    if (cached) {
      // Used last, so it is the last to go.
      this.documentCache.delete(key);
      this.documentCache.set(key, cached);
      return cached;
    }

    const isLanguageSpec = documentResref.toLowerCase() === "nwscript";
    const includeList = Array.isArray(includes)
      ? includes
      : [...includes.entries()].map(([resref, source]) => ({ resref, source }));

    const model = mergeTranslationUnit(
      this.getEngineModel(),
      documentText,
      documentResref,
      isLanguageSpec ? this.engineSource.label : `${documentResref}.nss`,
      includeList,
      isLanguageSpec,
    );
    this.documentCache.set(key, model);
    // Every change to a script makes another one.
    if (this.documentCache.size > MAX_CACHED) {
      this.documentCache.delete(this.documentCache.keys().next().value!);
    }
    return model;
  }
}

/** A text's length and a hash of it: a rename to a name as long leaves the length as it was. */
function textKey(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return `${text.length}.${(hash >>> 0).toString(36)}`;
}

function includeKey(
  includes: ReadonlyMap<string, string> | ReadonlyArray<{ resref: string; source: string }>,
): string {
  if (!(includes instanceof Map)) {
    return (includes as ReadonlyArray<{ resref: string; source: string }>).map((item) => `${item.resref}:${textKey(item.source)}`).join(",");
  }
  return [...includes.entries()].map(([resref, source]) => `${resref}:${textKey(source)}`).join(",");
}

export const nssEditorApi = new NSSEditorApi();
