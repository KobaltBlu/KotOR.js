import { GameState } from "@engine/runtime/GameState";
import { InventoryManager } from "@engine/managers/InventoryManager";
import { Item } from "@engine/module/Item";
import { GFFObject } from "@core/resource/GFFObject";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { ResourceLoader } from "@engine/loaders";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { KEYManager } from "@core/managers/KEYManager";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import {
  OdysseyLightingDebug,
  ODYSSEY_LIGHTING_DEBUG_KEYS,
} from "@engine/render/odysseyLightingDebug";
import { ModuleLoadCoordinator } from '@engine/runtime/ModuleLoadCoordinator';
import { ConsoleInterpreter } from "@engine/console/ConsoleInterpreter";
import { buildConsoleCommands } from "@engine/console/consoleCommands";
import { consolePosts } from "@engine/console/PostedStrings";
import {
  getTouchHudMode,
  parseTouchHudMode,
  setTouchHudMode,
  touchHudWanted,
  TOUCH_HUD_MODE_NAMES,
} from '@engine/games/mobile-hud/touchHudOption';
import {
  describeGamepadsForConsole,
  rumbleActivePad,
  selectActivePad,
  setGlyphOverride,
  setPromptsEnabled,
  getPromptsEnabled,
  setSimulatedPad,
} from "@engine/controls/gamepadDebug";
import type { PadFamily } from "@engine/controls/gamepadGlyphs";

/**
 * CheatConsoleManager class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * ConsoleFunc handlers (string table).
 *
 * @file CheatConsoleManager.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class CheatConsoleManager {

  static readonly RESREF_MEDPAC = 'g_i_medeqpmnt02';
  static readonly RESREF_REPAIR = 'g_i_drdrepeqp002';
  static readonly RESREF_COM_SPIKE = 'g_i_progspike01';
  static readonly RESREF_SEC_SPIKE = 'g_i_secspike01';
  static readonly RESREF_SITH_ARMOR = 'ptar_sitharmor';

  /** turbo GetMaxSpeed when turbo is enabled. */
  static readonly TURBO_MAX_SPEED = 15;

  static shouldSkipItemConsume(): boolean {
    return !!GameState.infiniteUses;
  }

  static parseIntParam(raw: string | undefined, fallback: number = 0): number {
    if(raw == null || raw === ''){ return fallback; }
    const n = parseInt(raw, 10);
    return Number.isFinite(n) ? n : fallback;
  }

  static parseFloatParam(raw: string | undefined, fallback: number = 0): number {
    if(raw == null || raw === ''){ return fallback; }
    const n = parseFloat(raw);
    return Number.isFinite(n) ? n : fallback;
  }

  /** Dump or query OdysseyLightingDebug knobs (cheat console). */
  static lightGet(keyRaw?: string){
    const key = OdysseyLightingDebug.resolveKey(keyRaw);
    if(keyRaw && !key){
      const line = `lightget: unknown key "${keyRaw}"`;
      consolePosts.post(line, 3, 3, 10);
      console.warn(line);
      return;
    }
    if(key){
      const line = `lightget ${key} = ${OdysseyLightingDebug.get(key)}`;
      consolePosts.post(line, 3, 3, 10);
      console.log(line);
      return;
    }
    const dump = OdysseyLightingDebug.dump();
    console.log('lightget', dump);
    for(let i = 0; i < ODYSSEY_LIGHTING_DEBUG_KEYS.length; i++){
      const k = ODYSSEY_LIGHTING_DEBUG_KEYS[i];
      console.log(`  ${k} = ${dump[k]}`);
    }
    consolePosts.post('lightget: dumped to console', 3, 3, 10);
  }

  /** Set an OdysseyLightingDebug knob. */
  static lightSet(keyRaw: string | undefined, valueRaw: string | undefined){
    const key = OdysseyLightingDebug.resolveKey(keyRaw);
    if(!key){
      const line = `lightset: unknown key "${keyRaw ?? ''}"`;
      consolePosts.post(line, 3, 3, 10);
      console.warn(line);
      return;
    }
    if(valueRaw == null || valueRaw === ''){
      const line = `lightset: usage lightset <key> <value>`;
      consolePosts.post(line, 3, 3, 10);
      console.warn(line);
      return;
    }
    const value = CheatConsoleManager.parseFloatParam(valueRaw, NaN);
    if(!Number.isFinite(value)){
      const line = `lightset: invalid value "${valueRaw}"`;
      consolePosts.post(line, 3, 3, 10);
      console.warn(line);
      return;
    }
    OdysseyLightingDebug.set(key, value);
    const line = `lightset ${key} = ${value}`;
    consolePosts.post(line, 3, 3, 10);
    console.log(line);
  }

  /** Reset one or all OdysseyLightingDebug knobs. */
  static lightReset(keyRaw?: string){
    if(keyRaw){
      const key = OdysseyLightingDebug.resolveKey(keyRaw);
      if(!key){
        const line = `lightreset: unknown key "${keyRaw}"`;
        consolePosts.post(line, 3, 3, 10);
        console.warn(line);
        return;
      }
      OdysseyLightingDebug.reset(key);
      const line = `lightreset ${key} = ${OdysseyLightingDebug.get(key)}`;
      consolePosts.post(line, 3, 3, 10);
      console.log(line);
      return;
    }
    OdysseyLightingDebug.reset();
    const line = 'lightreset: all lighting knobs restored';
    consolePosts.post(line, 3, 3, 10);
    console.log(line);
  }

  /**
   * givemed/giverepair/spikes: 0 or >99 → 99; a negative count gives nothing.
   */
  static clampGiveItemCount(raw: string | undefined): number {
    let n = CheatConsoleManager.parseIntParam(raw, 0);
    if(n === 0 || n > 99){ n = 99; }
    return n;
  }

  //Gives your character the amount of Dark Side points you want
  static addDarkSide(points: number = 0){
    // adddarkside — ModifyAlignment(-param), clamped ±100
    let n = -Math.trunc(points);
    if(n > 100) n = 100;
    if(n < -100) n = -100;
    const player = GameState.PartyManager.getCurrentPlayer();
    if(player){
      player.addGoodEvil(n);
    }
  }

  //Gives your character the amount of Light Side points you want
  static addLightSide(points: number = 0){
    // addlightside — ModifyAlignment(param), clamped ±100
    let n = Math.trunc(points);
    if(n > 100) n = 100;
    if(n < -100) n = -100;
    const player = GameState.PartyManager.getCurrentPlayer();
    if(player){
      player.addGoodEvil(n);
    }
  }

  /** addexp: the whole party earns the experience, as from a quest. */
  static addEXP(points: number = 0){
    const n = Math.trunc(points);
    if(n <= 0){ return; }
    GameState.PartyManager.GiveXP(n);
  }

  /**
   * addlevel: gives the party the full experience total of the player's next
   * level, not just what is missing. Nothing at level 20, or at 15 without a
   * Jedi class.
   */
  static addLevel(){
    const player = GameState.PartyManager.Player ?? GameState.PartyManager.getCurrentPlayer();
    if(!player){ return; }

    const level = player.getTotalClassLevel();
    if(level >= 20){ return; }

    const hasJedi = (player.classes || []).some((c) => {
      if(!c){ return false; }
      if(c.spellcaster){ return true; }
      const label = `${c.label || ''} ${c.constant || ''}`.toLowerCase();
      return label.includes('jedi');
    });
    if(level >= 15 && !hasJedi){ return; }

    const threshold = GameState.SWRuleSet?.expTable?.expList?.[level];
    if(typeof threshold !== 'number' || !Number.isFinite(threshold)){ return; }
    GameState.PartyManager.GiveXP(threshold);
  }

  /**
   * bright → ForceBrightSunAndMoon.
   */
  static bright(){
    GameState.module?.area?.forceBrightSunAndMoon?.();
  }

  static giveMedPacks(amount?: number){
    const n = amount == null || !Number.isFinite(amount)
      ? CheatConsoleManager.clampGiveItemCount(undefined)
      : Math.trunc(amount);
    CheatConsoleManager.giveItem(CheatConsoleManager.RESREF_MEDPAC, n);
  }

  static giveRepairKits(amount?: number){
    const n = amount == null || !Number.isFinite(amount)
      ? CheatConsoleManager.clampGiveItemCount(undefined)
      : Math.trunc(amount);
    CheatConsoleManager.giveItem(CheatConsoleManager.RESREF_REPAIR, n);
  }

  static giveComputerSpikes(amount?: number){
    const n = amount == null || !Number.isFinite(amount)
      ? CheatConsoleManager.clampGiveItemCount(undefined)
      : Math.trunc(amount);
    CheatConsoleManager.giveItem(CheatConsoleManager.RESREF_COM_SPIKE, n);
  }

  static giveSecuritySpikes(amount?: number){
    const n = amount == null || !Number.isFinite(amount)
      ? CheatConsoleManager.clampGiveItemCount(undefined)
      : Math.trunc(amount);
    CheatConsoleManager.giveItem(CheatConsoleManager.RESREF_SEC_SPIKE, n);
  }

  /**
   * givecredits — n > 0; if n < 100 force 99.
   */
  static giveCredits(amount: number = 0){
    let n = Math.trunc(amount);
    if(n <= 0){ return; }
    if(n < 100){ n = 99; }
    GameState.PartyManager.AddGold(n, false);
  }

  static giveItem(resref: string = '', amount: number = 1){
    amount = Math.trunc(amount);
    if(!resref || amount <= 0){ return undefined; }
    const buffer = ResourceLoader.loadCachedResource(ResourceTypes['uti'], resref);
    if(buffer){
      const item = new Item(new GFFObject(buffer));
      item.initProperties();
      item.setStackSize(amount);
      InventoryManager.addItem(item);
      return item;
    }
    return undefined;
  }

  static giveSithArmour(){
    CheatConsoleManager.giveItem(CheatConsoleManager.RESREF_SITH_ARMOR, 1);
  }

  /**
   * heal: gets the controlled character up, which also drops its orders and
   * gives control back, then restores all vitality and Force points.
   */
  static heal(){
    const player = GameState.PartyManager.getCurrentPlayer();
    if(player){
      const instant = GameEffectDurationType.INSTANT;
      const resurrection = new GameState.GameEffectFactory.EffectResurrection();
      resurrection.setDurationType(instant);
      player.addEffect(resurrection, instant);
      const heal = new GameState.GameEffectFactory.EffectHeal();
      heal.setDurationType(instant);
      heal.setInt(0, player.getMaxHP());
      player.addEffect(heal, instant);
      player.setFP(player.getMaxFP());
    }
  }

  /** revealmap — toggle overlay flag. */
  static revealmap(){
    GameState.cheatRevealMap = !GameState.cheatRevealMap;
  }

  static turbo(){
    GameState.turboEnabled = !GameState.turboEnabled;
  }

  /**
   * invulnerability: everyone in the party now gets the plot flag, or loses it
   * when the player's own character has it. Later recruits are not covered.
   */
  static invulnerability(){
    const player = GameState.PartyManager.Player;
    if(!player) return;
    const plot = !player.plot;
    for(const member of GameState.PartyManager.party){
      if(member) member.plot = plot;
    }
  }

  static infiniteUses(){
    GameState.infiniteUses = !GameState.infiniteUses;
  }

  /** Toggle NWScript ShipBuild — TRUE mimics shipping build builds (default). */
  static shipBuild(){
    GameState.shipBuild = !GameState.shipBuild;
    const line = `ShipBuild: ${GameState.shipBuild ? 'ON' : 'OFF'}`;
    console.log(line);
    consolePosts.post(line, 3, 3, 10);
  }

  static danceDanceMalak(){
    GameState.danceDanceMalak = true;
  }

  //Teleports your characters to a specific location
  static warp(name: string = ''){
    if(name){
      ModuleLoadCoordinator.LoadModule(name);
    }
  }

  /**
   * Lists warpable module resrefs under `modules/` (.rim /.mod).
   * Skips secondary archives (`*_s`) that are not standalone entry modules.
   */
  static async listModules(): Promise<string[]> {
    try{
      const files = await GameFileSystem.readdir('modules');
      const names = new Set<string>();
      for(const file of files){
        const base = (file.split(/[/\\]/).pop() || '').toLowerCase();
        const match = base.match(/^(.+)\.(rim|mod)$/);
        if(!match){ continue; }
        const name = match[1];
        if(name.endsWith('_s')){ continue; }
        names.add(name);
      }
      return Array.from(names).sort((a, b) => a.localeCompare(b));
    }catch(e){
      console.error('CheatConsoleManager.listModules failed', e);
      return [];
    }
  }

  /** whereami — the module and the controlled character's position, posted for 10 seconds. */
  static whereami(){
    const player = GameState.PartyManager.getCurrentPlayer();
    if(!player){ return; }
    const mod = GameState.module?.filename || '';
    const p = player.position;
    if(GameState.module) consolePosts.post(`Module: ${mod}`, 3, 3, 10);
    consolePosts.post(`Position: (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`, 3, 4, 10);
  }

  static giveRandomLoot(amount: number = 1) {
    const n = Math.max(1, Math.abs(Math.trunc(amount)) || 1);
    const items = KEYManager.Key.keys.filter( (k) => k.resType == ResourceTypes.uti );
    for(let i = 0; i < n; i++){
      const item = items[Math.floor(Math.random()*items.length)];
      if(item){
        CheatConsoleManager.giveItem(item.resRef, 1);
      }
    }
  }

  /**
   * CheatSetAbility — clamp 0–99.
   * index: 0 STR, 1 DEX, 2 CON, 3 INT, 4 WIS, 5 CHA
   */
  static setAbility(index: number, raw: string | undefined){
    const player = GameState.PartyManager.getCurrentPlayer();
    if(!player){ return; }
    let n = CheatConsoleManager.parseIntParam(raw, 0);
    if(n < 0) n = 0;
    if(n > 99) n = 99;
    switch(index){
      case 0: player.str = n; break;
      case 1: player.dex = n; break;
      case 2: player.con = n; break;
      case 3: player.int = n; break;
      case 4: player.wis = n; break;
      case 5: player.cha = n; break;
    }
  }

  /**
   * CheatSetSkill — clamp 0–99; skillIndex matches SkillType.
   */
  static setSkill(skillIndex: number, raw: string | undefined){
    const player = GameState.PartyManager.getCurrentPlayer();
    if(!player?.skills?.[skillIndex]){ return; }
    let n = CheatConsoleManager.parseIntParam(raw, 0);
    if(n < 0) n = 0;
    if(n > 99) n = 99;
    player.skills[skillIndex].rank = n;
  }

  /** Post lines of a KotOR.js command's output on the console grid (and to the log). */
  static printLines(lines: string[]){
    lines.forEach((line, i) => {
      console.log(line);
      consolePosts.post(line, 3, 3 + i, 10);
    });
  }

  /** padinfo — connected pads, active pad, held buttons and stick values. */
  static padInfo(){
    CheatConsoleManager.printLines(describeGamepadsForConsole());
  }

  /** padselect <index> — make that pad the one the game reads. */
  static padSelect(raw: string | undefined){
    const index = CheatConsoleManager.parseIntParam(raw, -1);
    const ok = index >= 0 && selectActivePad(index);
    CheatConsoleManager.printLines([ok ? `padselect: pad ${index} active` : `padselect: no connected pad ${raw ?? ''}`]);
  }

  /** padglyphs <auto|xbox|ps|switch> — force which button symbols are drawn. */
  static padGlyphs(raw: string | undefined){
    const map: Record<string, number> = { '0': 0, auto: 0, '1': 1, xbox: 1, '2': 2, ps: 2, playstation: 2, '3': 3, switch: 3, nintendo: 3 };
    const value = map[(raw || '').toLowerCase()];
    if(value === undefined){
      CheatConsoleManager.printLines(['padglyphs: usage padglyphs <auto|xbox|ps|switch>']);
      return;
    }
    setGlyphOverride(value);
    CheatConsoleManager.printLines([`padglyphs: ${['auto', 'xbox', 'playstation', 'nintendo'][value]}`]);
  }

  /** padprompts [on|off] — toggle or set the on-screen pad prompts. */
  static padPrompts(raw: string | undefined){
    const arg = (raw || '').toLowerCase();
    const next = arg === 'on' || arg === '1' ? true : arg === 'off' || arg === '0' ? false : !getPromptsEnabled();
    setPromptsEnabled(next);
    CheatConsoleManager.printLines([`padprompts: ${next ? 'on' : 'off'}`]);
  }

  /** padsim <off|xbox|ps|switch> — pretend a pad is plugged in so its prompts and symbols show. */
  static padSim(raw: string | undefined){
    const map: Record<string, PadFamily | null> = {
      off: null, '0': null, xbox: 'xbox', '1': 'xbox', ps: 'playstation', playstation: 'playstation', '2': 'playstation',
      switch: 'nintendo', nintendo: 'nintendo', '3': 'nintendo',
    };
    const value = map[(raw || '').toLowerCase()];
    if(value === undefined){
      CheatConsoleManager.printLines(['padsim: usage padsim <off|xbox|ps|switch>']);
      return;
    }
    setSimulatedPad(value ?? undefined);
    CheatConsoleManager.printLines([`padsim: ${value ?? 'off'}`]);
  }

  /** touchhud [on|off] — show or set when the touch HUD is used. */
  static touchHud(raw: string | undefined){
    if(raw !== undefined){
      const mode = parseTouchHudMode(raw);
      if(mode === undefined){
        CheatConsoleManager.printLines(['touchhud: usage touchhud <on|off>']);
        return;
      }
      setTouchHudMode(mode);
    }
    const mode = getTouchHudMode();
    CheatConsoleManager.printLines([`touchhud: ${TOUCH_HUD_MODE_NAMES[mode]} (${touchHudWanted(mode) ? 'showing' : 'hidden'})`]);
  }

  /** padrumble [ms] [strong] [weak] — test the active pad's rumble. */
  static padRumble(ms?: string, strong?: string, weak?: string){
    void rumbleActivePad(
      CheatConsoleManager.parseIntParam(ms, 400),
      CheatConsoleManager.parseFloatParam(strong, 1),
      CheatConsoleManager.parseFloatParam(weak, 1),
    ).then((ok) => {
      if(!ok) CheatConsoleManager.printLines(['padrumble: active pad cannot rumble']);
    });
  }

  /** restartminigame — restart the running minigame. */
  static restartMiniGame(){
    return GameState.module?.area?.restartMiniGame?.();
  }

  private static moduleCache: string[] | undefined;
  private static moduleCacheLoading = false;

  /** Module names starting with `prefix` (empty until the module list has been read once). */
  static moduleNames(prefix: string = ''): string[] {
    if(!CheatConsoleManager.moduleCache && !CheatConsoleManager.moduleCacheLoading){
      CheatConsoleManager.moduleCacheLoading = true;
      void CheatConsoleManager.listModules().then((list) => {
        CheatConsoleManager.moduleCache = list;
      }).finally(() => { CheatConsoleManager.moduleCacheLoading = false; });
    }
    const lower = prefix.toLowerCase();
    return (CheatConsoleManager.moduleCache || []).filter((name) => name.startsWith(lower));
  }

  /** Item resrefs (UTI in the game's key) starting with `prefix`. */
  static itemResRefs(prefix: string = ''): string[] {
    const lower = prefix.toLowerCase();
    const names = new Set<string>();
    for(const key of KEYManager.Key?.keys || []){
      if(key.resType != ResourceTypes.uti) continue;
      const name = key.resRef.toLowerCase();
      if(name.startsWith(lower)) names.add(name);
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  }

  private static interpreterInstance: ConsoleInterpreter | undefined;

  /** The console's interpreter over every command. */
  static get interpreter(): ConsoleInterpreter {
    if(!CheatConsoleManager.interpreterInstance){
      const interpreter = new ConsoleInterpreter(buildConsoleCommands(CheatConsoleManager));
      // Running one of the game's commands (or a KotOR.js cheat) marks the game as cheated.
      interpreter.onRun = (command) => {
        if(command.cheat) GameState.PartyManager.CheatUsed = true;
      };
      CheatConsoleManager.interpreterInstance = interpreter;
    }
    return CheatConsoleManager.interpreterInstance;
  }

  /** Sorted console command names (and aliases). */
  static getCommandNames(): string[] {
    return CheatConsoleManager.interpreter.names;
  }

  /**
   * Run the console commands in config.txt and then startup.txt, where a
   * player or mod has added them. They need no cheats switch.
   */
  static async runStartupFiles(){
    for(const name of ['config', 'startup']){
      const data = await ResourceLoader.loadResource(ResourceTypes.txt, name).catch((): undefined => undefined);
      if(data?.length) CheatConsoleManager.runCommandFile(new TextDecoder().decode(data));
    }
  }

  /** Run each line of a command file; empty lines and lines starting with # are left out. */
  static runCommandFile(text: string){
    for(const line of text.split('\n')){
      const command = line.trim();
      if(command && !command.startsWith('#')) CheatConsoleManager.interpreter.run(command);
    }
  }

  /** Run a line as if typed at the console; its result is posted where the game shows it. */
  static processCommand(command: string){
    const result = CheatConsoleManager.interpreter.submit(command);
    consolePosts.post(result.text, 0, 1, 5);
    return result;
  }

}
