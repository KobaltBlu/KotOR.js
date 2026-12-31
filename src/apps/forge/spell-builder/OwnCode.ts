import { NssIncludeCache } from "@apps/forge/helpers/ForgeNWScriptCompile";
import { encodeGameText } from "@apps/forge/helpers/gameText";
import { projectPlaceFor } from "@apps/forge/helpers/projectPlace";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { ownNameOf, type Spell } from "@apps/forge/spell-builder/spell";
import { missingFunctions, writeOwnScript } from "@apps/forge/spell-builder/writeSpellScript";

type WithOwn = Pick<Spell, "name" | "script" | "own" | "layers">;

/** Reads one's own script as it is, saved or not. One that isn't made yet does nothing. */
export class SpellIncludes extends NssIncludeCache {
  constructor(private readonly spell: WithOwn){
    super();
  }

  override async read(resref: string): Promise<string | undefined> {
    if (resref.toLowerCase() !== ownNameOf(this.spell).toLowerCase()) return super.read(resref);
    // Without a name of its own yet, a file by that name is another spell's.
    const source = this.spell.own ? await super.read(resref) : undefined;
    if (source === undefined) return writeOwnScript(this.spell);
    const missing = missingFunctions(this.spell, source);
    if (missing.length) throw new Error(`${resref}.nss has no function for ${missing.join(" or ")}. Add this to it:\n${missing.map((name) => `void ${name}(object oTarget)\n{\n}`).join("\n")}`);
    return source;
  }
}

/** The project's file with one's own code, made if there is none. Returns what to call it from now on. */
export async function makeOwnScript(spell: WithOwn): Promise<{ own: string; path: string }> {
  const first = ownNameOf(spell);
  let own = first;
  let place = await projectPlaceFor(`${own}.nss`);
  for (let i = 2; !spell.own && place.exists; i++) {
    own = `${first.slice(0, -4).slice(0, 12 - String(i).length)}${i}_own`;
    place = await projectPlaceFor(`${own}.nss`);
  }
  if (!place.exists && !(await ProjectFileSystem.writeFile(place.path, encodeGameText(writeOwnScript(spell))))) {
    throw new Error(`${place.path} could not be written to the project.`);
  }
  return { own, path: place.path };
}

