import * as KotOR from "@apps/forge/KotOR";
import { fitSites } from "@apps/forge/combat-sim/fitSites";
import { LayeredIncludes } from "@apps/forge/combat-sim/ScenarioScripts";
import { ScriptDrafts } from "@apps/forge/combat-sim/ScriptDrafts";
import { compileNssSource } from "@apps/forge/helpers/ForgeNWScriptCompile";
import type { NssSites } from "@apps/forge/helpers/nssSource";

const known = new Map<string, Promise<NssSites | undefined>>();

/**
 * Where the calls of one of the game's own scripts are in the source that came
 * with it. Undefined when there is none, or it is another script altogether.
 */
export function gameScriptSites(name: string): Promise<NssSites | undefined> {
  const resref = name.toLowerCase();
  const key = `${KotOR.GameState.GameKey} ${resref}`;
  let sites = known.get(key);
  if (!sites) {
    sites = findSites(resref);
    known.set(key, sites);
  }
  return sites;
}

async function findSites(resref: string): Promise<NssSites | undefined> {
  const played = KotOR.ResourceLoader.loadCachedResource(KotOR.ResourceTypes.ncs, resref);
  const includes = new LayeredIncludes(new ScriptDrafts());
  const source = await includes.read(resref);
  if (!played || !source) return undefined;
  const { ncs, sites } = await compileNssSource(source, { includes, target: 'retail', sites: true });
  if (!ncs || !sites) return undefined;
  const compiled = (bytes: Uint8Array) => ({ bytes, instructions: new KotOR.NWScript(bytes).instructions });
  return fitSites(sites, compiled(ncs), compiled(played));
}
