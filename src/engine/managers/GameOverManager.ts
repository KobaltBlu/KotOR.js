import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine";
import { EngineMode, EngineState } from "@engine/enums/engine";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { FadeOverlayState } from "@engine/enums/engine/FadeOverlayState";
import { MenuSaveLoadMode } from "@core/enums/gui/MenuSaveLoadMode";
import { PerceptionMask } from "@engine/enums/engine/PerceptionMask";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { NWScript } from "@engine/nwscript/NWScript";
import { SaveGame } from "@engine/save/SaveGame";
import { FactionManager } from "@engine/managers/FactionManager";
import { FollowerCamera } from "@engine/render/FollowerCamera";
import { findOpenWalkLocation } from "@engine/pathfinding/openWalkLocation";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { BitWise } from "@core/utility/BitWise";
import { Vector3 } from "@math";
import { ModuleLoadCoordinator } from '@engine/runtime/ModuleLoadCoordinator';
import { EngineModeController } from '@engine/runtime/EngineModeController';

/**
 * GameOverManager — party wipe / death sequence.
 *
 * Watches for the party dying, runs the slow-motion death fade and the
 * game over box, and revives fallen members once a fight is over.
 *
 * @file GameOverManager.ts
 */
export class GameOverManager {

  /** Whether the game is over. */
  static gameOver = false;

  /** Set when the death fade ends or the player quits: return to the main menu. */
  static endGamePending = false;

  /**
   * After Load Game from the game over box, stop the death check firing
   * again while the load screen is up.
   */
  static suspendTempDeath = false;

  /** K1: seconds left before a script's EndGame returns to the main menu. */
  static endGameDelay = 0;

  /** K1: how long EndGame leaves its message up. */
  static readonly END_GAME_DELAY = 5;

  /** Seconds since the death sequence began. */
  static deathElapsed = 0;

  /** Baseline of the slow-motion curve, worked out on the first update after the game ends. */
  static deathSpeedBaseline = 0;

  /** Work the baseline out again on the next update. */
  static deathSpeedDirty = false;

  /** Milliseconds since the last scan for enemies (scans once a second). */
  static hostileScanMs = 0;

  /** Milliseconds that went by while the check on the fallen could not run. */
  static heldMs = 0;

  /** Milliseconds with at least one dead party member and no visible hostiles. */
  static combatClearMs = 0;

  /** The party member who fell last, for the death camera to look at. */
  static lastPartyMemberKilled: GameObject | undefined;

  /** Auto-resurrect dead party after this many ms of combat clear (5000). */
  static readonly COMBAT_CLEAR_RESURRECT_MS = 5000;

  /** TSL's game over buttons ignore presses for this long after it opens. */
  static readonly BUTTON_ENABLE_DELAY = 0.5;

  /** K1's death message. */
  static readonly STRREF_DEATH_MESSAGE = 42351;

  /** Shown when the most recent save fails to load. */
  static readonly STRREF_NO_SAVE = 42491;

  static Reset(){
    this.gameOver = false;
    this.endGamePending = false;
    this.endGameDelay = 0;
    this.suspendTempDeath = false;
    this.deathElapsed = 0;
    this.deathSpeedBaseline = 0;
    this.deathSpeedDirty = false;
    this.hostileScanMs = 0;
    this.combatClearMs = 0;
    this.heldMs = 0;
    this.lastPartyMemberKilled = undefined;
    FollowerCamera.endDeathCamera();
    GameState.timeScale = 1;
  }

  /** Record which party member just died (for death-camera target). */
  static NotifyPartyMemberDeath(creature: GameObject){
    if(!creature) return;
    if(GameState.PartyManager.party.indexOf(creature as Creature) < 0) return;
    this.lastPartyMemberKilled = creature;
  }

  static GetGameOver(){
    return this.gameOver;
  }

  static SetGameOver(value: boolean){
    this.gameOver = !!value;
    this.deathSpeedDirty = true;
  }

  /**
   * Run each frame in a module, on real time: pauses, menus and conversations
   * count. If the whole party is down the game is over; if only some are, they
   * get up after 5 seconds with no enemy in sight. A TSL message box holds the
   * check, and the time it was up counts once it closes.
   */
  static TempDeathUpdate(delta: number = 0){
    if(this.gameOver) return;
    if(this.endGamePending) return;
    if(this.suspendTempDeath) return;
    if(!GameState.module?.area) return;
    const held = GameState.Mode == EngineMode.LOADING || GameState.Mode == EngineMode.MOVIE ||
      GameState.Mode == EngineMode.MINIGAME ||
      (GameState.GameKey == GameEngineType.TSL && GameState.MenuManager.activeModals.length > 0);
    if(held){
      this.heldMs += Math.max(0, delta) * 1000;
      return;
    }

    const party = GameState.PartyManager.party;
    if(!party?.length) return;

    let allDead = true;
    let anyDead = false;
    for(let i = 0; i < party.length; i++){
      const member = party[i];
      if(!member) continue;
      if(member.isDead()){
        anyDead = true;
      }else{
        allDead = false;
      }
    }

    if(allDead){
      // The party can fall mid-conversation, which would keep the camera and the world.
      if(GameState.Mode == EngineMode.DIALOG && GameState.CutsceneManager?.active){
        GameState.CutsceneManager.endConversation(true, false);
      }
      this.RunDeathSequence();
      if(GameState.Mode != EngineMode.INGAME) EngineModeController.SetEngineMode(EngineMode.INGAME);
      return;
    }

    const deltaMs = Math.max(0, delta) * 1000 + this.heldMs;
    this.heldMs = 0;

    if(anyDead){
      this.combatClearMs += deltaMs;
      this.hostileScanMs += deltaMs;

      // : every ~1s scan; if a hostile is party-visible, reset clear timer
      if(this.hostileScanMs > 1000){
        this.hostileScanMs = 0;
        if(this.hasVisibleHostileToParty()){
          this.combatClearMs = 0;
        }
      }

      if(this.combatClearMs > this.COMBAT_CLEAR_RESURRECT_MS){
        this.resurrectDeadPartyMembers();
        this.combatClearMs = 0;
      }
    }else{
      this.hostileScanMs = 0;
      this.combatClearMs = 0;
    }
  }

  /**
   * Whether an enemy (reputation 10 or less) can see a party member:
   * creature perception has a party member with SEEN bit.
   */
  static hasVisibleHostileToParty(): boolean {
    const leader = GameState.PartyManager.party[0];
    const area = GameState.module?.area;
    if(!leader || !area?.creatures?.length) return false;

    for(let i = 0; i < area.creatures.length; i++){
      const creature = area.creatures[i];
      if(!creature || creature.isDead()) continue;
      if(GameState.PartyManager.party.indexOf(creature) >= 0) continue;
      if(FactionManager.GetReputation(creature, leader) >= 11) continue;
      if(this.isPartyVisibleTo(creature)){
        return true;
      }
    }
    return false;
  }

  /** Whether this creature has seen a party member. One nearby that has noticed nobody does not count. */
  static isPartyVisibleTo(creature: Creature): boolean {
    const list = creature.perceptionList;
    if(!list?.length) return false;

    for(let i = 0; i < list.length; i++){
      const entry = list[i];
      if(!entry || !(entry.data & PerceptionMask.SEEN)) continue;
      const obj = entry.object;
      if(obj && GameState.PartyManager.party.indexOf(obj as Creature) >= 0){
        return true;
      }
    }
    return false;
  }

  /** Instant Resurrection on each dead party member; regroup if not solo. */
  static resurrectDeadPartyMembers(){
    const party = GameState.PartyManager.party;
    const leader = party[0];
    const leaderPos = leader?.position?.clone();

    for(let i = 0; i < party.length; i++){
      const member = party[i] as Creature;
      if(!member?.isDead()) continue;

      // Everyone gets up where they fell, or at the nearest free spot.
      const area = member.area || GameState.module?.area;
      const safe = new Vector3();
      if(area && findOpenWalkLocation(area, member.position, safe, { radius: 5, owner: member })){
        member.position.copy(safe);
      }

      const effect = new GameState.GameEffectFactory.EffectResurrection();
      effect.setDurationType(GameEffectDurationType.INSTANT);
      member.isRaisable = true;
      member.addEffect(effect, GameEffectDurationType.INSTANT);
    }

    // : if not solo and a member is >40 units from leader (1600 sqr), pull to formation
    if(!GameState.SOLOMODE && leaderPos && leader){
      const area = leader.area || GameState.module?.area;
      const ox = typeof leader.getXOrientation === 'function' ? leader.getXOrientation() : 0;
      const oy = typeof leader.getYOrientation === 'function' ? leader.getYOrientation() : 1;
      const yaw = -Math.atan2(ox, oy);
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const offsets = GameState.PartyManager.getFormationOffsets();

      for(let i = 1; i < party.length; i++){
        const member = party[i];
        if(!member) continue;
        if(member.position.distanceToSquared(leaderPos) <= 1600) continue;

        const offset = offsets[Math.min(i, offsets.length - 1)] || { x: 1.5 * i, y: -0.7 };
        const preferred = new Vector3(
          leaderPos.x + (offset.x * cos - offset.y * sin),
          leaderPos.y + (offset.x * sin + offset.y * cos),
          leaderPos.z
        );
        const safe = new Vector3();
        if(area && findOpenWalkLocation(area, preferred, safe, { radius: 5, owner: member as Creature })){
          member.position.copy(safe);
        }else{
          member.position.copy(preferred);
        }
      }
    }
  }

  /**
   * The party has fallen: close menus, show the death message or box, and fade out.
   */
  static RunDeathSequence(){
    if(this.gameOver) return;

    this.SetGameOver(true);
    this.deathElapsed = 0;
    this.endGamePending = false;

    GameState.MenuManager.ClearMenus();

    // — focus last temp-killed party member (fallback: party[0])
    const camTarget =
      this.lastPartyMemberKilled ||
      GameState.PartyManager.party.find((p) => p?.isDead()) ||
      GameState.PartyManager.party[0];
    FollowerCamera.beginDeathCamera(camTarget);

    // Fade to black after a long wait.
    GameState.FadeOverlayManager.FadeOut(
      GameState.FadeOverlayManager.DEATH_FADE_LENGTH,
      0, 0, 0,
      GameState.FadeOverlayManager.DEATH_FADE_WAIT
    );

    if(GameState.GameKey == GameEngineType.TSL){
      GameState.MenuManager.MenuGameOver?.openDeath();
    }else{
      this.showK1DeathMessage();
    }
  }

  /** K1's death message (42351); OK returns to the main menu. */
  static showK1DeathMessage(){
    const confirm = GameState.MenuManager.InGameConfirm;
    if(!confirm) return;

    confirm.fromStringRef(this.STRREF_DEATH_MESSAGE);
    confirm.onOk = () => {
      this.QuitToMainMenu();
    };
  }

  /**
   * Slow the world while the screen fades. When the fade ends K1 returns to the
   * main menu; TSL keeps the game over box up until the player picks.
   */
  static UpdateDeathSequence(delta: number = 0){
    if(this.endGamePending && !this.gameOver){
      this.processEndGamePending();
      return;
    }

    if(!this.gameOver) return;

    this.deathElapsed += Math.max(0, delta);

    if(this.deathSpeedDirty){
      this.deathSpeedDirty = false;
      const t = Math.max(this.deathElapsed, 0.001);
      // = -1.25 * ln(t * 0.25)
      this.deathSpeedBaseline = -1.25 * Math.log(t * 0.25);
    }

    let speed = 0.2;
    if(this.deathElapsed < 4){
      const t = Math.max(this.deathElapsed, 0.001);
      const baseline = this.deathSpeedBaseline || 1;
      speed = (-Math.log(t * 0.25) / baseline) + 0.2;
      if(!Number.isFinite(speed) || speed < 0.05) speed = 0.2;
      if(speed > 1) speed = 1;
    }
    GameState.timeScale = speed;

    const fading = GameState.FadeOverlayManager.isFading();
    if(this.endGameDelay > 0) this.endGameDelay = Math.max(0, this.endGameDelay - Math.max(0, delta));

    // K1: once the fade completes, or the script's delay runs out, return to the main menu.
    if(
      GameState.GameKey == GameEngineType.KOTOR &&
      (this.endGamePending
        ? this.endGameDelay <= 0
        : !fading && GameState.FadeOverlayManager.state == FadeOverlayState.FADED_OUT)
    ){
      GameState.timeScale = 1;
      this.SetGameOver(false);
      this.deathSpeedDirty = true;
      GameState.FadeOverlayManager.Stop();
      if(GameState.MenuManager.InGameConfirm?.isVisible()){
        GameState.MenuManager.InGameConfirm.close();
      }
      this.endGamePending = true;
    }

    if(GameState.GameKey == GameEngineType.TSL){
      GameState.MenuManager.MenuGameOver?.updateDeathButtons(delta);
    }

    if(this.endGamePending){
      this.processEndGamePending();
    }
  }

  /**
   * Any input while the game is over hurries the fade: half a second, no wait.
   */
  static HurryDeathSequence(){
    if(!this.gameOver) return;
    const fade = GameState.FadeOverlayManager;
    const total = fade.wait + fade.duration;
    const progress = total > 0 ? fade.elapsed / total : 1;
    // Already nearly done — don't restart a slow fade
    if(
      fade.state == FadeOverlayState.FADED_OUT ||
      (fade.state == FadeOverlayState.FADING_OUT && progress > 0.85)
    ){
      return;
    }
    fade.FadeOut(fade.DEATH_HURRY_FADE_LENGTH, 0, 0, 0);
  }

  /**
   * The EndGame script command: return to the main menu. When asked to, K1
   * first shows the death message for five seconds, without a fade.
   */
  static EndGame(showDeathGui: boolean = false){
    if(showDeathGui && GameState.GameKey == GameEngineType.KOTOR){
      if(!this.gameOver){
        this.SetGameOver(true);
        this.deathElapsed = 0;
        this.showK1DeathMessage();
      }
      this.endGameDelay = this.END_GAME_DELAY;
      this.endGamePending = true;
    }else if(showDeathGui){
      this.RunDeathSequence();
      // keeps endGamePending set while gameOver; drain after death UI finishes.
      this.endGamePending = true;
    }else{
      this.endGamePending = true;
    }
  }

  /**
   * The PopUpGUIPanel script command: only the death panel (0) does anything.
   */
  static PopUpGUIPanel(oPC: GameObject | undefined, guiPanel: number){
    GameState.PartyManager.LastGuiPanel = guiPanel | 0;
    if(guiPanel !== 0) return;
    this.PopUpDeathGUIPanel(oPC, true, true, 0, '');
  }

  /**
   * The PopUpDeathGUIPanel script command. Its respawn flag shows or hides
   * TSL's Last Save and Load Game;
   * K1 uses the death confirm modal (optional help text overrides TLK).
   */
  static PopUpDeathGUIPanel(
    oPC: GameObject | undefined,
    respawnButtonEnabled: boolean = true,
    waitForHelpButtonEnabled: boolean = true,
    helpStringRef: number = 0,
    helpString: string = '',
  ){
    void waitForHelpButtonEnabled; // there is no Wait For Help button
    if(!oPC) return;
    if(BitWise.InstanceOf(oPC.objectType, GameObjectType.Creature)){
      if(!(oPC as Creature).getIsPC() && GameState.PartyManager.party.indexOf(oPC as Creature) < 0){
        return;
      }
    }else{
      return;
    }

    let message = helpString?.trim() ?? '';
    if(!message && helpStringRef > 0){
      message = GameState.TLKManager.GetStringById(helpStringRef)?.Value ?? '';
    }

    if(GameState.GameKey == GameEngineType.TSL){
      if(!this.gameOver){
        this.SetGameOver(true);
        this.deathElapsed = 0;
        GameState.MenuManager.ClearMenus();
        const camTarget =
          this.lastPartyMemberKilled ||
          GameState.PartyManager.party.find((p) => p?.isDead()) ||
          GameState.PartyManager.party[0] ||
          oPC;
        FollowerCamera.beginDeathCamera(camTarget);
        GameState.FadeOverlayManager.FadeOut(
          GameState.FadeOverlayManager.DEATH_FADE_LENGTH,
          0, 0, 0,
          GameState.FadeOverlayManager.DEATH_FADE_WAIT
        );
      }
      GameState.MenuManager.MenuGameOver?.openDeath({
        respawnEnabled: respawnButtonEnabled,
        waitForHelpEnabled: waitForHelpButtonEnabled,
        message,
      });
      return;
    }

    // K1: the death message, or the script's own text.
    const confirm = GameState.MenuManager.InGameConfirm;
    if(!confirm) return;
    if(message){
      confirm.fromString(message);
      confirm.onOk = () => { this.QuitToMainMenu(); };
    }else{
      this.showK1DeathMessage();
      confirm.onOk = () => { this.QuitToMainMenu(); };
    }
    if(!this.gameOver){
      this.SetGameOver(true);
      this.deathElapsed = 0;
      GameState.FadeOverlayManager.FadeOut(
        GameState.FadeOverlayManager.DEATH_FADE_LENGTH,
        0, 0, 0,
        GameState.FadeOverlayManager.DEATH_FADE_WAIT
      );
    }
  }

  /** Input while the game is over hurries the fade. */
  static OnDeathSequenceInput(){
    if(!this.gameOver) return;
    this.HurryDeathSequence();
  }

  static processEndGamePending(){
    if(!this.endGamePending) return;
    if(this.gameOver) return;
    this.endGamePending = false;
    this.QuitToMainMenu();
  }

  /**
   * Unload the module and return to the main menu.
   */
  static QuitToMainMenu(){
    this.Reset();
    GameState.FadeOverlayManager.Stop();
    GameState.MenuManager.ClearMenus();
    ModuleLoadCoordinator.UnloadModule();
    GameState.State = EngineState.RUNNING;

    if(GameState.module){
      GameState.module.dispose();
      GameState.module = undefined;
    }
    GameState.PartyManager.ResetForNewGame();

    NWScript.Reload();
    GameState.controls?.initKeys?.();
    GameState.MenuManager.MainMenu.Start();
  }

  /** Whether there is any save to load. */
  static HasSaves(): boolean {
    return !!SaveGame.GetMostRecentSave();
  }

  static #findingLastSave: boolean = false;

  /**
   * Load the current character's most recent save. With none, or if it fails,
   * say so: another character's game is never loaded.
   */
  static async LoadMostRecentSave(): Promise<boolean> {
    if(this.#findingLastSave) return false;
    this.#findingLastSave = true;
    try{
      // Whose save it is, and its time, come from savenfo.res.
      await SaveGame.loadAllNFO();
    }finally{
      this.#findingLastSave = false;
    }
    // The player may have chosen something else meanwhile.
    if(!this.gameOver) return false;
    const save = SaveGame.GetMostRecentSave(GameState.PartyManager.GetPlayerName());
    if(!save){
      GameState.MenuManager.InGameConfirm?.fromStringRef(this.STRREF_NO_SAVE);
      return false;
    }
    const pc = GameState.PartyManager.party[0];
    if(pc) GameState.module?.notifyRespawnButtonPresser?.(pc);
    this.Reset();
    GameState.FadeOverlayManager.Stop();
    GameState.MenuManager.ClearMenus();
    if(GameState.module){
      GameState.module.dispose();
      GameState.module = undefined;
    }
    Promise.resolve(save.load()).catch((e) => {
      console.error('GameOverManager: the most recent save failed to load', e);
      GameState.MenuManager.InGameConfirm?.fromStringRef(this.STRREF_NO_SAVE);
    });
    return true;
  }

  /** Open the load screen from the game over box. */
  static OpenLoadGameFromDeath(){
    this.gameOver = false;
    this.suspendTempDeath = true;
    GameState.timeScale = 1;
    GameState.FadeOverlayManager.Stop();
    GameState.MenuManager.MenuGameOver?.close();
    GameState.MenuManager.MenuSaveLoad.mode = MenuSaveLoadMode.LOADGAME;
    GameState.MenuManager.MenuSaveLoad.open();
  }

  /** Call when leaving load-from-death without loading (e.g. back to death). */
  static ResumeTempDeathChecks(){
    this.suspendTempDeath = false;
  }

}
