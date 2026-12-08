/**
 * Area transitions: doors and triggers that send the party to another
 * module, arriving at a door or waypoint there (picked by its tag).
 *
 * LinkedToFlags says what the target is (the shipped modules use 1 for a
 * door and 2 for a waypoint; 0 is no transition). LinkedToModule is the
 * module's file name, e.g. "danm14ab".
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file moduleTransitions.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import * as KotOR from "@apps/forge/KotOR";

export const TRANSITION_NONE = 0;
export const TRANSITION_TO_DOOR = 1;
export const TRANSITION_TO_WAYPOINT = 2;

export interface TransitionTarget {
  tag: string;
  kind: 'door' | 'waypoint';
}

/** A GIT's doors and waypoints, by tag. */
export function transitionTargetsFromGit(git: KotOR.GFFObject): TransitionTarget[] {
  const out: TransitionTarget[] = [];
  // Shipped areas reuse tags (several doors share one); list each once.
  const seen = new Set<string>();
  const read = (listName: string, kind: TransitionTarget['kind']) => {
    const list = git.RootNode.getFieldByLabel(listName)?.getChildStructs() ?? [];
    for(const strt of list){
      const tag = strt.hasField('Tag') ? String(strt.getFieldByLabel('Tag').getValue() || '').trim() : '';
      if(tag && !seen.has(`${kind}:${tag.toLowerCase()}`)){
        seen.add(`${kind}:${tag.toLowerCase()}`);
        out.push({ tag, kind });
      }
    }
  };
  read('Door List', 'door');
  read('WaypointList', 'waypoint');
  return out;
}

/** The modules in the game's Modules folder (a .mod stands in for the .rim of the same name). */
export function listGameModules(): string[] {
  const names = new Set<string>();
  const add = (name: string, group?: string) => {
    const lower = String(name || '').toLowerCase();
    // The companion archives (_s blueprints, _dlg dialogs) are parts of a module, not modules.
    if(!lower || group !== 'Module' || /_(s|dlg|adx|a)$/.test(lower)) return;
    names.add(lower);
  };
  for(const [name, rim] of KotOR.RIMManager.RIMs) add(name, rim.group);
  for(const [name, erf] of KotOR.ERFManager.ERFs) add(name, erf.group);
  return [...names].sort();
}

/** Whether the game has a module of this name. */
export function gameHasModule(name: string): boolean {
  const lower = String(name || '').toLowerCase();
  return KotOR.ERFManager.ERFs.get(lower)?.group === 'Module' || KotOR.RIMManager.RIMs.get(lower)?.group === 'Module';
}

const targetCache = new Map<string, Promise<TransitionTarget[] | null>>();

/**
 * The doors and waypoints of a game module's entry area, or null when the
 * module isn't in the game or can't be read.
 */
export function readGameModuleTargets(name: string): Promise<TransitionTarget[] | null> {
  const lower = String(name || '').toLowerCase();
  let pending = targetCache.get(lower);
  if(!pending){
    pending = (async () => {
      const archive: KotOR.ERFObject | KotOR.RIMObject | undefined =
        (KotOR.ERFManager.ERFs.get(lower)?.group === 'Module' ? KotOR.ERFManager.ERFs.get(lower) : undefined)
        ?? (KotOR.RIMManager.RIMs.get(lower)?.group === 'Module' ? KotOR.RIMManager.RIMs.get(lower) : undefined);
      if(!archive) return null;
      try{
        const ifoBuffer = await archive.getResourceBufferByResRef('module', KotOR.ResourceTypes.ifo);
        if(!ifoBuffer?.length) return null;
        const ifo = new KotOR.GFFObject(ifoBuffer);
        const areas = new Set<string>();
        if(ifo.RootNode.hasField('Mod_Entry_Area')){
          areas.add(String(ifo.RootNode.getFieldByLabel('Mod_Entry_Area').getValue() || '').toLowerCase());
        }
        for(const strt of ifo.RootNode.getFieldByLabel('Mod_Area_list')?.getChildStructs() ?? []){
          if(strt.hasField('Area_Name')) areas.add(String(strt.getFieldByLabel('Area_Name').getValue() || '').toLowerCase());
        }
        const targets: TransitionTarget[] = [];
        for(const area of areas){
          if(!area) continue;
          const gitBuffer = await archive.getResourceBufferByResRef(area, KotOR.ResourceTypes.git);
          if(gitBuffer?.length) targets.push(...transitionTargetsFromGit(new KotOR.GFFObject(gitBuffer)));
        }
        return targets;
      }catch(e){
        console.warn(`Failed to read the doors and waypoints of module ${lower}`, e);
        return null;
      }
    })();
    targetCache.set(lower, pending);
  }
  return pending;
}

/** Forget what was read (after a module is exported into the game, say). */
export function clearGameModuleTargets(): void {
  targetCache.clear();
}
