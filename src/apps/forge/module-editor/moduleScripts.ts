/**
 * Scripts in place: the script slots of the module, its area and its
 * objects, where each named script lives, and new scripts written from an
 * event template.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file moduleScripts.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import * as KotOR from "@apps/forge/KotOR";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";

/** Where project scripts written from a slot go. */
export const PROJECT_SCRIPTS_DIR = "scripts";

export interface ScriptSlot {
  /** The property on the object holding the script's ResRef. */
  property: string;
  /** The event, as the toolset names it ("OnHeartbeat"). */
  label: string;
}

/**
 * The script slots an object has: its properties named on… or script…
 * that hold a ResRef (scriptHeartbeat, onUsed, ...).
 */
export function scriptSlotsOf(object: object): ScriptSlot[] {
  const slots: ScriptSlot[] = [];
  for(const property of Object.keys(object)){
    if(!/^(on|script)[A-Z]/.test(property)) continue;
    if(typeof (object as any)[property] !== 'string') continue;
    slots.push({ property, label: scriptEventLabel(property) });
  }
  return slots;
}

/** "scriptHeartbeat" → "OnHeartbeat", "scriptOnNotice" → "OnNotice", "onUsed" → "OnUsed". */
export function scriptEventLabel(property: string): string {
  let name = property.replace(/^script/, '');
  name = name.replace(/^on/i, '');
  name = name.charAt(0).toUpperCase() + name.slice(1);
  // The GFF labels are cut to 16 characters, and some fields kept the cut name.
  name = name.replace(/Dialogu$/, 'Dialogue');
  return `On${name}`;
}

/** The event's short name for a script file name: "OnHeartbeat" → "hb". */
export function scriptEventSuffix(label: string): string {
  const name = label.replace(/^On/, '').toLowerCase();
  const short: Record<string, string> = {
    heartbeat: 'hb', userdefined: 'ud', userdefine: 'ud', enter: 'en', entered: 'en', exit: 'ex',
    spawn: 'spawn', death: 'death', used: 'used', open: 'open', closed: 'close', click: 'click',
    dialogue: 'dlg', dialogu: 'dlg', enddialogue: 'enddlg', enddialogu: 'enddlg', damaged: 'dmg',
    attacked: 'atk', meleeattacked: 'atk', notice: 'notice', modload: 'load', modstart: 'start',
    cliententr: 'enter', clientleav: 'leave', faildtoopen: 'fail', failtoopen: 'fail',
  };
  return short[name] ?? name.slice(0, 6);
}

/** A ResRef for a new script: owner name and event, at most 16 characters. */
export function suggestScriptResRef(owner: string, label: string): string {
  const suffix = scriptEventSuffix(label);
  const base = String(owner || 'script').toLowerCase().replace(/[^a-z0-9_]/g, '') || 'script';
  return `${base.slice(0, Math.max(1, 15 - suffix.length))}_${suffix}`.slice(0, 16);
}

/** Starting source for a script run on this event. */
export function scriptTemplate(label: string, resref: string): string {
  const event = label.replace(/^On/, '').toLowerCase();
  const head = `// ${resref}.nss\n// ${label}\n\n`;
  const body = (lines: string[]) => `${head}void main()\n{\n${lines.map((l) => l ? `    ${l}` : '').join('\n')}\n}\n`;
  switch(event){
    case 'enter':
    case 'entered':
    case 'cliententr':
      return body([
        'object oEntering = GetEnteringObject();',
        'if(!GetIsPC(oEntering)) return;',
        '',
        '// Runs each time the player enters.',
      ]);
    case 'exit':
    case 'clientleav':
      return body([
        'object oExiting = GetExitingObject();',
        'if(!GetIsPC(oExiting)) return;',
        '',
      ]);
    case 'heartbeat':
      return body(['// Runs every few seconds; keep it cheap.', '']);
    case 'userdefined':
    case 'userdefine':
      return body([
        'int nEvent = GetUserDefinedEventNumber();',
        'switch(nEvent)',
        '{',
        '    case 1000:',
        '        break;',
        '}',
      ]);
    case 'used':
      return body(['object oUser = GetLastUsedBy();', '']);
    case 'open':
      return body(['object oOpener = GetLastOpenedBy();', '']);
    case 'death':
      return body(['object oKiller = GetLastKiller();', '']);
    case 'spawn':
      return body(['// Runs once when the creature is created.', '']);
    case 'dialogue':
    case 'dialogu':
      return body([
        'int nMatch = GetListenPatternNumber();',
        'if(nMatch == -1) BeginConversation();',
      ]);
    case 'click':
      return body(['object oClicker = GetClickingObject();', '']);
    default:
      return body(['']);
  }
}

/** The project's .nss and .ncs files, by ResRef (project-relative paths). */
export async function indexProjectScripts(): Promise<{ nss: Map<string, string>; ncs: Map<string, string> }> {
  const nss = new Map<string, string>();
  const ncs = new Map<string, string>();
  if(!ProjectFileSystem.hasRoot()) return { nss, ncs };
  let entries: string[] = [];
  try{
    entries = await ProjectFileSystem.readdir("", { recursive: true });
  }catch{
    return { nss, ncs };
  }
  for(const entry of entries){
    const posix = String(entry || '').replace(/\\/g, '/').replace(/^\/+/, '');
    const base = (posix.split('/').pop() || '').toLowerCase();
    const match = /^(.+)\.(nss|ncs)$/.exec(base);
    if(!match) continue;
    const map = match[2] === 'nss' ? nss : ncs;
    if(!map.has(match[1])) map.set(match[1], posix);
  }
  return { nss, ncs };
}

export type ScriptLocation = 'project' | 'game' | 'missing';

const gameScriptCache = new Map<string, Promise<boolean>>();
const gameConversationCache = new Map<string, Promise<boolean>>();

/** Forget what the game was found to have (another game was opened, say). */
export function clearGameScriptLookups(): void {
  gameScriptCache.clear();
  gameConversationCache.clear();
}

/**
 * Whether the game has a file, looked up once. A missing one is looked for
 * again next time: it may have been added to Override since.
 */
function lookUpOnce(cache: Map<string, Promise<boolean>>, resref: string, look: () => Promise<boolean>): Promise<boolean> {
  const known = cache.get(resref);
  if(known) return known;
  const pending = look().catch(() => false);
  cache.set(resref, pending);
  void pending.then((found) => {
    if(!found && cache.get(resref) === pending) cache.delete(resref);
  });
  return pending;
}

/** In the game's archives, or in Override (also when put there after Forge started). */
async function gameHasFile(resType: number, resref: string): Promise<boolean> {
  const found = await KotOR.ResourceLoader.loadResource(resType, resref).catch((): undefined => undefined);
  return !!(found ?? await KotOR.ResourceLoader.searchOverride(resType, resref))?.length;
}

/** Whether the game has this compiled script (archives or Override). */
export function gameHasScript(resref: string): Promise<boolean> {
  const lower = String(resref || '').toLowerCase();
  return lookUpOnce(gameScriptCache, lower, () => gameHasFile(KotOR.ResourceTypes.ncs, lower));
}

/** Where a script named in a slot comes from. */
export async function locateScript(
  resref: string,
  project?: { nss: Map<string, string>; ncs: Map<string, string> },
): Promise<ScriptLocation> {
  const lower = String(resref || '').trim().toLowerCase();
  if(!lower) return 'missing';
  const index = project ?? await indexProjectScripts();
  if(index.nss.has(lower) || index.ncs.has(lower)) return 'project';
  return (await gameHasScript(lower)) ? 'game' : 'missing';
}

/**
 * Write a new script into the project from the event's template. Returns
 * its project-relative path, or the existing one if the project has it.
 */
export async function createProjectScript(resref: string, label: string): Promise<string | undefined> {
  if(!ProjectFileSystem.hasRoot()) return undefined;
  const lower = String(resref || '').trim().toLowerCase();
  if(!lower) return undefined;
  const existing = (await indexProjectScripts()).nss.get(lower);
  if(existing) return existing;
  if(!(await ProjectFileSystem.exists(PROJECT_SCRIPTS_DIR))){
    await ProjectFileSystem.mkdir(PROJECT_SCRIPTS_DIR, { recursive: true });
  }
  const rel = `${PROJECT_SCRIPTS_DIR}/${lower}.nss`;
  const ok = await ProjectFileSystem.writeFile(rel, new TextEncoder().encode(scriptTemplate(label, lower)));
  return ok ? rel : undefined;
}

/** The project's files of one extension, by ResRef (project-relative paths). */
export async function indexProjectFiles(ext: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if(!ProjectFileSystem.hasRoot()) return out;
  let entries: string[] = [];
  try{
    entries = await ProjectFileSystem.readdir("", { recursive: true });
  }catch{
    return out;
  }
  const suffix = `.${ext.toLowerCase()}`;
  for(const entry of entries){
    const posix = String(entry || '').replace(/\\/g, '/').replace(/^\/+/, '');
    const base = (posix.split('/').pop() || '').toLowerCase();
    if(base.endsWith(suffix) && !out.has(base.slice(0, -suffix.length))) out.set(base.slice(0, -suffix.length), posix);
  }
  return out;
}

/** Whether the game has this conversation. */
export function gameHasConversation(resref: string): Promise<boolean> {
  const lower = String(resref || '').toLowerCase();
  return lookUpOnce(gameConversationCache, lower, async () => (
    !!findModuleArchiveWith(lower, KotOR.ResourceTypes.dlg) || gameHasFile(KotOR.ResourceTypes.dlg, lower)
  ));
}

/** Where a conversation an object names comes from. */
export async function locateConversation(resref: string, project?: Map<string, string>): Promise<ScriptLocation> {
  const lower = String(resref || '').trim().toLowerCase();
  if(!lower) return 'missing';
  const index = project ?? await indexProjectFiles('dlg');
  if(index.has(lower)) return 'project';
  return (await gameHasConversation(lower)) ? 'game' : 'missing';
}

/**
 * The game module archive holding a resource. Conversations are kept with
 * their module (K1's _s.rim, TSL's _dlg.erf), where the global lookup
 * doesn't search.
 */
export function findModuleArchiveWith(resref: string, resType: number): KotOR.ERFObject | KotOR.RIMObject | undefined {
  const lower = String(resref || '').toLowerCase();
  for(const erf of KotOR.ERFManager?.ERFs?.values?.() ?? []){
    if(erf.group === 'Module' && erf.hasResource(lower, resType)) return erf;
  }
  for(const rim of KotOR.RIMManager?.RIMs?.values?.() ?? []){
    if(rim.group === 'Module' && rim.hasResource(lower, resType)) return rim;
  }
  return undefined;
}
