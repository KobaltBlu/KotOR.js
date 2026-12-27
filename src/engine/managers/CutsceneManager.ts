import { isMultiplayerGuest, isTalkShared, shareBark } from "@engine/multiplayer/multiplayerRole";
import { heroWhoStarted, leaveHeroPlace, listenAsOwner, listenForHero, privateOwnerOf, takeHeroPlace } from "@engine/multiplayer/hero/heroTalk";
import { storyParty } from "@engine/multiplayer/hero/storyParty";
import { TalkMove } from "@engine/multiplayer/shared/ConversationSeat";
import type { OdysseyFace3 } from "@engine/render/odyssey/OdysseyFace3";
import { Camera, PerspectiveCamera } from "@gpu/scene/Camera";
import { isWorldDialogStuntAnimation } from "@engine/module/animation/worldSpaceDialogAnimation";
import { AuroraAnimationFlag } from "@core/enums/animation/AuroraAnimationFlag";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { DLGObject } from "@engine/dialog/DLGObject";
import { DLGNode } from "@engine/dialog/DLGNode";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { ConversationState } from "@core/enums/dialog/ConversationState";
import { GameState } from "@engine/runtime/GameState";
import { DLGConversationType } from "@core/enums/dialog/DLGConversationType";
import { DLGCameraAngle } from "@core/enums/dialog/DLGCameraAngle";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { AILevel } from "@core/enums/module/AILevel";
import { AudioLoader } from "@engine/audio/AudioLoader";
import { AudioEngine } from "@engine/audio/AudioEngine";
import { CutsceneMode } from "@core/enums/dialog/CutsceneMode";
import { SoundMode } from "@core/enums/audio/SoundMode";
import { pushDialogSnapshotToDebugger } from "@engine/debug/inspect/dialogSnapshot";
import { Quaternion, Vector3 } from "@math";
import { CameraMode } from "@core/enums/dialog/CameraMode";
import { ICameraState } from "@engine/interface/dialog/ICameraState";
import { AudioEmitter } from "@engine/audio/AudioEmitter";
import { ICameraParticipant } from "@engine/interface/dialog/ICameraParticipant";
import {
  computeDialogCameraShot,
  dlgAngleToShotType,
  DIALOG_CAMERA_FOV,
  ANIMATED_CAMERA_NEAR,
  ANIMATED_CAMERA_FAR,
  getCameraAnimationName,
  isLoopingDialogStuntAnimation,
  createDialogPseudoRandomState,
  resolveEntryCameraAngle,
  resolveReplyCameraAngle,
  lookupDialogCloseUpExtra,
  resolveAspyrAppearanceCameraOverrides,
  isDialogGameModded,
  isAspyrCarthDialogCameraHack,
  applyAspyrPlaceableCameraHack,
  type DialogPseudoRandomState,
} from "@engine/managers/cutscene/dialogCamera";
import {
  advanceAlienVOTake,
  createDialogAlienVOPrngState,
  type DialogAlienVOPrngState,
} from "@engine/managers/cutscene/dialogAlienVo";
import {
  auroraCameraLookOrientation,
} from "@engine/render/auroraCameraOrientation";
import { ConfigClient } from "@core/filesystem/ConfigClient";
import { Mouse } from "@engine/controls/Mouse";

import { isCreature } from "@engine/module/guards/isCreature";
import { isGameObject } from "@engine/module/guards/isGameObject";
import {
  isAnimation2DAFlagSet,
  isDialogAnimation,
} from "@engine/module/animation/animation2daFlag";
import { EngineModeController } from '@engine/runtime/EngineModeController';
import { bagOf, openBag, withBag } from "@engine/multiplayer/bags/guestBags";
import type { Bag } from "@engine/multiplayer/bags/guestBags";
import { rememberGlobals, withTalk } from "@engine/multiplayer/private-talks/privateTalk";

/** SendDialogEntryNode AnimList retry window (0x5dc = 1500ms). */
export const DIALOG_PARTICIPANT_RETRY_MS = 0x5dc;

export interface DialogParticipantReadyActor {
  participant: string;
  gameObject?: { model?: unknown } | undefined;
  animations?: unknown[] | undefined;
}

export interface DialogParticipantReadyAnim {
  participant: string;
  animation: number;
}

export class CutsceneManager {

  static active: boolean = false;
  /**
   * Client allow-dialog-send gate. Cleared for the whole module load so
   * ActionStartConversation can mark dialog active while queuing the first
   * entry until post-load reveal re-enables send (hold release then runs).
   */
  static dialogSendAllowed: boolean = true;
  /**
   * Bark deferred while dialogSendAllowed is false (same load gate as entries).
   */
  static pendingBarkWhileSendBlocked: boolean = false;
  /**
   * SendDialogEntryNode — ms remaining while required
   * AnimList participants are missing before HandleDialogEntry proceeds.
   */
  static participantRetryRemainingMs = 0;
  /** Entry deferred until participants bind (or retry window expires). */
  static pendingParticipantEntry: DLGNode | undefined = undefined;
  static participantRebindInFlight = false;
  /**
   * Incremented each time startConversation commits (including bark one-liners
   * that end immediately). ActionDialogObject uses this so OnDialog →
   * BeginConversation bark is not double-started on fallthrough.
   */
  static conversationEpoch: number = 0;
  /** Set when a guest started the conversation: what it gives goes into their bag. */
  static bag: Bag | undefined;
  /** Set when a guest started a conversation everyone shares: what it costs and gives is theirs. */
  static payer: Bag | undefined;
  /** pseudo-random camera angle state. */
  static dialogCameraPrng: DialogPseudoRandomState | undefined;
  /** TSL alien VO take PRNG (InitializePseudoRandomAlienVOVariation). */
  static dialogAlienVOPrng: DialogAlienVOPrngState | undefined;
  /** When true, conversation is private (scripted bPrivateConversation). */
  static privateConversation: boolean = false;
  /** True while OnDialog runs for a conversation that is to be private. */
  static startsPrivately: boolean = false;
  /** Multiplayer: the player whose private conversation this is. The others only watch. */
  static privateOwner: Creature | undefined;
  /** Undoes what a private conversation set for its owner alone. */
  static undoPrivate: (() => void) | undefined;

  /** Whoever has the player's part in the conversation. */
  static get playerInTalk(): Creature {
    return this.privateOwner ?? GameState.PartyManager.party[0];
  }

  /**
   * dialog_non_dependant_list — participant names that may be
   * absent without blocking dialog entry send (ActionStartConversation ignore args).
   */
  static dialogNonDependantNames: Set<string> = new Set();
  static cutsceneMode: CutsceneMode = CutsceneMode.DIALOG;

  static conversation_name: string;
  static dialog: DLGObject;
  static startingEntry: DLGNode;
  static currentEntry: DLGNode;
  static currentReplies: DLGNode[] = [];

  static lastSpokenString: string = '';
  /** Last shown entry retained after showReplies clears currentEntry (debugger). */
  static lastDialogEntry: DLGNode | undefined;

  static listener: GameObject;
  static owner: GameObject;

  static ended: boolean;
  static state: ConversationState;
  static unequipHeadItem: boolean;
  static unequipItems: boolean;
  /**
   * Creatures that had dialog UnequipItems/UnequipHItem applied — restored via
   * ShowEquippedItems-equivalent at conversation end (SetDialogDelay).
   */
  static dialogUnequippedCreatures: Creature[] = [];
  /**
   * K2 SetKeepStealthInDialog — when true, skip UnstealthParty on dialog start
   * (GUIInGame check in LoadDialog).
   */
  static keepStealthInDialog: boolean = false;
  static isListening: boolean;
  /**
   * Computer conversations: the live-feed panel replaces the computer panel
   * after an angle-6 entry or chosen reply; the next other entry brings the
   * computer panel back.
   */
  static computerCameraPanel: boolean = false;
  /**
   * Ignore PC reply clicks until the mouse button is released.
   * Prevents DialogSkip / entry-advance click-through from selecting the first
   * reply the moment SendDialogReplies shows the list (k_hcar E9 etc.).
   */
  static replySelectLocked: boolean = false;

  static audioEmitter: AudioEmitter;

  /**
   * PauseConversation blocks advancing to the
   * next entry/reply (SendDialogEntry) while the current entry's
   * WaitFlags / VO / camera keep ticking.
   */
  static paused: boolean = false;
  /**
   * deferred SendDialogEntry / SendDialogReplies while
   * paused (flushed by update when pause clears, not by Resume itself).
   */
  static pendingAdvance: boolean = false;
  /**
   * when pendingAdvance and this is set, flush shows that
   * entry; when pendingAdvance and this is undefined, flush shows replies
   * (0xFFFFFFFF sentinel).
   */
  static pendingEntry: DLGNode | undefined = undefined;
  /**
   * Actors that received dialog AnimList / default talk/listen this entry
   * polled for WAIT_ANIM (IsAnimationPlayingInDialog).
   */
  static dialogAnimParticipants: GameObject[] = [];
  /** TSL ActionStartConversation nBarkX/nBarkY (−1 = default layout). */
  static barkScreenX: number = -1;
  static barkScreenY: number = -1;
  /**
   * The party member who led the party when they started a conversation with
   * a non-PartyInteract object and the PC took the lead for it. They become
   * party leader again when the conversation ends, unless the dialog calls
   * CancelPostDialogCharacterSwitch.
   */
  static postDialogLeader: GameObject | undefined = undefined;
  /**
   * When a non-PC party leader starts a conversation: fade out, wait for
   * global fade to clear, swap the PC into the leader slot/position, then
   * StartDialog. Fade-in is holdWorldFadeInForDialog.
   */
  static pendingPartyDialogSwitch: {
    dialog: DLGObject;
    owner: GameObject;
    listener: GameObject;
    privateConversation: boolean;
    ignoreObjectNames: string[];
    barkScreenX: number;
    barkScreenY: number;
    bag?: Bag;
  } | undefined = undefined;
  static readonly #tmpCamDir = new Vector3();
  static readonly #tmpCamQuat = new Quaternion();

  static cameraState: ICameraState = {
    mode: CameraMode.DIALOG,
    cameraAngle: DLGCameraAngle.ANGLE_SPEAKER,
    cameraID: -1,
    cameraAnimation: -1,
    currentCameraAnimation: undefined,
    currentCameraAnimationElapsed: 0,
    listener: {} as ICameraParticipant,
    speaker: {} as ICameraParticipant,
  }

  static getCurrentListener(): GameObject {
    if (this.currentEntry) {
      return this.currentEntry.listener;
    }
    return this.listener;
  }

  static getCurrentOwner(): GameObject {
    if (this.currentEntry) {
      return this.currentEntry.owner;
    }
    return this.owner;
  }

  static setDialogNonDependantNames(names: string[] = []){
    this.dialogNonDependantNames.clear();
    for(let i = 0; i < names.length; i++){
      const n = names[i]?.trim();
      if(n) this.dialogNonDependantNames.add(n.toLocaleLowerCase());
    }
  }

  /**
   * Hand the lead to the PC for a conversation started by the current
   * (non-PC) party leader, remembering that leader for endConversation.
   */
  static makePlayerLeaderForDialog() {
    const party = GameState.PartyManager;
    const initiator = party.party[0];
    party.MakePlayerLeader();
    party.syncPlayerToActivePartyPC?.();
    if(initiator && party.party[0] !== initiator){
      this.postDialogLeader = initiator;
    }
  }

  /** NWScript CancelPostDialogCharacterSwitch (757). */
  static cancelPostDialogCharacterSwitch() {
    this.postDialogLeader = undefined;
  }

  /**
   * Cycle the party lead until the member who started the conversation leads
   * again. Nothing happens if they have left the party.
   */
  static restorePostDialogLeader() {
    const initiator = this.postDialogLeader;
    this.postDialogLeader = undefined;
    const party = GameState.PartyManager;
    if(!initiator || party.party.indexOf(initiator as any) < 0){ return; }
    for(let i = 0; i < party.party.length && party.party[0] !== initiator; i++){
      party.ShiftLeader();
    }
  }

  /**
   * True when a controlled CNPC is the conversation listener and the real PC
   * is not already party leader — CNPC→PC dialog leader swap gate.
   * Only swaps when the dialog initiator is a controlled non-PC; our
   * click-talk path uses that CNPC as listener. Scripted StartConversation
   * with the PC as listener must not swap (e.g. Zelka ActionStartConversation).
   */
  static needsPartyDialogLeaderSwitch(
    owner: GameObject | undefined,
    listener: GameObject | undefined,
  ): boolean {
    let resolvedOwner = owner;
    let resolvedListener = listener ?? GameState.PartyManager?.party?.[0];
    if(resolvedOwner?.isPlayer && resolvedListener && !resolvedListener.isPlayer){
      const tmp = resolvedOwner;
      resolvedOwner = resolvedListener;
      resolvedListener = tmp;
    }
    // CNPC only — real PC listener (isPM) must not trigger the swap.
    if(!resolvedListener?.isPM || resolvedListener.isPlayer){ return false; }
    const player = GameState.PartyManager?.Player;
    if(player && resolvedListener === player){ return false; }
    if(GameState.PartyManager?.IsPlayerPartyLeader?.()){ return false; }
    // : only when the converse-with object has PartyInteract == 0.
    const target = resolvedOwner as { partyInteract?: number | boolean } | undefined;
    if(target && !!target.partyInteract){ return false; }
    return true;
  }

  /**
   * Resume startConversation after the party-dialog switch fade-out completes.
   * Call from UpdateIngame (still INGAME while fading — CutsceneManager.update is DIALOG-only).
   */
  static tickPendingPartyDialogSwitch() {
    const pending = this.pendingPartyDialogSwitch;
    if(!pending){ return; }
    if(GameState.FadeOverlayManager?.isFading?.()){ return; }
    this.pendingPartyDialogSwitch = undefined;
    this.makePlayerLeaderForDialog();
    const listener =
      GameState.PartyManager.getActivePlayer?.()
      ?? GameState.PartyManager.party[0]
      ?? pending.listener;
    withBag(pending.bag, () => this.startConversation(
      pending.dialog,
      pending.owner,
      listener,
      pending.privateConversation,
      pending.ignoreObjectNames,
      pending.barkScreenX,
      pending.barkScreenY,
    ));
  }

  /** IsOnDialogNonDependantList (case-insensitive). */
  static isDialogNonDependant(participant: string): boolean {
    if(!participant) return false;
    return this.dialogNonDependantNames.has(participant.toLocaleLowerCase());
  }

  /**
   * Speaker / listener (or current entry pair) for private-conversation gating.
   * Non-participants keep AI locomotion and are not forced into dialog facing.
   */
  static isDialogParticipant(obj: GameObject | undefined): boolean {
    if(!obj) return false;
    if(obj === this.owner || obj === this.listener) return true;
    if(this.currentEntry){
      if(obj === this.currentEntry.speaker || obj === this.currentEntry.listener) return true;
    }
    return false;
  }

  /**
   * Pause conversation and set dialog-stop activity bit.
   */
  static pauseConversation() {
    if(!this.active || !this.dialog) return;
    this.paused = true;
    const owner = this.getCurrentOwner();
    if(isCreature(owner)){
      (owner as Creature).setActivity(4, true, 0);
    }
  }

  /**
   * Resume conversation: clear pause, ActivityManager(2),
   * clear dialog-stop bit, clear stealth bit. Deferred advance is flushed by
   * update (UpdateDialog), not here.
   */
  static resumeConversation() {
    if(!this.dialog) return;
    this.paused = false;
    const owner = this.getCurrentOwner();
    if(isCreature(owner)){
      const creature = owner as Creature;
      creature.activityManager(2);
      creature.setActivity(4, false, 0);
      creature.setActivity(1, false, 0);
    }
  }

  /** Clear / pending state. */
  static clearPendingDialog() {
    this.pendingAdvance = false;
    this.pendingEntry = undefined;
  }

  /** Clear SendDialogEntryNode participant-retry window. */
  static clearParticipantRetry() {
    this.pendingParticipantEntry = undefined;
    this.participantRetryRemainingMs = 0;
    this.participantRebindInFlight = false;
  }

  /**
   * Drop leftover conversation flags on module unload without running end scripts.
   * Prevents a prior dialog's active flag from poisoning the next load reveal.
   * Also disables dialog send until post-load reveal re-enables it.
   */
  static clearOnModuleUnload() {
    this.active = false;
    this.paused = false;
    this.replySelectLocked = false;
    this.pendingPartyDialogSwitch = undefined;
    this.postDialogLeader = undefined;
    this.pendingBarkWhileSendBlocked = false;
    this.dialogSendAllowed = false;
    this.clearPendingDialog();
    this.clearParticipantRetry();
    this.dialogAnimParticipants = [];
    this.dialogNonDependantNames.clear();
    this.dialog = undefined as any;
    this.owner = undefined as any;
    this.listener = undefined as any;
    this.startingEntry = undefined as any;
    this.currentEntry = undefined as any;
    this.currentReplies = [];
    this.lastDialogEntry = undefined;
    this.ended = true;
    this.state = ConversationState.INVALID;
    this.conversation_name = undefined as any;
  }

  /**
   * Re-enable dialog entry send after post-load hold/fade decision, then flush
   * any entry (or bark) queued while the load gate was closed.
   */
  static enableDialogSendAndFlush() {
    this.dialogSendAllowed = true;
    if(this.pendingBarkWhileSendBlocked){
      const entry = this.pendingEntry ?? this.startingEntry;
      this.pendingBarkWhileSendBlocked = false;
      this.clearPendingDialog();
      if(entry){
        this.playBarkEntry(entry);
      }
      return;
    }
    this.flushPendingDialog();
  }

  /** One-line bark display + end (used by startConversation and deferred load flush). */
  static playBarkEntry(entry: DLGNode) {
    this.cutsceneMode = CutsceneMode.BARK;
    entry.initProperties();
    shareBark(entry, this.barkScreenX, this.barkScreenY);
    GameState.MenuManager.InGameBark.bark(entry, this.barkScreenX, this.barkScreenY);
    entry.runScripts();
    const reply = this.dialog?.getReplyByIndex(entry.replies[0]?.index);
    if(reply){
      reply.runScripts();
    }
    this.endConversation();
  }

  /**
   * Resolve AnimList / StuntList participant for readiness checks.
   * PLAYER / OWNER mirror SendDialogEntryNode name compares.
   */
  static resolveDialogParticipantObject(participant: string): GameObject | undefined {
    const key = (participant || '').toLocaleLowerCase();
    if(!key){ return undefined; }
    if(key === 'player'){
      return this.playerInTalk;
    }
    if(key === 'owner'){
      return this.owner || this.dialog?.owner;
    }
    if(key === 'npc1'){
      return storyParty()[1];
    }
    if(key === 'npc2'){
      return storyParty()[2];
    }
    return GameState.GameObjectManager.GetObjectByTag(participant);
  }

  /**
   * True when a required AnimList participant is bound for cutscene playback.
   * NonDependant names are ignored (may be absent).
   */
  static isRequiredDialogParticipantReady(
    anim: DialogParticipantReadyAnim,
    options: {
      isNonDependant: (name: string) => boolean;
      stuntActor?: DialogParticipantReadyActor;
      /** Live object from GetObjectByTag / PLAYER / OWNER when not a stunt actor. */
      liveObject?: { model?: unknown } | undefined;
    }
  ): boolean {
    const name = (anim.participant || '').trim();
    if(!name){ return true; }
    if(options.isNonDependant(name)){ return true; }

    if(options.stuntActor){
      const obj = options.stuntActor.gameObject;
      if(!obj){ return false; }
      // CUT stunt anims need both the creature mesh and stunt animation list.
      if(!obj.model){ return false; }
      if(!options.stuntActor.animations?.length){ return false; }
      return true;
    }

    if(!options.liveObject){ return false; }
    // Non-stunt AnimList still needs a model for dialogPlayAnimation.
    if(options.liveObject.model === undefined || options.liveObject.model === null){
      return false;
    }
    return true;
  }

  static areRequiredDialogParticipantsReady(
    animations: DialogParticipantReadyAnim[],
    options: {
      isNonDependant: (name: string) => boolean;
      getStuntActor: (name: string) => DialogParticipantReadyActor | undefined;
      getLiveObject: (name: string) => { model?: unknown } | undefined;
    }
  ): boolean {
    for(let i = 0; i < animations.length; i++){
      const anim = animations[i];
      const key = (anim.participant || '').toLocaleLowerCase();
      const ready = this.isRequiredDialogParticipantReady(anim, {
        isNonDependant: options.isNonDependant,
        stuntActor: options.getStuntActor(key),
        liveObject: options.getLiveObject(anim.participant),
      });
      if(!ready){ return false; }
    }
    return true;
  }

  /**
   * SendDialogEntryNode required-participant gate.
   * StuntList actors need gameObject + model + CUT animations.
   */
  static areRequiredEntryParticipantsReady(entry: DLGNode): boolean {
    if(!entry?.animations?.length){ return true; }
    return this.areRequiredDialogParticipantsReady(entry.animations, {
      isNonDependant: (name) => this.isDialogNonDependant(name),
      getStuntActor: (name) => this.dialog?.stuntActors?.get(name.toLocaleLowerCase()),
      getLiveObject: (name) => this.resolveDialogParticipantObject(name),
    });
  }

  /** Async rebind for SpawnAvailableNPC races during the retry window. */
  static async rebindMissingStuntActors() {
    if(!this.dialog || this.participantRebindInFlight){ return; }
    this.participantRebindInFlight = true;
    try{
      await this.dialog.reloadMissingStuntActors();
    }finally{
      this.participantRebindInFlight = false;
    }
  }

  /**
   * SendDialogEntryNode: defer HandleDialogEntry while required
   * participants are missing; arm 1500ms retry, then proceed anyway.
   * @returns true when the entry may begin now
   */
  static tryBeginEntryParticipants(entry: DLGNode, forceAfterTimeout = false): boolean {
    if(forceAfterTimeout || this.areRequiredEntryParticipantsReady(entry)){
      this.clearParticipantRetry();
      return true;
    }
    if(!this.pendingParticipantEntry){
      this.participantRetryRemainingMs = DIALOG_PARTICIPANT_RETRY_MS;
    }
    this.pendingParticipantEntry = entry;
    void this.rebindMissingStuntActors();
    return false;
  }

  /**
   * Poll deferred entry until participants ready or 1500ms elapses.
   */
  static tickParticipantRetry(delta: number = 0) {
    const entry = this.pendingParticipantEntry;
    if(!entry || !this.dialog){ return; }

    if(this.areRequiredEntryParticipantsReady(entry)){
      this.clearParticipantRetry();
      this.showEntry(entry);
      return;
    }

    void this.rebindMissingStuntActors();

    this.participantRetryRemainingMs -= Math.max(0, delta) * 1000;
    if(this.participantRetryRemainingMs <= 0){
      this.clearParticipantRetry();
      this.showEntry(entry, true);
    }
  }

  /**
   * UpdateDialog pending flush: when !paused and set,
   * == 0xFFFFFFFF → SendDialogReplies, else SendDialogEntry.
   * Also blocked while dialogSendAllowed is false (module-load gate).
   */
  static flushPendingDialog() {
    if(this.paused || !this.dialogSendAllowed || !this.pendingAdvance) return;
    const stashedEntry = this.pendingEntry;
    this.clearPendingDialog();
    if(stashedEntry){
      this.showEntry(stashedEntry);
      return;
    }
    if(this.currentEntry && !this.currentEntry.repliesShown){
      this.currentEntry.repliesShown = true;
      this.showReplies(this.currentEntry);
    }
  }

  /**
   * Cancel path movers and zero cam-relative WASD/stick state on the active party.
   * Dialog mode still ticks creatures; sticky axes otherwise keep the PC coasting.
   */
  static stopPartyLocomotionForDialog() {
    const party = GameState.PartyManager?.party;
    if(!party?.length) return;
    for(let i = 0; i < party.length; i++){
      const member = party[i];
      if(!isCreature(member) || member.destroyed) continue;
      const creature = member as Creature;
      creature.cancelLocomotionActions();
      creature.clearLocomotionState(true);
      // Clear sticky use clips (e.g. unlockdr) left by ActionUnlockObject —
      // clearLocomotionAnimation only demotes walk/run.
      const anim = creature.animationState?.index ?? creature.animState;
      if(
        anim === ModuleCreatureAnimState.UNLOCK_DOOR ||
        anim === ModuleCreatureAnimState.UNLOCK_DOOR2 ||
        anim === ModuleCreatureAnimState.UNLOCK_CONTAINER ||
        anim === ModuleCreatureAnimState.UNLOCK_CONTAINER2
      ){
        creature.setAnimationState(ModuleCreatureAnimState.IDLE);
      }
    }
  }

  /** Multiplayer guest: gets ready to show a conversation the host is running. */
  static beginFollowing(dialog: DLGObject, owner: GameObject, listener: GameObject, privateOwner?: Creature) {
    this.privateOwner = privateOwner;
    this.active = true;
    this.conversationEpoch++;
    this.owner = dialog.owner = owner;
    this.listener = dialog.listener = listener;
    this.dialog = dialog;
    this.conversation_name = dialog.resref;
    this.unequipHeadItem = !!dialog.unequipHeadItem;
    this.unequipItems = !!dialog.unequipItems;
    this.dialogCameraPrng = createDialogPseudoRandomState(dialog.resref);
    this.dialogAlienVOPrng = createDialogAlienVOPrngState(dialog.resref);
    this.cameraState.currentCameraAnimation = undefined;
    this.paused = false;
    this.ended = false;
    this.clearPendingDialog();
    this.dialogAnimParticipants = [];
    this.dialogUnequippedCreatures = [];
    this.currentEntry = undefined;
    this.currentReplies = [];
    this.replySelectLocked = false;
    this.isListening = true;
    AudioEngine.GetAudioEngine().startDuckingMusicAndAmbientSounds();
  }

  static startConversation(
    dialog: DLGObject,
    owner: GameObject,
    listener: GameObject = GameState.PartyManager.party[0],
    privateConversation: boolean = false,
    ignoreObjectNames: string[] = [],
    barkScreenX: number = -1,
    barkScreenY: number = -1,
  ) {
    const isPrivate = !!privateConversation || this.startsPrivately;
    const privateOwner = isPrivate ? privateOwnerOf(listener, owner) : undefined;
    listener = privateOwner ? listenAsOwner(listener, privateOwner) : listenForHero(listener);
    // Party-leader dialog: StartGlobalFade(0, 0, 0.75) then wait while
    // IsGlobalFading before position-swap + ChangeCharacter + StartDialog.
    if(!privateOwner && this.needsPartyDialogLeaderSwitch(owner, listener)){
      this.pendingPartyDialogSwitch = {
        dialog,
        owner,
        listener: listener ?? GameState.PartyManager.party[0],
        privateConversation: isPrivate,
        ignoreObjectNames: ignoreObjectNames || [],
        bag: openBag(),
        barkScreenX: typeof barkScreenX === 'number' ? barkScreenX : -1,
        barkScreenY: typeof barkScreenY === 'number' ? barkScreenY : -1,
      };
      GameState.holdWorldFadeInForDialog = true;
      GameState.FadeOverlayManager.FadeOut(
        GameState.FadeOverlayManager.PARTY_DIALOG_SWITCH_FADE_OUT_LENGTH,
        0, 0, 0, 0
      );
      return;
    }
    this.pendingPartyDialogSwitch = undefined;
    this.bag = privateOwner ? bagOf(privateOwner) : openBag();
    this.privateOwner = privateOwner;
    this.payer = privateOwner ? undefined : bagOf(heroWhoStarted()) ?? openBag();
    this.undoPrivate = privateOwner && rememberGlobals(privateOwner);

    this.active = true;
    this.conversationEpoch++;
    this.privateConversation = isPrivate;
    this.setDialogNonDependantNames(ignoreObjectNames);
    this.barkScreenX = typeof barkScreenX === 'number' ? barkScreenX : -1;
    this.barkScreenY = typeof barkScreenY === 'number' ? barkScreenY : -1;
    this.cameraState.currentCameraAnimation = undefined;
    this.dialogCameraPrng = createDialogPseudoRandomState(dialog?.resref || '');
    this.dialogAlienVOPrng = createDialogAlienVOPrngState(dialog?.resref || '');
    this.owner = owner;
    this.listener = listener;
    this.paused = false;
    this.clearPendingDialog();
    this.dialogAnimParticipants = [];
    this.ended = false;
    // ActionStartConversation — promote VERY_LOW participants to LOW
    for(const participant of [owner, listener]){
      if(participant && participant.aiLevel === AILevel.VERY_LOW){
        GameState.module?.aiScheduler.setAILevel(participant, AILevel.LOW);
      }
    }
    this.currentEntry = null;
    this.state = ConversationState.INVALID;
    if (owner.isPlayer && !listener.isPlayer) {
      this.listener = owner;
      this.owner = listener;
    }
    // Rebind orphaned/dead PartyManager.Player used as listener (GetFirstPC desync).
    this.rebindStaleDialogListener();
    this.unequipHeadItem = false;
    this.unequipItems = false;
    this.dialogUnequippedCreatures = [];
    this.isListening = true;
    this.startingEntry = null;
    this.currentEntry = null;
    this.currentReplies = [];
    this.replySelectLocked = false;
    this.lastSpokenString = '';
    this.lastDialogEntry = undefined;
    this.ended = false;

    if (!dialog) {
      dialog = this.owner.getConversation();
    }

    if (!(dialog instanceof DLGObject)) {
      this.endConversation();
    }

    this.conversation_name = dialog.resref;
    this.unequipHeadItem = !!dialog.unequipHeadItem;
    this.unequipItems = !!dialog.unequipItems;
    // overlay stop when leaving dialog (SetOverlayAnimation arg3=0).
    // LoadDialog: non-computer convos UnstealthParty unless keepStealthInDialog.
    if(dialog.getConversationType() != DLGConversationType.COMPUTER && !this.keepStealthInDialog){
      this.unstealthPartyForDialog();
    }
    // K2 ctor → StartDuckingMusicAndAmbientSounds (sound+0 = 0.2).
    // AudioEngine no-ops on K1 (no duck API). Miles volume_levels ↔ GainNode linear.
    // SendDialogEntry: if GetSoundMode!=0 → SetSoundMode(0) so VO is audible.
    const audio = AudioEngine.GetAudioEngine();
    if(AudioEngine.GetSoundMode() !== SoundMode.POP){
      AudioEngine.SetSoundMode(SoundMode.POP, 0);
    }
    AudioEngine.ensureGameBusesAudible();
    audio.startDuckingMusicAndAmbientSounds();
    this.dialog = dialog;
    this.dialog.owner = this.owner;
    this.dialog.listener = this.listener;

    //todo trigger updateTextPosition
    this.isListening = true;
    if(this.dialog.getConversationType() == DLGConversationType.COMPUTER){
      (GameState.MenuManager.InGameComputer as { updateTextPosition?: (force?: boolean) => void })
        .updateTextPosition?.(true);
    }else{
      GameState.MenuManager.InGameDialog.updateTextPosition?.(true);
    }
    this.startingEntry = this.getNextEntry(this.dialog.startingList);
    if(!this.startingEntry){
      console.warn('CutsceneManager.startConversation: No starting entry found');
      this.endConversation();
      return;
    }

    //bark entry — no AmbientTrack load (async race with immediate endConversation).
    const isBarkDialog = this.startingEntry.isBarkDialog();
    if (isBarkDialog) {
      // Module-load gate: keep dialog active and defer bark until reveal.
      if(!this.dialogSendAllowed){
        this.pendingAdvance = true;
        this.pendingEntry = this.startingEntry;
        this.pendingBarkWhileSendBlocked = true;
        return;
      }
      this.playBarkEntry(this.startingEntry);
      return;
    }

    takeHeroPlace();
    // Stop party locomotion before DIALOG mode. Cam-relative axes/velocity stay
    // sticky after key-map switch, and module still ticks during dialog.
    this.stopPartyLocomotionForDialog();

    EngineModeController.SetEngineMode(EngineMode.DIALOG);

    //normal dialog entry
    this.cutsceneMode = (this.dialog.isAnimatedCutscene) ? CutsceneMode.ANIMATED : CutsceneMode.DIALOG;

    // Safety net: primary CNPC→PC swap + fade runs before active (pendingPartyDialogSwitch).
    // Same gate as needsPartyDialogLeaderSwitch — CNPC listener only, not PC.
    const listenerIsCNPC =
      !!this.listener?.isPM &&
      !this.listener.isPlayer &&
      this.listener !== GameState.PartyManager?.Player;
    if(listenerIsCNPC && !this.privateOwner && !GameState.PartyManager.IsPlayerPartyLeader()){
      const speakTarget = this.owner as { partyInteract?: number | boolean };
      if(!speakTarget?.partyInteract){
        this.makePlayerLeaderForDialog();
        this.listener = this.dialog.listener =
          GameState.PartyManager.getActivePlayer?.()
          || GameState.PartyManager.party[0];
      }
    }

    if(this.dialog.getConversationType() != DLGConversationType.COMPUTER){
      GameState.MenuManager.InGameDialog.canLetterbox = true;
    }

    console.log(`CutsceneManager.startConversation: ${this.dialog.getConversationType() ? 'Computer' : 'Conversation'}`);

    const started = this.dialog;
    Promise.all([
      started.loadStuntCamera(),
      started.loadStuntActors(),
      started.loadBackgroundMusic()
    ]).then(() => {
      // The conversation was ended (or another one started) while it loaded.
      if(this.dialog !== started) return;
      // Apply root UnequipItems/UnequipHItem outside the stunt-actor path too
      this.applyDialogUnequipFlags();
      switch (this.dialog.getConversationType()) {
        case DLGConversationType.COMPUTER:
          console.log('CutsceneManager.startConversation: Computer');
          GameState.MenuManager.InGameComputer.setType(this.dialog.computerType ?? 0);
          GameState.MenuManager.InGameComputer.open();
          break;
        default:
          console.log('CutsceneManager.startConversation: Conversation');
          GameState.MenuManager.InGameDialog.open();
          break;
      }
      this.showEntry(this.startingEntry);
    });
  }

  /**
   * UnstealthParty when entering a cinematic conversation.
   */
  static unstealthPartyForDialog(){
    const party = GameState.PartyManager?.party;
    if(!party?.length) return;
    for(let i = 0; i < party.length; i++){
      const member = party[i];
      if(isCreature(member) && member.stealthMode){
        (member as Creature).setStealthMode(false);
      }
    }
  }

  /**
   * Apply root UnequipItems / UnequipHItem to dialog participants (party leader
   * + owner/listener creatures) when not already handled via stunt actors.
   */
  static applyDialogUnequipFlags(){
    if(!this.dialog || (!this.unequipItems && !this.unequipHeadItem)){
      return;
    }
    const seen = new Set<Creature>();
    const tryUnequip = (obj: GameObject | undefined) => {
      if(!isCreature(obj)) return;
      const creature = obj as Creature;
      if(seen.has(creature)) return;
      seen.add(creature);
      this.hideEquippedItemsForDialog(creature);
    };
    tryUnequip(GameState.PartyManager?.party?.[0]);
    tryUnequip(this.owner);
    tryUnequip(this.listener);
    if(this.dialog.stuntActors){
      for(const actor of this.dialog.stuntActors.values()){
        tryUnequip(actor.gameObject);
      }
    }
  }

  /**
   * Stash + unequip for dialog (HideEquippedItems). Tracks creatures for
   * restore at endConversation.
   */
  static hideEquippedItemsForDialog(creature: Creature){
    if(!creature || (!this.unequipItems && !this.unequipHeadItem)) return;
    if(typeof creature.hideEquippedItemsForDialog === 'function'){
      creature.hideEquippedItemsForDialog(this.unequipItems, this.unequipHeadItem);
      if(this.dialogUnequippedCreatures.indexOf(creature) < 0){
        this.dialogUnequippedCreatures.push(creature);
      }
    }else{
      if(this.unequipItems) creature.UnequipItems();
      if(this.unequipHeadItem) creature.UnequipHeadItem();
    }
  }

  /**
   * Restore equipment after dialog (ShowEquippedItems via SetDialogDelay).
   */
  static showEquippedItemsAfterDialog(){
    for(let i = 0; i < this.dialogUnequippedCreatures.length; i++){
      const creature = this.dialogUnequippedCreatures[i];
      if(creature && typeof creature.showEquippedItemsAfterDialog === 'function'){
        creature.showEquippedItemsAfterDialog();
      }
    }
    this.dialogUnequippedCreatures = [];
  }

  /**
   * Get the next entry
   * @param entryLinks - The entry links
   * @returns The next entry
   */
  static getNextEntry(entryLinks: DLGNode[] = []/*, callback?: Function*/): DLGNode {
    if (!entryLinks.length) { return; }
    this.isListening = true;
    if(this.dialog.getConversationType() == DLGConversationType.COMPUTER){
      (GameState.MenuManager.InGameComputer as { updateTextPosition?: (force?: boolean) => void })
        .updateTextPosition?.(true);
    }else{
      GameState.MenuManager.InGameDialog.updateTextPosition();
    }
    const entryIndex = this.dialog.getNextEntryIndex(entryLinks);
    return this.dialog.getEntryByIndex(entryIndex);
  }

  /**
   * Handle the player skipping a dialog entry
   * @param currentEntry - The entry to skip
   */
  static playerSkipEntry(currentEntry: DLGNode) {
    if(!this.currentEntry) { return; }
    if(this.paused) { return; }
    // Root Skippable gates all entry skips; NodeUnskippable still applies per node
    if(this.dialog && this.dialog.skippable === false) { return; }
    if(!this.currentEntry.skippable) { return; }
    if(this.currentEntry.checkList.isSkipped){ return; }
    if(this.currentEntry.repliesShown){ return; }
    if(isTalkShared(TalkMove.Skip)) return;
    this.currentEntry.checkList.isSkipped = true;
    this.audioEmitter.stop();
    this.currentEntry.resetLIP();
    this.showReplies(this.currentEntry);
  }

  /**
   * Show a dialog entry
   * @param entry - The entry to show
   * @param forceParticipantReady - retry timeout elapsed; play even if missing
   */
  static showEntry(entry: DLGNode, forceParticipantReady = false) {
    if(this.paused || !this.dialogSendAllowed){
      // SendDialogEntry — stash while paused or module-load send gate is closed.
      this.pendingAdvance = true;
      this.pendingEntry = entry;
      return;
    }
    // SendDialogEntryNode — wait for required AnimList objects.
    if(!this.tryBeginEntryParticipants(entry, forceParticipantReady)){
      return;
    }
    this.clearPendingDialog();
    this.dialogAnimParticipants = [];
    this.currentEntry = entry;
    this.lastDialogEntry = entry;
    this.currentEntry.repliesShown = false;
    entry.initProperties();

    // HandleDialogEntry: release module-load hold with StartGlobalFade(1, 0, 1)
    if(GameState.holdWorldFadeInForDialog){
      GameState.holdWorldFadeInForDialog = false;
      GameState.FadeOverlayManager.FadeIn(
        GameState.FadeOverlayManager.HOLD_WORLD_FADE_IN_LENGTH,
        0, 0, 0,
        GameState.FadeOverlayManager.HOLD_WORLD_FADE_IN_WAIT
      );
    }

    const isComputerCameraEntry = this.dialog.getConversationType() == DLGConversationType.COMPUTER && entry.cameraAngle == DLGCameraAngle.ANGLE_PLACEABLE_CAMERA;
    this.computerCameraPanel = isComputerCameraEntry;
    this.state = ConversationState.LISTENING_TO_SPEAKER;
    if (GameState.Mode != EngineMode.DIALOG)
      return;
    GameState.VideoEffectManager.SetVideoEffect(
      isComputerCameraEntry
        ? this.resolveComputerCamVidEffect(entry)
        : entry.getVideoEffect()
    );
    this.lastSpokenString = entry.getCompiledString();
    if(this.dialog.getConversationType() == DLGConversationType.COMPUTER){
      GameState.MenuManager.InGameComputer.setEntry(entry);
      GameState.MenuManager.InGameComputer.setDialogMode(ConversationState.LISTENING_TO_SPEAKER);
    }else{
      GameState.MenuManager.InGameDialog.setDialogMode(ConversationState.LISTENING_TO_SPEAKER);
    }

    // UpdateShotCamera: skip participant look-at when computer panel active.
    if(this.dialog.getConversationType() != DLGConversationType.COMPUTER){
      // N16: only force look-at on dialog participants (speaker/listener).
      if(isCreature(this.currentEntry.speaker)){
        const creature = this.currentEntry.speaker as Creature;
        if(this.isDialogParticipant(creature)){
          creature.lookAt(this.currentEntry.listener);
        }
      }

      if(isCreature(this.currentEntry.listener)){
        const creature = this.currentEntry.listener as Creature;
        if(this.isDialogParticipant(creature)){
          creature.lookAt(this.currentEntry.speaker);
        }
      }
    }

    entry.updateJournal();

    //participant animations
    if (this.cutsceneMode == CutsceneMode.ANIMATED) {
      this.setAnimatedEntryAnimations(entry);
    } else {
      this.setEntryAnimations(entry);
    }

    //participant facing — skip for computer (no head-look framing)
    if (this.cutsceneMode == CutsceneMode.DIALOG && this.dialog.getConversationType() != DLGConversationType.COMPUTER) {
      if (isGameObject(this.currentEntry.listener) && isGameObject(this.currentEntry.speaker)) {
        const listenerCre = this.currentEntry.listener as Creature;
        const speakerCre = this.currentEntry.speaker as Creature;
        if (
          !this.currentEntry.listener.lockDialogOrientation &&
          isCreature(this.currentEntry.listener) &&
          listenerCre.orientOnClick !== false
        ) {
          this.currentEntry.listener.FacePoint(this.currentEntry.speaker.position);
        }
        if (
          !this.currentEntry.speaker.lockDialogOrientation &&
          isCreature(this.currentEntry.speaker) &&
          speakerCre.orientOnClick !== false
        ) {
          this.currentEntry.speaker.FacePoint(this.currentEntry.listener.position);
        }
      }
    }

    // Node delay (SendDialogEntry / SetDialogDelay) — seconds → ms
    const delaySec = this.computeEntryDelaySeconds(entry);
    entry.setNodeDelay(delaySec * 1000);
    //Node camera
    this.setEntryCamera(entry);

    //scripts
    entry.runScripts();

    //replies
    const replies = this.dialog.getAvailableReplies(entry);
    this.currentReplies = replies;

    // GetStartEntryOneLiner + SendDialogEntry alien take append
    if(this.dialogAlienVOPrng){
      const take = advanceAlienVOTake(this.dialogAlienVOPrng);
      entry.applyAlienVOTake(take);
    }

    //vo
    entry.playVoiceOver(this.audioEmitter);


    if(this.dialog.getConversationType() == DLGConversationType.COMPUTER){
      if(entry.isContinueDialog() && !isComputerCameraEntry){
        this.onReplySelect(replies[0]);
      }else{
        GameState.MenuManager.InGameComputer.setReplies(replies);
      }
    }else{
      GameState.MenuManager.InGameDialog.setReplies(replies);
    }
    pushDialogSnapshotToDebugger();
  }

  /**
   * Compute entry delay in seconds (SendDialogEntry delay selection).
   */
  static computeEntryDelaySeconds(entry: DLGNode): number {
    const hasVO = !!entry.getVoiceResRef();
    const explicitDelay = (entry.waitFlags & DLGNode.WAIT_EXPLICIT_DELAY) !== 0;

    if(!hasVO && !explicitDelay){
      if(this.cutsceneMode == CutsceneMode.ANIMATED){
        return 0;
      }
      // SetDialogDelay floors the spoken-time estimate to 0.01s
      return Math.max(0.01, DLGNode.estimateSpokenTimeSeconds(entry.getCompiledString()));
    }

    if((entry.delay >>> 0) === DLGNode.DELAY_UNSET){
      return 0;
    }
    return entry.delay >>> 0;
  }

  /**
   * SetComputerCameraShot CamVidEffect mapping for computer
   * placeable entries: -1 → 0 (enable effect 0), -2 → disable (-1), else pass-through.
   */
  static resolveComputerCamVidEffect(entry: DLGNode): number {
    if(!entry || entry.cameraAngle != DLGCameraAngle.ANGLE_PLACEABLE_CAMERA){
      return -1;
    }
    const v = entry.camVidEffect;
    if(v === -2){ return -1; }
    if(v === -1){ return 0; }
    return v;
  }

  /**
   * SetLiveFeedMessageVisible — hide when CamVidEffect is -2 or 10.
   */
  static isComputerLiveFeedVisible(camVidEffect: number): boolean {
    return camVidEffect !== -2 && camVidEffect !== 10;
  }

  /**
   * Select a reply at an index
   * @param index - The index of the reply to select
   */
  static selectReplyAtIndex(index: number) {
    if(this.replySelectLocked){
      return;
    }
    const reply = this.currentReplies[index];
    if(!reply){
      console.warn('CutsceneManager.selectReplyAtIndex: No reply found');
      return;
    }

    if(this.state != ConversationState.WAITING_FOR_PC_CHOICE){
      console.warn('CutsceneManager.selectReplyAtIndex: Not in waiting for pc choice state');
      return;
    }
    this.onReplySelect(reply);
  }

  /**
   * Handle the selection of a reply
   * @param reply - The reply to handle
   */
  static onReplySelect(reply: DLGNode) {
    if(this.paused){
      return;
    }
    if(isTalkShared(TalkMove.Reply, this.currentReplies.indexOf(reply))) return;
    if (!reply) {
      this.endConversation();
      return;
    }
    if(this.dialog.getConversationType() == DLGConversationType.COMPUTER){
      GameState.MenuManager.InGameComputer.setDialogMode(ConversationState.LISTENING_TO_SPEAKER);
    }else{
      GameState.MenuManager.InGameDialog.setDialogMode(ConversationState.LISTENING_TO_SPEAKER);
    }
    reply.updateJournal();
    reply.runScripts();
    const entry = this.getNextEntry(reply.entries);
    if(entry){
      this.showEntry(entry);
    }else{
      this.endConversation();
    }
  }

  /**
   * Show the replies for a dialog entry.
   * SendDialogReplies — evaluate Active conditions now (not at entry start);
   * 0 available → end; 1 continue/end → auto; else show PC choices.
   */
  static showReplies(entry: DLGNode) {
    // The host says when the line is over and what can be said back.
    if(isMultiplayerGuest()) return;
    this.state = ConversationState.WAITING_FOR_PC_CHOICE;
    if(entry){
      this.lastDialogEntry = entry;
    }
    this.currentEntry = undefined;
    this.isListening = false;
    if (GameState.Mode != EngineMode.DIALOG)
      return;

    // Re-evaluate Active scripts at reply time.
    const available = this.dialog.getAvailableReplies(entry);
    this.currentReplies = available;

    if(!available.length){
      console.warn('CutsceneManager.showReplies: No available replies');
      this.endConversation();
      return;
    }

    const reply = available[0];
    const isContinueDialog = available.length == 1 && reply.isContinueDialog();
    const isEndDialog = available.length == 1 && reply.isEndDialog();

    //End Dialog
    if (isEndDialog) {
      // Blank replies picked for the player count as chosen: quest and plot XP first.
      reply.updateJournal();
      reply.runScripts();
      this.endConversation();
      return;
    }

    // Continue Dialog — also auto-advance when every available reply is a continue
    // (blank PC nodes); otherwise index filtering would show an empty list.
    const selectable = available.filter((r) => !r.isContinueDialog());
    if (isContinueDialog || (selectable.length == 0 && available.every((r) => r.isContinueDialog()))) {
      reply.updateJournal();
      reply.runScripts();
      const nextEntry = this.getNextEntry(reply.entries);
      if(nextEntry){
        this.showEntry(nextEntry);
      }else{
        this.endConversation();
      }
      return;
    }

    if(!selectable.length){
      // Available replies were end-nodes only (empty text, no entries).
      reply.updateJournal();
      reply.runScripts();
      this.endConversation();
      return;
    }

    this.presentReplies(entry, selectable, reply);
  }

  /** Multiplayer guest: the host's line is over and these can be said back. */
  static offerReplies(entry: DLGNode, replies: DLGNode[]) {
    this.audioEmitter.stop();
    entry.resetLIP();
    this.state = ConversationState.WAITING_FOR_PC_CHOICE;
    this.lastDialogEntry = entry;
    this.currentEntry = undefined;
    this.isListening = false;
    if(replies.length) this.presentReplies(entry, replies, replies[0]);
  }

  static presentReplies(entry: DLGNode, selectable: DLGNode[], reply: DLGNode) {
    // Lock reply clicks until mouse-up so DialogSkip / entry click-through
    // cannot select the first option the frame the list appears.
    this.replySelectLocked = true;
    this.currentReplies = selectable;

    //Update Speaker Animation State
    try {
      if(isCreature(this.getCurrentOwner())){
        this.playDialogCreatureAnimation(this.getCurrentOwner(), this.getDialogListenAnimation(this.getCurrentOwner()));
      }
    } catch (e: any) {
      console.error(e);
    }

    //Update Listener Animation State
    try {
      if(isCreature(this.getCurrentListener())){
        this.playDialogCreatureAnimation(this.getCurrentListener(), this.getDialogListenAnimation(this.getCurrentListener()));
      }
    } catch (e: any) {
      console.error(e);
    }

    // Listing the replies frames the first reply's shot in a conversation; a
    // computer keeps the entry's shot (its live feed) until a reply is picked.
    if(this.dialog.getConversationType() != DLGConversationType.COMPUTER){
      this.setReplyCamera(entry, reply);
    }

    if(this.dialog.getConversationType() == DLGConversationType.COMPUTER){
      GameState.MenuManager.InGameComputer.setReplies(selectable);
      GameState.MenuManager.InGameComputer.setDialogMode(ConversationState.WAITING_FOR_PC_CHOICE);
    }else{
      GameState.MenuManager.InGameDialog.setReplies(selectable);
      GameState.MenuManager.InGameDialog.setDialogMode(ConversationState.WAITING_FOR_PC_CHOICE);
    }
    pushDialogSnapshotToDebugger();
  }

  /**
   * Objects whose end-dialogue script runs when a conversation ends.
   *
   * A bark tells only its owner. A conversation that ends normally tells every
   * creature (party included) and placeable in the owner's area, not only its
   * speakers: bystanders the conversation turned hostile start their fight from
   * that script. An aborted conversation keeps to its speakers.
   */
  static collectEndDialogTargets(speakers: GameObject[], wasBark: boolean, aborted: boolean): GameObject[] {
    if(wasBark){
      return speakers.slice(0, 1);
    }
    const targets = speakers.slice();
    if(aborted){
      return targets;
    }
    const push = (obj: GameObject | undefined) => {
      if(obj && targets.indexOf(obj) < 0) targets.push(obj);
    };
    const area = (speakers[0] as any)?.area || GameState.module?.area;
    if(!area){
      return targets;
    }
    for(const creature of area.creatures || []) push(creature);
    for(const member of GameState.PartyManager?.party || []){
      if(!member?.area || member.area === area) push(member);
    }
    for(const placeable of area.placeables || []) push(placeable);
    return targets;
  }

  /**
   * End the conversation
   * @param aborted - Whether the conversation was aborted
   * @param runEndScripts - Whether the end scripts run
   */
  static endConversation(aborted = false, runEndScripts = true) {
    if(aborted && isTalkShared(TalkMove.Leave)) return;
    const wasBark = this.cutsceneMode == CutsceneMode.BARK;
    const hadPendingPartySwitch = !!this.pendingPartyDialogSwitch;
    // Capture before teardown — ScriptEndDialogu / k_def_endconv (master 1011)
    const speakers: GameObject[] = [];
    const pushSpeaker = (obj: GameObject | undefined) => {
      if(obj && speakers.indexOf(obj) < 0) speakers.push(obj);
    };
    pushSpeaker(this.owner);
    pushSpeaker(this.listener);
    for(let i = 0; i < this.dialogAnimParticipants.length; i++){
      pushSpeaker(this.dialogAnimParticipants[i]);
    }
    const endDialogTargets = runEndScripts
      ? this.collectEndDialogTargets(speakers, wasBark, aborted)
      : [];

    this.pendingPartyDialogSwitch = undefined;
    this.active = false;
    this.paused = false;
    this.replySelectLocked = false;
    this.clearPendingDialog();
    this.clearParticipantRetry();
    this.dialogAnimParticipants = [];
    this.barkScreenX = -1;
    this.barkScreenY = -1;
    this.dialogNonDependantNames.clear();
    this.ended = true;
    this.computerCameraPanel = false;
    this.lastDialogEntry = undefined;
    pushDialogSnapshotToDebugger();
    if(!wasBark){
      this.audioEmitter.stop();
      if(this.dialog?.getConversationType() == DLGConversationType.COMPUTER){
        this.closeComputerCameraPanel();
        GameState.MenuManager.InGameComputer.close();
      }else{
        GameState.MenuManager.InGameDialog.close();
      }
      // A node fade lived on the conversation's letterbox.
      GameState.FadeOverlayManager.EndDialogFade?.();
    }
    GameState.currentCamera = GameState.camera;
    this.state = ConversationState.INVALID;

    if(!wasBark){
      this.resetDialogIdleAnimations(speakers);
    }

    if(this.dialog){
      if (this.dialog.animatedCamera instanceof GpuOdysseyModel)
        this.dialog.animatedCamera.animationManager.currentAnimation = undefined;
      console.log('CutsceneManager.endConversation: onEndConversation', this.dialog.scripts.onEndConversation);
      if (!runEndScripts) {
        // The conversation went away with its owner.
      }else if (!aborted) {
        if(this.dialog.scripts.onEndConversation){
          withTalk(this, this.dialog.scripts.onEndConversation, () => this.dialog.scripts.onEndConversation.run(this.owner, 0));
        }
      }else{
        console.log('CutsceneManager.endConversation: onEndConversationAbort', this.dialog.scripts.onEndConversationAbort);
        if(this.dialog.scripts.onEndConversationAbort){
          withTalk(this, this.dialog.scripts.onEndConversationAbort, () => this.dialog.scripts.onEndConversationAbort.run(this.owner, 0));
        }
        this.undoPrivate?.();
      }
      this.dialog.releaseStuntActors();
      // SetDialogDelay — re-show equipped items at conversation end
      this.showEquippedItemsAfterDialog();
      if(this.cutsceneMode == CutsceneMode.ANIMATED){
        GameState.FadeOverlayManager.FadeInFromCutscene();
      }
    }

    // Creature ScriptEndDialogu (k_def_endconv → k_ai_master 1011) after DLG EndConversation
    for(let i = 0; i < endDialogTargets.length; i++){
      const target = endDialogTargets[i];
      if(typeof target.onEndDialog === 'function'){
        target.onEndDialog();
      }
    }

    // SetGlobalDialogState(0): release any remaining holdWorldFadeInForDialog
    // (also covers aborting a pending party-dialog switch fade before StartDialog).
    if(GameState.holdWorldFadeInForDialog || hadPendingPartySwitch){
      GameState.holdWorldFadeInForDialog = false;
      GameState.FadeOverlayManager.FadeIn(
        GameState.FadeOverlayManager.HOLD_WORLD_FADE_IN_LENGTH,
        0, 0, 0,
        GameState.FadeOverlayManager.HOLD_WORLD_FADE_IN_WAIT
      );
    }

    this.dialog = undefined;
    this.cutsceneMode = CutsceneMode.DIALOG;
    GameState.VideoEffectManager.SetVideoEffect(-1);

    // Give the lead back to the party member who started the conversation
    // (unless CancelPostDialogCharacterSwitch).
    this.restorePostDialogLeader();
    leaveHeroPlace();
    this.privateOwner = undefined;
    this.payer = undefined;
    this.undoPrivate = undefined;

    // overlay stop when leaving dialog (SetOverlayAnimation arg3=0).
    const stopOverlayOn = (obj: GameObject | undefined) => {
      if(isCreature(obj)){
        const c = obj as Creature;
        if(typeof c.stopOverlayAnimation === 'function'){
          c.stopOverlayAnimation();
        }
        c.dialogAnimation = null;
      }
    };
    stopOverlayOn(this.owner);
    stopOverlayOn(this.listener);

    const audioEngine = AudioEngine.GetAudioEngine();
    // K2 ~: StopDucking only — area BGM keeps playing.
    // K1 never ducked; stop is still safe (restores scale 1).
    // AmbientTrack is play-once; leftover source cleared on UnloadArea (500ms fade).
    audioEngine.bgmTimer = 0;
    audioEngine.stopDuckingMusicAndAmbientSounds();

    if(wasBark){
      EngineModeController.RestoreEnginePlayMode();
    }
  }

  /**
   * A conversation goes away with the object that owns it: the screen closes
   * and the player gets control back, but no end script runs.
   */
  static onObjectDestroyed(object: GameObject) {
    if(!this.active || !this.dialog || this.owner !== object) return;
    this.endConversation(false, false);
  }

  /**
   * Closing a conversation sends the last speaker, the last listener and every
   * creature that played a dialog animation back to the default idle, so no
   * one is left looping a talk, listen or stunt clip. Dead or debilitated
   * creatures keep their pose.
   */
  static resetDialogIdleAnimations(actors: GameObject[]) {
    for(let i = 0; i < actors.length; i++){
      const actor = actors[i];
      if(!isCreature(actor) || !this.canPlayDialogAnimations(actor)){ continue; }
      const creature = actor as Creature;
      creature.dialogAnimation = null;
      if(creature.animationState?.index !== ModuleCreatureAnimState.PAUSE){
        creature.setAnimationState(ModuleCreatureAnimState.PAUSE);
      }
    }
  }

  /**
   * Set the participant animations for an animated cutscene dialog entry
   * @param entry - The entry to set the participant animations for
   */
  static setAnimatedEntryAnimations(entry: DLGNode) {
    this.playParticipantAnimations(entry);
  }

  /**
   * Play an entry's AnimList. StuntList participants play CUT clips from
   * their stunt model in both animated cutscenes and normal dialogs; other
   * participants resolve PLAYER / OWNER / NPC1 / NPC2 before tags.
   */
  static playParticipantAnimations(entry: DLGNode) {
    for (let i = 0; i < entry.animations.length; i++) {
      const participant = entry.animations[i];
      if(!participant.participant){ continue; }
      const stuntKey = participant.participant.toLocaleLowerCase();
      if (this.dialog?.stuntActors.has(stuntKey)) {
        this.playStuntParticipantAnimation(participant);
        continue;
      }
      const actor = this.resolveDialogParticipantObject(participant.participant);
      if(!actor){
        // : missing + NonDependant → skip; missing + required → retry wait
        if(!this.isDialogNonDependant(participant.participant)){
          console.warn('CutsceneManager: dialog missing participant', participant.participant);
        }
        continue;
      }
      if (participant.animation >= 10000) {
        if (actor.animationConstantToAnimation(participant.animation)) {
          this.playDialogCreatureAnimation(actor, participant.animation);
        } else {
          console.error('Anim', participant.animation);
        }
      }else{
        const anim = this.getDialogAnimation(participant.animation);
        if (anim) {
          this.registerDialogAnimParticipant(actor);
          actor.dialogPlayAnimation(anim);
        } else {
          console.error('Anim', participant.animation);
        }
      }
    }
  }

  /** Play a StuntList participant's CUT clip from its stunt model. */
  static playStuntParticipantAnimation(participant: { participant: string; animation: number }) {
    const stuntKey = (participant.participant || '').toLocaleLowerCase();
    try {
      const actor = this.dialog.stuntActors.get(stuntKey);
      if(!actor){ return; }
      // Unbound after SpawnAvailableNPC race — try live tag; retry window
      // reloads stunt CUT anims via rebindMissingStuntActors.
      if(!isCreature(actor.gameObject)){
        const live = this.resolveDialogParticipantObject(participant.participant);
        if(isCreature(live)){
          actor.gameObject = live;
          live.setCutsceneMode(true);
        }else{
          if(!this.isDialogNonDependant(participant.participant)){
            console.warn('CutsceneManager: dialog missing stunt participant', participant.participant);
          }
          return;
        }
      }
      const creature = actor.gameObject as Creature;
      if(!creature.model || !actor.animations?.length){
        if(!this.isDialogNonDependant(participant.participant)){
          console.warn('CutsceneManager: stunt participant not ready', participant.participant);
        }
        return;
      }
      const animationName = this.getCUTAnimationName(participant.animation);
      const odysseyAnimation = actor.animations.find(
        (a) => a.name.toLocaleLowerCase() == animationName.toLocaleLowerCase()
      );
      if(odysseyAnimation){
        this.registerDialogAnimParticipant(creature);
        creature.dialogPlayOdysseyAnimation(odysseyAnimation, participant.animation);
      }
    } catch (e: any) {
      console.error(e);
    }
  }

  /**
   * Play a dialog participant animation — SetDialogAnimations
   * uses SetAnimation for constants >= 10000, not a
   * parallel dialog-only slot. Combat READY/attack stances must go through
   * animationState or CutsceneAttack playTwoDAAnimation is blocked.
   */
  static playDialogCreatureAnimation(actor: GameObject, animationConstant: number) {
    this.registerDialogAnimParticipant(actor);
    if(!isCreature(actor)){
      const anim = actor.animationConstantToAnimation(animationConstant);
      if(anim){
        actor.dialogPlayAnimation(anim);
      }
      return;
    }
    const creature = actor as Creature;
    creature.dialogAnimation = null;
    creature.setAnimationState(animationConstant);
  }

  /**
   * SetDialogAnimations — speaker default 0x2736 / 0x27aa when
   * IsInjured (current/max HP < 0.2).
   */
  static getDialogTalkAnimation(actor: GameObject | undefined): ModuleCreatureAnimState {
    return actor?.isInjured?.() ? ModuleCreatureAnimState.TALK_INJURED : ModuleCreatureAnimState.TALK_NORMAL;
  }

  /**
   * SetDialogAnimations — listener default 0x272e / 0x27ab when
   * IsInjured (current/max HP < 0.2).
   */
  static getDialogListenAnimation(actor: GameObject | undefined): ModuleCreatureAnimState {
    return actor?.isInjured?.() ? ModuleCreatureAnimState.LISTEN_INJURED : ModuleCreatureAnimState.LISTEN;
  }

  /**
   * CanPlayDialogAnimations — skip when dead or debilitated.
   */
  static canPlayDialogAnimations(actor: GameObject | undefined): boolean {
    if(!actor){ return false; }
    if(actor.isDead?.()){ return false; }
    if(actor.isDebilitated?.()){ return false; }
    return true;
  }

  /**
   * Set the participant animations for a normal dialog entry
   * @param entry - The entry to set the participant animations for
   */
  static setEntryAnimations(entry: DLGNode) {
    // Speaker — SetDialogAnimations (0x2736 / 0x27aa)
    if (
      isCreature(this.currentEntry.speaker) &&
      this.canPlayDialogAnimations(this.currentEntry.speaker)
    ) {
      this.playDialogCreatureAnimation(
        this.currentEntry.speaker,
        this.getDialogTalkAnimation(this.currentEntry.speaker)
      );
    }

    // Listener — SetDialogAnimations (0x272e / 0x27ab)
    if (
      isCreature(this.currentEntry.listener) &&
      this.canPlayDialogAnimations(this.currentEntry.listener)
    ) {
      this.playDialogCreatureAnimation(
        this.currentEntry.listener,
        this.getDialogListenAnimation(this.currentEntry.listener)
      );
    }

    this.playParticipantAnimations(entry);
  }

  /**
   * Get the CUT animation name — GetCameraAnimationName.
   */
  static getCUTAnimationName(index = 0) {
    return getCameraAnimationName(index);
  }

  /**
   * Get the dialog animation
   * @param index - The index of the animation
   * @returns The dialog animation
   */
  static getDialogAnimation(index = 0): any {
    console.log('GetDialogAnimation', index);
    if (index >= 1000 && index < 10000) {
      const name = getCameraAnimationName(index);
      if(name === 'none') return undefined;
      // IsFireForgetDialogAnimation / IsLoopingDialogStuntAnimation:
      // 1000–0x52F (cut / cut*w) → fire-forget dialog CUT
      // 0x578–0x6BF (cut*l / cut*wl) → looping stunt CUT
      // Marking base CUT as looping made WAIT_ANIM (e.g. 101awake entry 9
      // cut012) never clear after FadeType 4 — screen stuck black until skip.
      const looping = index >= 0x578 && index <= 0x6bf;
      return {
        name,
        looping: looping ? '1' : '0',
        fireforget: looping ? '0' : '1',
        dialog: '1',
        worldSpace: isWorldDialogStuntAnimation(index),
      };
    } else if (index >= 10000) {
      const animations2DA = GameState.TwoDAManager.datatables.get('animations');
      if(!animations2DA){ return; }

      switch (index - 10000) {
        case 30:
          return animations2DA.rows[18];
        case 35:
          return animations2DA.rows[24];
        case 38:
          return animations2DA.rows[25];
        case 39:
          return animations2DA.rows[27];
        case 40:
          return animations2DA.rows[26];
        case 41:
          return animations2DA.rows[29];
        case 42:
          return animations2DA.rows[28];
        case 121:
          return animations2DA.rows[44];
        case 127:
          return animations2DA.rows[38];
        case 403:
          return animations2DA.rows[462];
        case 404:
          return animations2DA.rows[463];
        case 405:
          return animations2DA.rows[464];
        case 406:
          return animations2DA.rows[465];
        case 407:
          return animations2DA.rows[466];
        case 408:
          return animations2DA.rows[467];
        case 409:
          return animations2DA.rows[468];
        case 410:
          return animations2DA.rows[469];
        case 411:
          return animations2DA.rows[470];
        case 412:
          return animations2DA.rows[471];
        case 413:
          return animations2DA.rows[472];
        case 424:
          return animations2DA.rows[316];
        case 425:
          return animations2DA.rows[317];
        case 426:
          return animations2DA.rows[318];
        case 427:
          return animations2DA.rows[319];
        case 428:
          return animations2DA.rows[320];
        case 499:
          return animations2DA.rows[557];
        case 500:
          return animations2DA.rows[558];
        case 501:
          return animations2DA.rows[559];
        case 502:
          return animations2DA.rows[560];
        case 503:
          return animations2DA.rows[561];
        case 504:
          return animations2DA.rows[562];
        case 505:
          return animations2DA.rows[563];
        case 506:
          return animations2DA.rows[564];
        case 507:
          return animations2DA.rows[565];
        case 508:
          return animations2DA.rows[566];
        case 509:
          return animations2DA.rows[567];
      }
    }

    return undefined;
  }

  /**
   * Set the camera for an entry — HandleDialogEntry
   * SetAnimatedCamera (anim id must be 1000..0x6BF).
   */
  static setEntryCamera(entry: DLGNode){
    let angle = entry.cameraAngle;
    // SendDialogEntryNode resolves ANGLE_RANDOM + advances PRNG
    if(this.dialogCameraPrng){
      angle = resolveEntryCameraAngle(angle, this.dialogCameraPrng);
    }else if(angle == DLGCameraAngle.ANGLE_RANDOM){
      angle = DLGCameraAngle.ANGLE_SPEAKER_BEHIND_PLAYER;
    }
    const fov = entry.camFieldOfView;
    const cameraAnimation = entry.cameraAnimation;
    // Cache side once per shot (AddCalculatedLineOfAction)
    this.cameraState.dialogCamSide = undefined;
    this.cameraState.camHeightOffset = entry.camHeightOffset ?? 0;
    this.cameraState.tarHeightOffset = entry.tarHeightOffset ?? 0;
    this.cameraState.closeUpExtra = 0;
    this.cameraState.camFieldOfView = entry.camFieldOfView;

    // Animated cut: try SetAnimatedCamera when anim id in range; else shot framing
    const useAnimated =
      this.cutsceneMode == CutsceneMode.ANIMATED
      || angle == DLGCameraAngle.ANGLE_ANIMATED_CAMERA;
    if(useAnimated && this.trySetAnimatedCamera(cameraAnimation, fov)){
      return;
    }
    // No camera animation is playing, so there is none to wait for (the
    // camera model may not have the one the entry names).
    entry.checkList.cameraAnimationComplete = true;

    if(angle == DLGCameraAngle.ANGLE_PLACEABLE_CAMERA){
      // Placeable uses CameraID only (LoadDialogCamera clears id unless angle==6)
      this.setPlaceableCamera(entry.cameraID);
      return;
    }

    // Angle 4 without a valid CUT anim — UpdateShotCamera framing fallback (treat as speaker)
    if(angle == DLGCameraAngle.ANGLE_ANIMATED_CAMERA){
      angle = DLGCameraAngle.ANGLE_SPEAKER;
    }

    // Angle 5: UpdateShotCamera early-outs before SetShot (hold framing)
    if(angle == DLGCameraAngle.ANGLE_FOCUS_PLAYER){
      this.cameraState.mode = CameraMode.DIALOG;
      this.cameraState.cameraAngle = DLGCameraAngle.ANGLE_FOCUS_PLAYER;
      if(entry.listener && entry.speaker){
        this.setCameraParticipants(entry.listener, entry.speaker);
      }
      return;
    }

    this.setDialogCamera(angle);
    if(angle == DLGCameraAngle.ANGLE_SPEAKER){
      this.cameraState.closeUpExtra = this.resolveCloseUpExtra(entry, entry.speaker);
    }
  }

  /**
   * If conversation listener is a dead/orphaned PM or PC, rebind to the
   * living party PC and sync PartyManager.Player.
   */
  static rebindStaleDialogListener(){
    const listener = this.listener;
    if(!listener){ return; }
    const isPmOrPc = !!(listener.isPM || listener.isPlayer);
    if(!isPmOrPc){ return; }

    const destroyed = !!(listener as { destroyed?: boolean }).destroyed;
    const dead = typeof (listener as Creature).isDead === 'function'
      && (listener as Creature).isDead();
    const notInParty = GameState.PartyManager.party.indexOf(listener as Creature) < 0;
    if(!destroyed && !dead && !notInParty){ return; }

    GameState.PartyManager.syncPlayerToActivePartyPC?.();
    const active = this.privateOwner
      ?? GameState.PartyManager.getActivePlayer?.()
      ?? GameState.PartyManager.party[0];
    if(active && active !== listener){
      this.listener = active;
      if(this.dialog){
        this.dialog.listener = active;
      }
    }
  }

  /**
   * ShowDialogReplies — swap so player is speaker, then
   * UpdateShotCamera with the first reply's camera angle / heights / id.
   * Non-placeable reply shots clear the fullscreen video look; placeable
   * reply shots enable CamVidEffect when set (same rules as showEntry).
   */
  static setReplyCamera(entry: DLGNode, reply: DLGNode){
    const prevSpeaker =
      this.cameraState.speaker.participant
      || entry.speaker
      || this.owner;
    // Prefer living party PC — listener.isPM alone can be a stale dead Player
    // parked at a companion's position after PartyManager.Player desync.
    const player =
      this.privateOwner
      || GameState.PartyManager.getActivePlayer?.()
      || (this.listener && this.listener.isPM ? this.listener : undefined)
      || GameState.PartyManager.party[0]
      || this.listener;

    const isComputerCameraReply =
      this.dialog?.getConversationType() == DLGConversationType.COMPUTER
      && reply.cameraAngle == DLGCameraAngle.ANGLE_PLACEABLE_CAMERA;
    if(isComputerCameraReply) this.computerCameraPanel = true;
    GameState.VideoEffectManager.SetVideoEffect(
      isComputerCameraReply
        ? this.resolveComputerCamVidEffect(reply)
        : reply.getVideoEffect()
    );

    let angle = reply.cameraAngle;
    if(this.dialogCameraPrng){
      angle = resolveReplyCameraAngle(angle, this.dialogCameraPrng);
    }else if(angle == DLGCameraAngle.ANGLE_RANDOM){
      angle = DLGCameraAngle.ANGLE_SPEAKER_BEHIND_PLAYER;
    }

    this.cameraState.dialogCamSide = undefined;
    this.cameraState.camHeightOffset = reply.camHeightOffset ?? 0;
    this.cameraState.tarHeightOffset = reply.tarHeightOffset ?? 0;
    this.cameraState.closeUpExtra = 0;
    this.cameraState.camFieldOfView = reply.camFieldOfView;

    // Angle 5: restore pre-swap participants and skip SetShot
    if(angle == DLGCameraAngle.ANGLE_FOCUS_PLAYER){
      this.cameraState.mode = CameraMode.DIALOG;
      this.cameraState.cameraAngle = DLGCameraAngle.ANGLE_FOCUS_PLAYER;
      if(prevSpeaker && player){
        this.setCameraParticipants(player, prevSpeaker);
      }
      return;
    }

    // Swapped pair: speaker = player, listener = previous speaker
    if(player && prevSpeaker){
      this.setCameraParticipants(prevSpeaker, player);
    }

    const useAnimated = angle == DLGCameraAngle.ANGLE_ANIMATED_CAMERA;
    if(useAnimated && this.trySetAnimatedCamera(reply.cameraAnimation, reply.camFieldOfView)){
      return;
    }

    if(angle == DLGCameraAngle.ANGLE_PLACEABLE_CAMERA){
      this.setPlaceableCamera(reply.cameraID);
      return;
    }

    if(angle == DLGCameraAngle.ANGLE_ANIMATED_CAMERA){
      angle = DLGCameraAngle.ANGLE_SPEAKER;
    }

    this.setDialogCamera(angle);
    // setDialogCamera re-binds entry participants when currentEntry exists
    // reply phase clears currentEntry, so re-apply the swap.
    if(player && prevSpeaker){
      this.setCameraParticipants(prevSpeaker, player);
    }
    if(angle == DLGCameraAngle.ANGLE_SPEAKER){
      this.cameraState.closeUpExtra = this.resolveCloseUpExtra(reply, player);
    }
  }

  /**
   * UpdateShotCamera CU_PB_Range path — speaker AnimList id → dialoganimations row.
   */
  static resolveCloseUpExtra(node: DLGNode, speaker: GameObject | undefined): number {
    if(!node || !speaker) return 0;
    const table = GameState.TwoDAManager.datatables.get('dialoganimations');
    if(!table) return 0;

    const speakerTag = (speaker.getTag?.() || '').toLowerCase();
    let animId = 0;
    for(let i = 0; i < node.animations.length; i++){
      const a = node.animations[i];
      const p = String(a.participant || '').toLowerCase();
      const matches =
        p === speakerTag
        || (p === 'owner' && speaker === this.owner)
        || (p === 'player' && speaker === this.listener)
        || (!p && speaker === (node.speaker || this.owner));
      if(!matches) continue;
      animId = Number(a.animation) || 0;
      break;
    }
    if(animId < 10000) return 0;

    let range = lookupDialogCloseUpExtra(animId, (rowIndex) => {
      return table.getByID(rowIndex) || table.rows[rowIndex];
    });
    // TSL UpdateShotCamera: appearance 0x235 gets an extra
    // quarter-unit close-up pull after CU_PB_Range lookup.
    if(
      GameState.GameKey == GameEngineType.TSL
      && (speaker as Creature).appearance == 0x235
    ){
      range += 0.25;
    }
    return range;
  }

  /**
   * SetAnimatedCamera
   * succeeds only when 999 < animId < 0x6c0 and CameraModel is loaded.
   * Play mode from IsLoopingDialogStuntAnimation (l/wl → loop, else one-shot).
   * @returns true if animated camera was applied
   */
  static trySetAnimatedCamera(nCamera: number, nFOV: number = -1): boolean {
    if(!(this.dialog?.animatedCamera instanceof GpuOdysseyModel)){
      return false;
    }
    if(!(nCamera > 999 && nCamera < 0x6c0)){
      return false;
    }
    const animationName = getCameraAnimationName(nCamera);
    if(animationName === 'none'){
      return false;
    }
    const animation = this.dialog.animatedCamera.odysseyAnimationMap.get(animationName.toLowerCase().trim());
    if(!animation){
      return false;
    }

    const manager = this.dialog.animatedCamera.animationManager;
    const looping = isLoopingDialogStuntAnimation(nCamera);
    // Do not assign via currentAnimation setter — it always forces LOOPING.
    if(looping){
      manager.playAnimation(animation, AuroraAnimationFlag.LOOPING, { loop: true });
    }else{
      manager.playAnimation(animation, AuroraAnimationFlag.FIRE_FORGET, { loop: false });
    }
    this.cameraState.currentCameraAnimation = animation;
    this.cameraState.currentCameraAnimationElapsed = 0;
    if(this.currentEntry){
      this.currentEntry.checkList.cameraAnimationComplete = false;
    }
    this.cameraState.mode = CameraMode.ANIMATED;
    this.cameraState.cameraAnimation = nCamera;
    GameState.currentCamera = GameState.camera_animated;
    // SetAnimatedCamera SetClipDist(0.1, 10000)
    GameState.camera_animated.near = ANIMATED_CAMERA_NEAR;
    GameState.camera_animated.far = ANIMATED_CAMERA_FAR;
    if(nFOV != -1 && nFOV > 0){
      GameState.camera_animated.fov = nFOV;
    }else{
      GameState.camera_animated.fov = DIALOG_CAMERA_FOV;
    }
    GameState.camera_animated.updateProjectionMatrix();

    // Reply phase clears currentEntry — keep any swap already applied by setReplyCamera.
    this.bindCameraParticipantsFromActiveNode();
    return true;
  }

  /**
   * Set the animated camera — LoadAnimatedCamera / camerahook follow.
   * Prefer trySetAnimatedCamera; this path keeps legacy callers and falls back on failure.
   */
  static setAnimatedCamera(nCamera: number, nFOV: number = -1) {
    if(this.trySetAnimatedCamera(nCamera, nFOV)){
      return;
    }
    console.warn(`No animation found for camera [${nCamera}] falling back to dialog camera`);
    if(this.currentEntry){
      this.currentEntry.checkList.cameraAnimationComplete = true;
    }
    this.setDialogCamera(DLGCameraAngle.ANGLE_RANDOM);
  }

  /**
   * Set the camera participants
   * @param listener - The listener
   * @param speaker - The speaker
   */
  static setCameraParticipants(listener: GameObject, speaker: GameObject){
    this.cameraState.listener.participant = listener;
    this.cameraState.listener.position = undefined;
    this.cameraState.listener.rotation = undefined;
    this.cameraState.speaker.participant = speaker;
    this.cameraState.speaker.position = undefined;
    this.cameraState.speaker.rotation = undefined;
  }

  /**
   * Set the listener camera — legacy path; prefer setReplyCamera (ShowDialogReplies).
   * Angle 5 holds framing (UpdateShotCamera early-out before SetShot).
   */
  static setListenerCamera(){
    this.cameraState.mode = CameraMode.DIALOG;
    this.cameraState.cameraAngle = DLGCameraAngle.ANGLE_FOCUS_PLAYER;
    this.setCameraParticipants(this.owner, this.listener);
  }

  /**
   * Set the dialog camera
   * @param nAngle - The angle to set the camera to (ANGLE_RANDOM already resolved)
   */
  static setDialogCamera(nAngle: DLGCameraAngle) {
    GameState.currentCamera = GameState.camera_dialog;
    const fov = this.cameraState.camFieldOfView;
    GameState.camera_dialog.fov =
      (typeof fov === 'number' && fov > 0) ? fov : DIALOG_CAMERA_FOV;
    GameState.camera_dialog.updateProjectionMatrix();
    this.cameraState.mode = CameraMode.DIALOG;
    // Fallbacks that still pass ANGLE_RANDOM (placeable miss, etc.)
    this.cameraState.cameraAngle =
      (nAngle == DLGCameraAngle.ANGLE_RANDOM)
        ? DLGCameraAngle.ANGLE_SPEAKER_BEHIND_PLAYER
        : nAngle;
    // Force reframing next update
    this.cameraState.listener.position = undefined;
    this.cameraState.speaker.position = undefined;
    this.bindCameraParticipantsFromActiveNode();
  }

  static getCameraById(id: number): PerspectiveCamera | undefined {
    for(let i = 0; i < GameState.staticCameras.length; i++){
      if(GameState.staticCameras[i].userData.ingameID == id)
        return GameState.staticCameras[i];
    }
    return undefined;
  }

  /**
   * Set the placeable camera — SetShotFromScript
   * UpdateShotCamera (arg1 == 6).
   * Looks up GIT CameraList by CameraID, rebuilds pose, and applies it onto
   * the dialog camera (SetShot type 6) — not a
   * separate render camera, so clip/FOV/shake stay on one dialog cam.
   */
  static setPlaceableCamera(nCamera: number) {
    const src = this.getCameraById(nCamera);
    if (!src) {
      console.warn(`No placeable camera found for camera [${nCamera}] falling back to dialog camera`);
      this.setDialogCamera(DLGCameraAngle.ANGLE_RANDOM);
      return;
    }

    this.applyPlaceableShotToDialogCamera(src);
    this.cameraState.mode = CameraMode.PLACEABLE;
    this.cameraState.cameraID = nCamera;
    // Reply phase clears currentEntry — keep any swap already applied by setReplyCamera.
    this.bindCameraParticipantsFromActiveNode();
  }

  /**
   * Copy a AreaCamera PerspectiveCamera pose onto camera_dialog.
   * Mirrors SetShot(6, pos, quat, fov).
   */
  static applyPlaceableShotToDialogCamera(src: PerspectiveCamera) {
    const dialog = GameState.camera_dialog;
    dialog.position.copy(src.position);
    dialog.quaternion.copy(src.quaternion);

    const modded = isDialogGameModded(
      GameState.Flags.EnableOverride,
      !!ConfigClient.get('look_in_override')
    );
    // StartDialog gates the Aspyr placeable hack on the
    // "carth" conversation flag (constant); other dialogs leave it clear.
    const aspyrVanilla = GameState.GameKey === GameEngineType.TSL
      && isAspyrCarthDialogCameraHack(this.dialog?.resref || this.conversation_name);
    if(!modded && aspyrVanilla){
      applyAspyrPlaceableCameraHack(
        dialog.position, dialog.quaternion as unknown as Quaternion, modded, true,
        dialog.position, dialog.quaternion as unknown as Quaternion
      );
    }

    dialog.rotation.setFromQuaternion(dialog.quaternion, 'YZX');
    dialog.up.set(0, 0, 1);
    const fov = (typeof src.fov === 'number' && src.fov > 0) ? src.fov : DIALOG_CAMERA_FOV;
    dialog.fov = fov;
    dialog.updateProjectionMatrix();
    dialog.updateMatrixWorld(true);
    GameState.currentCamera = dialog;
  }

  /**
   * Bind speaker/listener for the active camera shot.
   * Prefer the current entry when present; otherwise keep an existing
   * reply-phase swap and only fall back to conversation owner/listener.
   */
  static bindCameraParticipantsFromActiveNode(){
    if(this.currentEntry){
      this.setCameraParticipants(this.currentEntry.listener, this.currentEntry.speaker);
      return;
    }
    if(this.cameraState.speaker.participant && this.cameraState.listener.participant){
      return;
    }
    this.setCameraParticipants(this.owner, this.listener);
  }

  /**
   * Update the cutscene manager
   * @param delta - The delta time
   */
  static update(delta: number = 0) {
    if (!this.dialog)
      return;

    // Release click-through lock once the advancing click is fully released.
    if(this.replySelectLocked && !Mouse.leftDown){
      this.replySelectLocked = false;
    }

    // SendDialogEntryNode retry — before current-entry WaitFlags tick.
    this.tickParticipantRetry(delta);

    this.dialog.stuntActors.forEach( async (actor) => {
      const gameObject = actor.gameObject;
      if(gameObject){
        // Dirty-aware world AABB — matrix-only when animation leaves local
        // bounds unchanged; CollisionContext prefers MDL header proxy.
        gameObject.markCollisionMatrixDirty("cutscene");
        gameObject.computeBoundingBox();
      }
    });

    this.updateCamera(delta);

    // PauseConversation only blocks SendDialogEntry advance — keep
    // current-entry WaitFlags / VO / fade / camera ticking while paused.
    if(this.currentEntry){
      this.pollParticipantAnimationWait();
      const updateComplete = this.currentEntry.update(delta);
      if(updateComplete && !this.currentEntry.repliesShown){
        if(this.paused){
          // SendDialogReplies — =1, =0xFFFFFFFF.
          this.pendingAdvance = true;
          this.pendingEntry = undefined;
        }else{
          this.currentEntry.repliesShown = true;
          this.showReplies(this.currentEntry);
        }
      }
    }

    // UpdateDialog — flush deferred advance once unpaused.
    this.flushPendingDialog();
  }

  /**
   * IsAnimationPlayingInDialog / AnimationDialog
   * WAIT_ANIM clears when no registered participant still plays a dialog
   * fire-forget or looping clip.
   */
  static pollParticipantAnimationWait() {
    const entry = this.currentEntry;
    if(!entry?.checkList) return;
    if((entry.waitFlags & DLGNode.WAIT_ANIM) === 0) return;
    if(entry.checkList.participantAnimationComplete) return;

    if(!this.dialogAnimParticipants.length){
      entry.checkList.participantAnimationComplete = true;
      return;
    }

    for(let i = 0; i < this.dialogAnimParticipants.length; i++){
      if(this.isDialogAnimationPlaying(this.dialogAnimParticipants[i])){
        return;
      }
    }
    entry.checkList.participantAnimationComplete = true;
  }

  /** True while a dialog fire-forget / looping anim is still driving the model.
   * AnimationDialog + IsAnimationPlayingInDialog: WAIT_ANIM holds while
   * the current clip is a dialog FF/looping type; clears when that clip ends
   * (FF) or is replaced. Looping holds only until the clip has started — a
   * forever-loop must not block entry advance (Delay still applies).
   */
  static isDialogAnimationPlaying(obj: GameObject): boolean {
    if(!isCreature(obj)) return false;
    const creature = obj as Creature;
    const da = creature.dialogAnimation;
    if(da){
      const looping = isAnimation2DAFlagSet(da.data?.looping);
      const fireforget = isAnimation2DAFlagSet(da.data?.fireforget);
      if(fireforget){
        if(!da.started) return true;
        if(creature.model?.animationManager?.currentAnimation === da.animation) return true;
        return false;
      }
      if(looping){
        // Wait until the looping dialog clip has begun, then allow Delay to finish.
        return !da.started;
      }
      // Non-classified dialog clip still playing
      if(da.animation && creature.model?.animationManager?.currentAnimation === da.animation){
        return true;
      }
      return false;
    }
    // Constants routed through setAnimationState (playDialogCreatureAnimation)
    const anim = creature.animationState?.animation;
    if(anim && isDialogAnimation(anim)){
      if(isAnimation2DAFlagSet(anim.fireforget) && creature.model?.animationManager?.currentAnimation){
        return true;
      }
      if(isAnimation2DAFlagSet(anim.looping)){
        return false;
      }
    }
    return false;
  }

  static registerDialogAnimParticipant(actor: GameObject | undefined) {
    if(!actor) return;
    if(this.dialogAnimParticipants.indexOf(actor) >= 0) return;
    this.dialogAnimParticipants.push(actor);
  }

  /**
   * Computer panel vs live-feed panel, changed only when the wanted one is not
   * already up (showing every tick would re-apply the engine mode).
   */
  static syncComputerPanels(isComputer: boolean): void {
    if(isComputer){
      if(this.computerCameraPanel){
        // The live feed takes input (Enter / A skip the line or return to the interface).
        if(!GameState.MenuManager.activeMenus?.includes(GameState.MenuManager.InGameComputerCam)){
          GameState.MenuManager.InGameComputerCam.open();
        }
      }else{
        this.closeComputerCameraPanel();
        if(!GameState.MenuManager.InGameComputer.isVisible()){
          GameState.MenuManager.InGameComputer.show();
        }
      }
    }else{
      this.closeComputerCameraPanel();
    }
  }

  /** Take the live-feed panel down; the computer panel under it shows again. */
  static closeComputerCameraPanel(): void {
    const cam = GameState.MenuManager.InGameComputerCam;
    if(!cam) return;
    if(GameState.MenuManager.activeMenus?.includes(cam)){
      cam.close();
    }else if(cam.isVisible()){
      cam.hide();
    }
  }

  /**
   * Enter / accept: skip the line being spoken; while the PC chooses, leave a
   * computer live feed for the interface (its replies are there), else pick
   * the highlighted reply (the first when none is highlighted).
   */
  static playerAccept(): void {
    if(!this.active) return;
    if(this.isListening){
      this.playerSkipEntry(this.currentEntry);
      return;
    }
    if(this.state != ConversationState.WAITING_FOR_PC_CHOICE) return;
    if(this.dialog?.getConversationType() == DLGConversationType.COMPUTER){
      if(this.computerCameraPanel){
        this.computerCameraPanel = false;
        this.syncComputerPanels(true);
        return;
      }
      GameState.MenuManager.InGameComputer.acceptHighlightedReply();
    }else{
      GameState.MenuManager.InGameDialog.triggerControllerAPress();
    }
  }

  /**
   * Update the camera
   * @param delta - The delta time
   */
  static updateCamera(delta: number = 0) {
    if (!this.dialog || this.cutsceneMode == CutsceneMode.BARK) return;

    const isComputer = this.dialog.getConversationType() == DLGConversationType.COMPUTER;
    this.syncComputerPanels(isComputer);

    if (this.cameraState.mode == CameraMode.ANIMATED) {
      this.updateAnimatedCamera(delta);
      return;
    }

    if (this.cameraState.mode == CameraMode.PLACEABLE) {
      // Reply phase clears currentEntry — ownership lives on cameraState.cameraID.
      // Re-apply each tick like Control type-6 (stored shot → dialog cam).
      this.setPlaceableCamera(this.cameraState.cameraID);
      if(isComputer){
        const camVid = this.currentEntry?.camVidEffect ?? -1;
        GameState.MenuManager.InGameComputerCam.setLiveFeedVisible(
          this.isComputerLiveFeedVisible(camVid)
        );
      }
      return;
    }

    if (this.cameraState.mode == CameraMode.DIALOG) {
      const listener = this.cameraState.listener;
      const speaker = this.cameraState.speaker;

      if(!listener.participant || !speaker.participant){
        return;
      }

      // Always refresh tracked poses — dialog shots follow CAMERAHOOK each frame.
      // Do not early-out on body position alone: first-frame hook matrixWorld can be
      // at origin while participant.position is already correct, which previously
      // locked auto-angle cameras at (0,0,0) until a body move.
      if(!listener.position){
        listener.position = new Vector3();
      }
      if(!listener.rotation){
        listener.rotation = new Vector3();
      }
      listener.position.copy(listener.participant.position);
      listener.rotation.set(
        listener.participant.rotation.x,
        listener.participant.rotation.y,
        listener.participant.rotation.z
      );

      if(!speaker.position){
        speaker.position = new Vector3();
      }
      if(!speaker.rotation){
        speaker.rotation = new Vector3();
      }
      speaker.position.copy(speaker.participant.position);
      speaker.rotation.set(
        speaker.participant.rotation.x,
        speaker.participant.rotation.y,
        speaker.participant.rotation.z
      );

      switch (this.cameraState.cameraAngle) {
        case DLGCameraAngle.ANGLE_SPEAKER:
          this.updateCameraAngleSpeaker(delta);
          break;
        case DLGCameraAngle.ANGLE_SPEAKER_BEHIND_PLAYER:
          this.updateCameraAngleSpeakerBehindPlayer(delta);
          break;
        case DLGCameraAngle.ANGLE_SPEAKER_AND_PLAYER_SIDE:
          this.updateCameraAngleTwoShot(delta);
          break;
        case DLGCameraAngle.ANGLE_FOCUS_PLAYER:
          // UpdateShotCamera: angle 5 skips SetShot — hold framing
          break;
        default:
          // Unresolved ANGLE_RANDOM (0) or unknown — frame as speaker
          this.updateCameraAngleSpeaker(delta);
          break;
      }
      return;
    }
  }

  /**
   * Same-room gate for dialog shots that interpolate across both participants
   * (OTS / two-shot). Cross-room pairs make GetCameraParameters type 2/3 pull
   * the camera outside the module; HitCheck then sets and
   * reframes as type 1 — we short-circuit to that outcome when rooms differ.
   */
  static validateCameraParticipants(){
    const listener = this.cameraState.listener.participant;
    const speaker = this.cameraState.speaker.participant;
    if(!listener || !speaker){
      return false;
    }
    if(!listener.room || !speaker.room || (listener?.room !== speaker?.room))
      return false;
    return true;
  }

  /**
   * Update the animated camera
   * @param delta - The delta time
   */
  static updateAnimatedCamera(delta: number = 0){
    const cameraModel = this.dialog.animatedCamera;
    if(!cameraModel){
      return;
    }

    const manager = cameraModel.animationManager;
    if(!manager){
      return;
    }

    if(!manager.currentAnimation){
      if(this.currentEntry){
        this.currentEntry.checkList.cameraAnimationComplete = true;
      }
      return;
    }
    GameState.currentCamera = GameState.camera_animated;
    manager.update(delta);
    cameraModel.getNodeWorldPose(
      'camerahook',
      GameState.camera_animated.position as unknown as Vector3,
      GameState.camera_animated.quaternion as unknown as Quaternion,
    );
    GameState.camera_animated.updateProjectionMatrix();
    if(!manager.currentAnimation && this.currentEntry){
      this.currentEntry.checkList.cameraAnimationComplete = true;
    }
  }

  static #tmpDialogCamPos = new Vector3();
  static #tmpDialogCamLook = new Vector3();

  /**
   * Apply GetCameraParameters framing  to camera_dialog.
   * Side from AddCalculatedLineOfAction / GetSideUnobstructed (cached per entry).
   * On HitCheck failure, sets and reframes as type-1 close-up.
   * OldHitCheck (DLGObject) → body position instead of CAMERAHOOK (Control).
   */
  static applyDialogCameraShot(
    shotType: number,
    speakerPos: Vector3,
    listenerPos: Vector3,
    swapParticipants = false
  ){
    const sp = swapParticipants ? listenerPos : speakerPos;
    const lp = swapParticipants ? speakerPos : listenerPos;
    const heightBias = this.cameraState.camHeightOffset ?? 0;
    const focusHeightBias = this.cameraState.tarHeightOffset ?? 0;
    let closeUpExtra = 0;
    if((shotType | 0) === 1){
      closeUpExtra = this.cameraState.closeUpExtra ?? 0;
    }else{
      this.cameraState.closeUpExtra = 0;
    }
    if(this.cameraState.dialogCamSide == null){
      this.cameraState.dialogCamSide = this.pickDialogCameraSide(sp, lp);
    }
    const side = this.cameraState.dialogCamSide;
    let collided = false;

    const speakerObj = swapParticipants
      ? this.cameraState.listener.participant
      : this.cameraState.speaker.participant;
    const listenerObj = swapParticipants
      ? this.cameraState.speaker.participant
      : this.cameraState.listener.participant;
    const spApp = isCreature(speakerObj)
      ? (speakerObj as Creature).getAppearance()?.id ?? -1
      : -1;
    const lpApp = isCreature(listenerObj)
      ? (listenerObj as Creature).getAppearance()?.id ?? -1
      : -1;
    const modded = isDialogGameModded(
      GameState.Flags.EnableOverride,
      !!ConfigClient.get('look_in_override')
    );
    // Same gate as the placeable hack (constant / "carth" dialog).
    const aspyrVanilla = GameState.GameKey === GameEngineType.TSL
      && isAspyrCarthDialogCameraHack(this.dialog?.resref || this.conversation_name);
    const aspyr = resolveAspyrAppearanceCameraOverrides(
      spApp, lpApp, shotType, modded, aspyrVanilla
    );

    computeDialogCameraShot(
      shotType, sp, lp,
      this.#tmpDialogCamPos, this.#tmpDialogCamLook,
      {
        side, heightBias, focusHeightBias, closeUpExtra,
        aspyrDistanceOverride: aspyr.distance,
        aspyrHeightOverride: aspyr.height,
        aspyrAngleOverrideDeg: aspyr.angleDeg,
      }
    );

    if(this.checkDialogCameraObstruction(shotType, this.#tmpDialogCamPos, this.#tmpDialogCamLook, sp, lp)){
      collided = true;
      computeDialogCameraShot(
        1, sp, lp,
        this.#tmpDialogCamPos, this.#tmpDialogCamLook,
        { collided: true, side, heightBias, focusHeightBias }
      );
      // Pull camera in along look↔cam when the fallback shot is still obstructed.
      const maxDist = this.#tmpDialogCamPos.distanceTo(this.#tmpDialogCamLook);
      if(maxDist > 0.01){
        const adjusted = this.adjustCameraDistanceForCollision(
          this.#tmpDialogCamPos, this.#tmpDialogCamLook, maxDist
        );
        if(adjusted < maxDist - 1e-3){
          this.#tmpCamDir.copy(this.#tmpDialogCamPos).sub(this.#tmpDialogCamLook).normalize();
          this.#tmpDialogCamPos.copy(this.#tmpDialogCamLook).addScaledVector(this.#tmpCamDir, adjusted);
        }
      }
    }

    const fov = this.cameraState.camFieldOfView;
    GameState.camera_dialog.fov =
      (typeof fov === 'number' && fov > 0) ? fov : DIALOG_CAMERA_FOV;
    GameState.camera_dialog.position.copy(this.#tmpDialogCamPos);
    // Control: YawPitchRoll from GetCameraParameters quat
    // (not Node.lookAt, which can introduce non-Aurora roll).
    this.applyDialogCameraLookAt(this.#tmpDialogCamPos, this.#tmpDialogCamLook);
    GameState.camera_dialog.updateProjectionMatrix();
    return !collided;
  }

  /**
   * Orient camera_dialog toward a look point using Aurora yaw/pitch (roll 0)
   * with the placeable-camera +90° bridge so the camera −Z equals the look direction.
   */
  static applyDialogCameraLookAt(pos: Vector3, look: Vector3) {
    this.#tmpCamDir.set(look.x - pos.x, look.y - pos.y, look.z - pos.z);
    auroraCameraLookOrientation(this.#tmpCamDir, this.#tmpCamQuat);
    const dialog = GameState.camera_dialog;
    dialog.up.set(0, 0, 1);
    dialog.quaternion.copy(this.#tmpCamQuat);
    dialog.rotation.setFromQuaternion(this.#tmpCamQuat, 'YZX');
  }

  /**
   * Framing point for dialog shots — Control:
   * OldHitCheck uses object position + object camera height; otherwise
   * CAMERAHOOK (with height fallback).
   */
  static getDialogFramingPosition(obj: GameObject): Vector3 {
    if(this.dialog?.oldHitCheck){
      const position = obj.position.clone();
      position.z += obj.getCameraHeight();
      return position;
    }
    return obj.getCameraHookPosition().clone();
  }

  /**
   * GetSideUnobstructed — pick yaw side 1 vs 2 by comparing
   * HitCheck counts for type-2/3 shots on each side. Side 2 wins ties.
   * Type-3 shots count up to 3 rays when OldHitCheck is clear (SetShot).
   */
  static pickDialogCameraSide(speakerPos: Vector3, listenerPos: Vector3): number {
    let hitsSide1 = 0;
    let hitsSide2 = 0;
    const tmpPos = new Vector3();
    const tmpLook = new Vector3();
    for(const type of [2, 3]){
      for(const side of [1, 2] as const){
        computeDialogCameraShot(
          type, speakerPos, listenerPos,
          tmpPos, tmpLook,
          { side }
        );
        const hits = this.countDialogCameraHits(type, tmpPos, tmpLook, speakerPos, listenerPos);
        if(side === 1) hitsSide1 += hits;
        else hitsSide2 += hits;
      }
    }
    return hitsSide1 < hitsSide2 ? 1 : 2;
  }

  /**
   * SetShot obstruction count — type 3 uses midpoint + speaker + listener
   * rays when OldHitCheck is unset; other shots use a single look↔camera ray.
   */
  static countDialogCameraHits(
    shotType: number,
    cameraPosition: Vector3,
    lookPosition: Vector3,
    speakerPos: Vector3,
    listenerPos: Vector3
  ): number {
    let hits = 0;
    if(this.checkCameraCollision(cameraPosition, lookPosition)) hits++;
    if((shotType | 0) === 3 && !this.dialog?.oldHitCheck){
      if(this.checkCameraCollision(cameraPosition, speakerPos)) hits++;
      if(this.checkCameraCollision(cameraPosition, listenerPos)) hits++;
    }
    return hits;
  }

  static checkDialogCameraObstruction(
    shotType: number,
    cameraPosition: Vector3,
    lookPosition: Vector3,
    speakerPos: Vector3,
    listenerPos: Vector3
  ): boolean {
    return this.countDialogCameraHits(
      shotType, cameraPosition, lookPosition, speakerPos, listenerPos
    ) > 0;
  }

  /** Speaker front — GetCameraParameters shot type 1. */
  static updateCameraAngleSpeaker(_delta: number = 0){
    const speaker = this.cameraState.speaker.participant;
    const listener = this.cameraState.listener.participant;
    this.applyDialogCameraShot(
      dlgAngleToShotType(DLGCameraAngle.ANGLE_SPEAKER),
      this.getDialogFramingPosition(speaker),
      this.getDialogFramingPosition(listener)
    );
  }

  /**
   * Over-the-shoulder — shot type 2; collision → type 1.
   * Different rooms: HitCheck forces → type-1 close-up; our
   * walkmesh approx can miss below-floor OTS pulls across the map, so gate here.
   */
  static updateCameraAngleSpeakerBehindPlayer(_delta: number = 0){
    const speaker = this.cameraState.speaker.participant;
    const listener = this.cameraState.listener.participant;
    if(!this.validateCameraParticipants()){
      this.cameraState.cameraAngle = DLGCameraAngle.ANGLE_SPEAKER;
      this.updateCameraAngleSpeaker();
      return;
    }
    const ok = this.applyDialogCameraShot(
      dlgAngleToShotType(DLGCameraAngle.ANGLE_SPEAKER_BEHIND_PLAYER),
      this.getDialogFramingPosition(speaker),
      this.getDialogFramingPosition(listener)
    );
    if(!ok){
      this.cameraState.cameraAngle = DLGCameraAngle.ANGLE_SPEAKER;
    }
  }

  /** Two-shot — shot type 3; collision / different room → OTS (then type 1 if needed). */
  static updateCameraAngleTwoShot(_delta: number = 0){
    const speaker = this.cameraState.speaker.participant;
    const listener = this.cameraState.listener.participant;
    if(!this.validateCameraParticipants()){
      this.cameraState.cameraAngle = DLGCameraAngle.ANGLE_SPEAKER_BEHIND_PLAYER;
      this.updateCameraAngleSpeakerBehindPlayer();
      return;
    }
    const ok = this.applyDialogCameraShot(
      dlgAngleToShotType(DLGCameraAngle.ANGLE_SPEAKER_AND_PLAYER_SIDE),
      this.getDialogFramingPosition(speaker),
      this.getDialogFramingPosition(listener)
    );
    if(!ok){
      this.cameraState.cameraAngle = DLGCameraAngle.ANGLE_SPEAKER_BEHIND_PLAYER;
      this.updateCameraAngleSpeakerBehindPlayer();
    }
  }

  /**
   * Angle 5 holds framing (UpdateShotCamera early-out). Kept for callers that
   * still invoke an explicit listener close-up; frames camera speaker as type 1.
   */
  static updateListenerCamera(_delta: number = 0){
    const speaker = this.cameraState.speaker.participant;
    const listener = this.cameraState.listener.participant;
    this.applyDialogCameraShot(
      1,
      this.getDialogFramingPosition(speaker),
      this.getDialogFramingPosition(listener)
    );
  }

  static #tmpMPVec3 = new Vector3();
  /**
   * Get the camera midpoint
   * @param pointA - The first point
   * @param pointB - The second point
   * @param percentage - The percentage to use
   * @returns The camera midpoint
   */
  static getCameraMidPoint(pointA: Vector3, pointB: Vector3, percentage = 0.5): Vector3 {
    // Calculate midpoint without cloning - more efficient
    this.#tmpMPVec3.x = pointA.x + (pointB.x - pointA.x) * percentage;
    this.#tmpMPVec3.y = pointA.y + (pointB.y - pointA.y) * percentage;
    this.#tmpMPVec3.z = pointA.z + (pointB.z - pointA.z) * percentage;

    return this.#tmpMPVec3;
  }

  /**
   * checkCameraCollision
   * Walkmesh approximation of SceneHitCheck — tests the
   * complete target↔camera segment against **all** area room walkmeshes
   * (CheckAABBAll loop) plus closed doors. Participant-only rooms missed
   * geometry when the camera sat in a third room (e.g. OTS across the map).
   * Full model-AABB HitCheck remains a residual.
   */
  static checkCameraCollision(cameraPosition: Vector3, targetPosition: Vector3): boolean {
    if (!GameState.module?.area) {
      return false;
    }

    const area = GameState.module.area;
    const raycaster = GameState.raycaster;
    const dist = cameraPosition.distanceTo(targetPosition);
    if(dist < 1e-4){ return false; }

    // SceneHitCheck walks every room via CheckAABBAll.
    const aabbFaces: any[] = [];
    const rooms = area.rooms || [];
    for(let i = 0, il = rooms.length; i < il; i++){
      const room: any = rooms[i];
      if(room?.collisionManager?.walkmesh?.aabbNodes?.length){
        aabbFaces.push({
          object: room,
          faces: room.collisionManager.walkmesh.faces
        });
      }
    }

    for (let j = 0, jl = area.doors.length; j < jl; j++) {
      const door = area.doors[j];
      if (door?.collisionManager?.walkmesh && !door.isOpen()) {
        aabbFaces.push({
          object: door,
          faces: door.collisionManager.walkmesh.faces
        });
      }
    }

    if(!aabbFaces.length){ return false; }

    const dir = this.#tmpCamDir;
    // Camera → target
    dir.copy(targetPosition).sub(cameraPosition).normalize();
    raycaster.set(cameraPosition, dir);
    raycaster.far = dist;
    for (let k = 0, kl = aabbFaces.length; k < kl; k++) {
      const castableFaces = aabbFaces[k];
      const intersects = castableFaces.object.collisionManager.walkmesh.raycast(raycaster, castableFaces.faces) || [];
      if (intersects.length > 0) return true;
    }

    // Target → camera (complete segment parity with Scene HitCheck)
    dir.copy(cameraPosition).sub(targetPosition).normalize();
    raycaster.set(targetPosition, dir);
    raycaster.far = dist;
    for (let k = 0, kl = aabbFaces.length; k < kl; k++) {
      const castableFaces = aabbFaces[k];
      const intersects = castableFaces.object.collisionManager.walkmesh.raycast(raycaster, castableFaces.faces) || [];
      if (intersects.length > 0) return true;
    }

    return false;
  }

  static #tmpViewDir = new Vector3();
  /**
   * Whether a wall that faces `from`, or a closed door, stands between it and
   * `to`. Walls are drawn from their front only, so a camera outside a room
   * sees in through the back of them, as the cockpit cutscenes do.
   */
  static isViewBlocked(from: Vector3, to: Vector3): boolean {
    const area = GameState.module?.area;
    const distance = from.distanceTo(to);
    if(!area || distance < 1e-4){ return false; }

    const dir = this.#tmpViewDir.copy(to).sub(from).normalize();
    const raycaster = GameState.raycaster;
    raycaster.set(from, dir);
    raycaster.far = distance;

    const facesCamera = (face: OdysseyFace3) => face.normal.dot(dir) < 0;
    for(const room of area.rooms || []){
      const walkmesh = room?.collisionManager?.walkmesh;
      if(walkmesh?.aabbNodes?.length && walkmesh.raycast(raycaster, walkmesh.faces, facesCamera).length){ return true; }
    }
    for(const door of area.doors || []){
      const walkmesh = door?.collisionManager?.walkmesh;
      if(walkmesh && !door.isOpen() && walkmesh.raycast(raycaster, walkmesh.faces).length){ return true; }
    }
    return false;
  }

  /**
   * adjustCameraDistanceForCollision
   * Adjusts camera distance based on walkmesh collision detection (similar to FollowerCamera)
   * @param cameraPosition - The proposed camera position
   * @param targetPosition - The target position to look at
   * @param maxDistance - The maximum desired distance
   * @returns The adjusted distance (may be less than maxDistance if collision detected)
   */
  static adjustCameraDistanceForCollision(cameraPosition: Vector3, targetPosition: Vector3, maxDistance: number): number {
    if (!GameState.module?.area) {
      return maxDistance;
    }

    const speaker = this.cameraState.speaker.participant;
    const listener = this.cameraState.listener.participant;

    const area = GameState.module.area;
    const raycaster = GameState.raycaster;

    // Calculate direction from target to camera
    const direction = cameraPosition.clone().sub(targetPosition).normalize();

    // Set up raycaster for collision detection
    raycaster.set(targetPosition, direction);
    raycaster.far = maxDistance;

    // Collect walkmesh faces for collision testing
    const aabbFaces: any[] = [];

    // Add room walkmesh faces
    if (speaker.room?.collisionManager?.walkmesh?.aabbNodes?.length) {
      aabbFaces.push({
        object: speaker.room,
        faces: speaker.room.collisionManager.walkmesh.faces
      });
    }

    if (listener.room !== speaker.room) {
      if (listener.room?.collisionManager?.walkmesh?.aabbNodes?.length) {
        aabbFaces.push({
          object: listener.room,
          faces: listener.room.collisionManager.walkmesh.faces
        });
      }
    }

    // Add door walkmesh faces (closed doors only)
    for (let j = 0, jl = area.doors.length; j < jl; j++) {
      const door = area.doors[j];
      if (door?.collisionManager?.walkmesh && !door.isOpen()) {
        aabbFaces.push({
          object: door,
          faces: door.collisionManager.walkmesh.faces
        });
      }
    }

    // Test for collisions and adjust distance (similar to FollowerCamera logic)
    let adjustedDistance = maxDistance;

    for (let k = 0, kl = aabbFaces.length; k < kl; k++) {
      const castableFaces = aabbFaces[k];
      const intersects = castableFaces.object.collisionManager.walkmesh.raycast(raycaster, castableFaces.faces) || [];

      if (intersects.length > 0) {
        for (let i = 0; i < intersects.length; i++) {
          const intersect = intersects[i];
          // If intersection is closer than current distance, adjust it (with 0.75 multiplier like FollowerCamera)
          if (intersect.distance < adjustedDistance) {
            adjustedDistance = intersect.distance * 0.75;
          }
        }
      }
    }

    return adjustedDistance;
  }

  static #eventListeners: Map<string, Function[]> = new Map();
  static addEventListener(type: string, listener: Function){
    let listeners = this.#eventListeners.get(type);
    if(!listeners){
      listeners = [];
      this.#eventListeners.set(type, listeners);
    }
    if(listeners.indexOf(listener) !== -1){
      return;
    }
    listeners.push(listener);
  }

  static removeEventListener(type: string, listener: Function){
    let listeners = this.#eventListeners.get(type);
    if(!listeners || listeners.indexOf(listener) !== -1){
      return;
    }
    if(listeners){
      listeners.splice(listeners.indexOf(listener), 1);
    }
  }

  static dispatchEvent(type: string, ...args: any[]){
    let listeners = this.#eventListeners.get(type);
    if(listeners){
      listeners.forEach(listener => listener(...args));
    }
  }

}
