import * as KotOR from "@apps/forge/KotOR";
import { constantsOf, readTokens } from "@apps/forge/combat-sim/sourceValues";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { decodeGameText } from "@apps/forge/helpers/gameText";
import { mergeResRefCatalog } from "@apps/forge/helpers/resRefCatalog";
import { listEffects, type StageEffect } from "@apps/forge/spell-builder/effectList";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { listDirectoryResrefs, listStreamResrefs, ModalResRefBrowserState } from "@apps/forge/states/modal/ModalResRefBrowserState";

export function loadEffects(): StageEffect[] {
  const table = KotOR.TwoDAManager.datatables.get("visualeffects");
  if (!table) throw new Error("The game has no visualeffects.2da to list effects from.");
  const { mdl } = KotOR.ResourceTypes;
  const { ResourceLoader, KEYManager } = KotOR;
  const hasModel = (name: string) => !!ResourceLoader.ProjectFiles?.has(mdl, name)
    || ResourceLoader.hasOverrideFile(mdl, name) || !!KEYManager.Key?.getFileKey(name, mdl);
  return listEffects(Object.values(table.rows), constantsOf(readTokens(decodeGameText(ForgeState.nwscript_nss))), hasModel);
}

export function loadDamageTypes(): string[] {
  return constantsOf(readTokens(decodeGameText(ForgeState.nwscript_nss)))
    .map(({ name }) => name).filter((name) => name.startsWith("DAMAGE_TYPE_"));
}

/** The names of whole numbers that begin in one way, by number. The first where two have the same. */
export function namesByNumber(begins: RegExp): Map<number, string> {
  const names = new Map<number, string>();
  for (const { name, type, token } of constantsOf(readTokens(decodeGameText(ForgeState.nwscript_nss)))) {
    const number = Number(token.text);
    if (type === "int" && begins.test(name) && !names.has(number)) names.set(number, name);
  }
  return names;
}

/** What a script can have someone do. */
export function loadAnimations(): string[] {
  return constantsOf(readTokens(decodeGameText(ForgeState.nwscript_nss)))
    .map(({ name }) => name).filter((name) => /^ANIMATION_(FIREFORGET|LOOPING)_/.test(name)).sort();
}

/** Sound effects by name, the project's own among them. Lines spoken in conversations are left out. */
export async function loadSounds(): Promise<string[]> {
  const [override, project, streams] = await Promise.all([
    listDirectoryResrefs(() => KotOR.GameFileSystem.readdir("Override", { recursive: true }), ["wav"]),
    listDirectoryResrefs(async () => (ProjectFileSystem.hasRoot() ? ProjectFileSystem.readdir("", { recursive: true }) : []), ["wav"]),
    listStreamResrefs(KotOR, ["streamsounds"], ["wav"]),
  ]);
  return mergeResRefCatalog([
    { source: "game", resrefs: [...ModalResRefBrowserState.loadKeyResrefs("wav"), ...streams] },
    { source: "override", resrefs: override },
    { source: "project", resrefs: project },
  ]).map(({ resref }) => resref);
}
