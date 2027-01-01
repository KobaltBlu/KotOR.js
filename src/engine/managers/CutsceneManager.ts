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
import type { Placeable } from "@engine/module/Placeable";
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
  areDialogParticipantsTogether,
  computeDialogCameraShot,
  dlgAngleToShotType,
  DIALOG_CAMERA_FOV,
  ANIMATED_CAMERA_NEAR,
  ANIMATED_CAMERA_FAR,
  getCameraAnimationName,
  getCutsceneClipName,
  isLoopingDialogStuntAnimation,
  createDialogPseudoRandomState,
  resolveEntryCameraAngle,
  resolveReplyCameraAngle,
  lookupDialogCloseUpExtra,
  resolveAspyrAppearanceCameraOverrides,
  isDialogGameModded,
  isAspyrCarthDialogCameraHack,
  applyAspyrPlaceableCameraHack,
  type DialogCameraShotOptions,
  type DialogPseudoRandomState,
} from "@engine/managers/cutscene/dialogCamera";
import { dialogShotHit, dialogShotHitDistance } from "@engine/managers/cutscene/dialogShotSight";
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
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import { endPlaceableDialogAnimation } from "@engine/module/animation/placeableDialogAnimation";
import {
  isAnimation2DAFlagSet,
} from "@engine/module/animation/animation2daFlag";
import { EngineModeController } from '@engine/runtime/EngineModeController';
import { bagOf, openBag, withBag } from "@engine/multiplayer/bags/guestBags";
import type { Bag } from "@engine/multiplayer/bags/guestBags";
import { rememberGlobals, withTalk } from "@engine/multiplayer/private-talks/privateTalk";

/** SendDialogEntryNode AnimList retry window (0x5dc = 1500ms). */
export const DIALOG_PARTICIPANT_RETRY_MS = 0x5dc;

/** How long Enter and the pad are ignored after a line starts or ends. */
const ACCEPT_HOLD_MS = 750;

export interface DialogParticipantReadyActor {
  participant: string;
  gameObject?: { model?: unknown } | undefined;
  animations?: unknown[] | undefined;
}

export interface DialogParticipantReadyAnim {
  participant: string;
  animation: number;
}

/** How long after a load the module's first conversation line is held. */
const LOAD_DIALOG_HOLD_SECONDS = 1;

export class CutsceneManager {

  static active: boolean = false;
  /**
   * Client allow-dialog-send gate. Cleared for the whole module load so
   * ActionStartConversation can mark dialog active while queuing the first
   * entry until post-load reveal re-enables send (hold release then runs).
   */
  static dialogSendAllowed: boolean = true;
  /** Seconds left before a module that has just loaded lets conversations start; 0 when none is waiting. */
  static dialogSendHold: number = 0;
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
  /** Angles picked for lines and replies that leave theirs open; a repeat keeps its shot. */
  static randomAngles: Map<DLGNode, DLGCameraAngle> = new Map();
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
  /** K1: the reply shots show the party leader instead of the player character. */
  static leaderShownForReplies = false;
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

  /**
   * Enter and the pad's accept do nothing until this time (performance.now), so
   * one press can't skip two lines. Mouse clicks never wait.
   */
  static acceptHeldUntil: number = 0;

  static holdAccept(){
    this.acceptHeldUntil = performance.now() + ACCEPT_HOLD_MS;
  }

  static isAcceptHeld(): boolean {
    return performance.now() < this.acceptHeldUntil;
  }

  /** The reply being handled leads nowhere: the conversation is as good as over. */
  static closing: boolean = false;

  /** A conversation is going on that keeps scripts from opening a store or the galaxy map. */
  static holdsScreens(): boolean {
    return this.active && this.cutsceneMode != CutsceneMode.BARK && !this.closing;
  }

  /** The animation list of the line or picked reply before this one. */
  static previousAnimations: { participant: string; animation: number }[] = [];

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
  /** The creatures in the line's animation list, with the animation each was given and the seconds one play of it has left. */
  static listedAnimations: Map<GameObject, { animation: number; remaining: number }> = new Map();
  /** TSL ActionStartConversation nBarkX/nBarkY (−1 = default layout). */
  static barkScreenX: number = -1;
  static barkScreenY: number = -1;
  /** The conversation was started from any distance, so in K1 its bark stays up at any distance. */
  static ignoreBarkRange: boolean = false;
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

  /**
   * Before the PC takes over a conversation: everyone stops, members 30 m or
   * more behind catch up, and a downed PC gets up. False when the PC is
   * fighting.
   */
  static gatherPartyForDialogSwitch(): boolean {
    const party = GameState.PartyManager.party;
    const player = GameState.PartyManager.Player;
    if(player?.isHostileCombatEngaged?.()) return false;
    const leader = party[0];
    leader?.clearAllActions?.(true);
    for(let i = 1; i < party.length; i++){
      const member = party[i];
      member?.clearAllActions?.(true);
      if(!member?.position || member.position.distanceTo(leader.position) < 30) continue;
      GameState.PartyManager.PlaceJoinedMemberNearLeader(member);
    }
    if(player?.isDead?.()){
      player.isRaisable = true;
      player.addEffect(new GameState.GameEffectFactory.EffectResurrection());
    }
    return true;
  }

  /** Bring the picture back when it was held dark for a conversation. */
  static releaseWorldFadeHold() {
    if(!GameState.holdWorldFadeInForDialog) return;
    GameState.holdWorldFadeInForDialog = false;
    GameState.FadeOverlayManager.FadeIn(
      GameState.FadeOverlayManager.HOLD_WORLD_FADE_IN_LENGTH,
      0, 0, 0,
      GameState.FadeOverlayManager.HOLD_WORLD_FADE_IN_WAIT
    );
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

  /** The conversation belongs to this object; what others pause is not this conversation. */
  static isConversationOwner(object: GameObject): boolean {
    return object === this.owner || object === this.dialog?.owner || object === this.getCurrentOwner();
  }

  /** A queued resume was thrown away: its conversation doesn't wait for it. */
  static releasePause(object: GameObject) {
    if(this.isConversationOwner(object)) this.paused = false;
  }

  /**
   * Pause conversation and set dialog-stop activity bit.
   * @param speaker who pauses; only the conversation's owner can hold it up
   */
  static pauseConversation(speaker?: GameObject) {
    if(!this.active || !this.dialog) return;
    if(speaker && !this.isConversationOwner(speaker)) return;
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
   * @param speaker who resumes; the conversation goes on only if it is theirs
   */
  static resumeConversation(speaker?: GameObject) {
    if(!this.dialog) return;
    if(!speaker || this.isConversationOwner(speaker)) this.paused = false;
    const owner = speaker ?? this.getCurrentOwner();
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
    this.pendingReplyWait = undefined;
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
    this.dialogSendHold = 0;
    this.clearPendingDialog();
    this.clearParticipantRetry();
    this.dialogAnimParticipants = [];
    this.listedAnimations.clear();
    this.dialogNonDependantNames.clear();
    // What the conversation put away or turned down does not stay so in the next module.
    this.showEquippedItemsAfterDialog();
    AudioEngine.engines?.[0]?.stopDuckingMusicAndAmbientSounds?.();
    this.leaderShownForReplies = false;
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
    this.dialogSendHold = 0;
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

  /** A module has just come up: a conversation it opens with starts a second later. */
  static allowDialogSendSoon() {
    this.dialogSendHold = LOAD_DIALOG_HOLD_SECONDS;
  }

  /** Count that second down, in real time. */
  static updateDialogSendHold(delta: number) {
    if(this.dialogSendHold <= 0) return;
    this.dialogSendHold -= delta;
    if(this.dialogSendHold <= 0) this.enableDialogSendAndFlush();
  }

  /**
   * One-line bark display + end (used by startConversation and deferred load flush).
   * The conversation is over once the bubble is up, before the line's own
   * scripts run. A blank line shows no bubble and runs no end scripts.
   */
  static playBarkEntry(entry: DLGNode) {
    this.cutsceneMode = CutsceneMode.BARK;
    entry.initProperties();
    const reply = this.dialog?.getReplyByIndex(entry.replies[0]?.index);
    if(!entry.getCompiledString()){
      this.endConversation(false, false);
      entry.runScripts();
      reply?.runScripts();
      return;
    }
    shareBark(entry, this.barkScreenX, this.barkScreenY);
    GameState.MenuManager.InGameBark.bark(entry, this.barkScreenX, this.barkScreenY, {
      speaker: this.getBarkSpeaker(),
      ignoreRange: this.ignoreBarkRange && GameState.GameKey != GameEngineType.TSL,
    });
    this.endConversation();
    entry.runScripts();
    reply?.runScripts();
  }

  /**
   * A bark comes from the speaker of the first entry in the file, whichever
   * entry is barked (both games do this).
   */
  static getBarkSpeaker(): GameObject | undefined {
    const tag = this.dialog?.getEntryByIndex(0)?.speakerTag;
    if(!tag){ return this.owner; }
    return GameState.GameObjectManager.GetConversationObjectByTag(tag, GameState.PartyManager.party[0]);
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
    return GameState.GameObjectManager.GetConversationObjectByTag(participant, this.owner || this.dialog?.owner);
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

  /** Participants named by their part rather than a tag. A line never waits for them. */
  static readonly DIALOG_ROLE_NAMES = ['player', 'owner', 'npc1', 'npc2'];

  /**
   * Whether everyone the line's animations name by tag is there.
   * StuntList actors need gameObject + model + CUT animations.
   */
  static areRequiredEntryParticipantsReady(entry: DLGNode): boolean {
    if(!entry?.animations?.length){ return true; }
    return this.areRequiredDialogParticipantsReady(entry.animations, {
      isNonDependant: (name) => this.isDialogNonDependant(name)
        || this.DIALOG_ROLE_NAMES.includes(name.toLocaleLowerCase()),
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

  /** Enemies drop every order they get while a conversation is on screen. */
  static holdHostilesDuringDialog(){
    if(!this.active || GameState.Mode !== EngineMode.DIALOG) return;
    const leader = GameState.PartyManager.party[0];
    if(!leader) return;
    for(const creature of GameState.module?.area?.creatures ?? []){
      if(GameState.PartyManager.party.indexOf(creature) >= 0 || creature.isDead()) continue;
      if(!creature.isHostile(leader) || !creature.getCommadable()) continue;
      creature.clearAllActions(true);
    }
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
      // The player character cannot drop out of a fight to take over.
      if(!this.gatherPartyForDialogSwitch()){
        this.pendingPartyDialogSwitch = undefined;
        this.ignoreBarkRange = false;
        this.releaseWorldFadeHold();
        return;
      }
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
    this.listedAnimations.clear();
    this.previousAnimations = [];
    this.closing = false;
    this.acceptHeldUntil = 0;
    this.cameraState.closeUpExtra = 0;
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
    this.leaveStealthForDialog(dialog);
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
    this.dialog.speakers = new Map();
    this.dialogCameraSides = [];
    this.cameraState.shotType = 0;
    this.randomAngles.clear();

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
    if(GameState.MenuManager.MenuContainer?.isVisible?.()) GameState.MenuManager.MenuContainer.close();

    EngineModeController.SetEngineMode(EngineMode.DIALOG);
    // Enemies still in view afterwards count as newly sighted.
    GameState.AutoPauseManager.ClearEnemySighted();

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
  /** Talking ends stealth for the whole party; using a computer, only for its user. */
  static leaveStealthForDialog(dialog: DLGObject){
    if(this.keepStealthInDialog) return;
    if(dialog.getConversationType() != DLGConversationType.COMPUTER){
      this.unstealthPartyForDialog();
    }
    for(const talker of [this.owner, this.listener]){
      if(isCreature(talker) && talker.stealthMode) (talker as Creature).setStealthMode(false);
    }
  }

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
   * With UnequipItems / UnequipHItem, everyone puts their things away with the
   * first line or list of replies they take part in.
   */
  static applyDialogUnequipFlags(node: DLGNode, others: (GameObject | undefined)[]){
    if(!this.unequipItems && !this.unequipHeadItem){ return; }
    const listed = (node.animations || []).map((a) => a.participant ? this.resolveDialogParticipantObject(a.participant) : undefined);
    for(const object of [...others, ...listed]){
      if(isCreature(object)){ this.hideEquippedItemsForDialog(object as Creature); }
    }
  }

  /**
   * Stash + unequip for dialog (HideEquippedItems). Tracks creatures for
   * restore at endConversation.
   */
  static hideEquippedItemsForDialog(creature: Creature){
    if(!creature || (!this.unequipItems && !this.unequipHeadItem)) return;
    if(this.dialogUnequippedCreatures.includes(creature)) return;
    if(typeof creature.hideEquippedItemsForDialog === 'function'){
      creature.hideEquippedItemsForDialog(this.unequipItems, this.unequipHeadItem);
      this.dialogUnequippedCreatures.push(creature);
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
      GameState.MenuManager.InGameDialog.updateTextPosition(true);
    }
    const entryIndex = this.dialog.getNextEntryIndex(entryLinks);
    return this.dialog.getEntryByIndex(entryIndex);
  }

  /**
   * Whether the player may skip what is being said now: the line, or the pause
   * a blank reply makes before the next one.
   */
  static isLineSkippable(): boolean {
    if(this.dialog?.skippable === false) { return false; }
    const node = this.pendingReplyWait?.reply ?? this.currentEntry;
    return !!node && node.skippable !== false;
  }

  /** Whether a skip would do something at this moment. */
  static canSkipNow(): boolean {
    if(!this.active || !this.isListening || this.paused) { return false; }
    if(!this.isLineSkippable() || this.isWaitingForBars()) { return false; }
    if(this.pendingReplyWait) { return true; }
    return !this.currentEntry.checkList.isSkipped && !this.currentEntry.repliesShown;
  }

  /** Skip the line being spoken, or cut short the pause of a blank reply. */
  static playerSkip(): void {
    if(!this.active || !this.isListening) { return; }
    if(isMultiplayerGuest()) {
      // A line can be over here and still go on for the host, who knows what can be skipped.
      isTalkShared(TalkMove.Skip);
      return;
    }
    const wait = this.pendingReplyWait;
    if(!wait) {
      this.playerSkipEntry(this.currentEntry);
      return;
    }
    if(!this.canSkipNow() || isTalkShared(TalkMove.Skip)) { return; }
    this.pendingReplyWait = undefined;
    this.showEntry(wait.entry);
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
    if(this.isWaitingForBars()){ return; }
    if(isTalkShared(TalkMove.Skip)) return;
    this.currentEntry.checkList.isSkipped = true;
    this.audioEmitter.stop();
    this.currentEntry.resetLIP();
    this.showReplies(this.currentEntry);
  }

  /** The first line is not on screen, and cannot be skipped, until the black bars are in. */
  static isWaitingForBars(): boolean {
    if(this.dialog?.getConversationType() == DLGConversationType.COMPUTER){ return false; }
    const menu = GameState.MenuManager.InGameDialog;
    return !!menu?.canLetterbox && !menu.letterBoxed;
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
    if(GameState.VideoManager?.isBusy?.()){
      // The reply's script plays a movie: the next line comes after it.
      this.state = ConversationState.LISTENING_TO_SPEAKER;
      this.currentReplies = [];
      this.pendingAdvance = true;
      this.pendingEntry = entry;
      return;
    }
    // SendDialogEntryNode — wait for required AnimList objects.
    if(!this.tryBeginEntryParticipants(entry, forceParticipantReady)){
      return;
    }
    this.clearPendingDialog();
    this.holdAccept();
    const lastEntry = this.lastDialogEntry;
    this.currentEntry = entry;
    this.lastDialogEntry = entry;
    this.currentEntry.repliesShown = false;
    entry.initProperties();
    this.applyDialogUnequipFlags(entry, [entry.speaker, entry.listener, GameState.PartyManager.party[0]]);

    // HandleDialogEntry: release module-load hold with StartGlobalFade(1, 0, 1)
    if(GameState.holdWorldFadeInForDialog){
      GameState.holdWorldFadeInForDialog = false;
      GameState.FadeOverlayManager.FadeIn(
        GameState.FadeOverlayManager.HOLD_WORLD_FADE_IN_LENGTH,
        0, 0, 0,
        GameState.FadeOverlayManager.HOLD_WORLD_FADE_IN_WAIT
      );
    }

    const isComputer = this.dialog.getConversationType() == DLGConversationType.COMPUTER;
    const isComputerCameraEntry = isComputer && entry.cameraAngle == DLGCameraAngle.ANGLE_PLACEABLE_CAMERA;
    const leavesComputerCamera = this.computerCameraPanel && !isComputerCameraEntry;
    this.computerCameraPanel = isComputerCameraEntry;
    this.state = ConversationState.LISTENING_TO_SPEAKER;
    if (GameState.Mode != EngineMode.DIALOG)
      return;
    if(isComputerCameraEntry){
      this.applyComputerVideoEffect(entry);
    }else if(leavesComputerCamera){
      this.clearVideoEffect();
    }
    this.lastSpokenString = entry.getCompiledString();
    if(this.dialog.getConversationType() == DLGConversationType.COMPUTER){
      GameState.MenuManager.InGameComputer.setEntry(entry);
      GameState.MenuManager.InGameComputer.setDialogMode(ConversationState.LISTENING_TO_SPEAKER);
    }else{
      GameState.MenuManager.InGameDialog.setDialogMode(ConversationState.LISTENING_TO_SPEAKER);
    }

    entry.updateJournal();

    //participant animations
    this.setEntryAnimations(entry);

    if(this.dialog.getConversationType() != DLGConversationType.COMPUTER) this.clearDialogLooks(lastEntry);
    this.faceConversationPartners();

    // Node delay (SendDialogEntry / SetDialogDelay) — seconds → ms
    const delaySec = this.computeEntryDelaySeconds(entry);
    entry.setNodeDelay(delaySec * 1000);
    //Node camera
    this.setEntryCamera(entry);

    //scripts
    entry.runScripts();
    this.frameNewShot();

    // Which replies there are is settled once the line is over.
    this.currentReplies = [];

    // GetStartEntryOneLiner + SendDialogEntry alien take append
    if(this.dialogAlienVOPrng){
      const take = advanceAlienVOTake(this.dialogAlienVOPrng);
      entry.applyAlienVOTake(take);
    }

    //vo
    if(GameState.VideoManager?.isBusy?.()){
      void this.playVoiceAfterMovies(entry);
    }else{
      entry.playVoiceOver(this.audioEmitter);
    }

    if(this.dialog.getConversationType() == DLGConversationType.COMPUTER){
      GameState.MenuManager.InGameComputer.setReplies([]);
    }
    pushDialogSnapshotToDebugger();
  }

  /** A line whose own script plays a movie is spoken once that is over. */
  static async playVoiceAfterMovies(entry: DLGNode){
    await GameState.VideoManager.whenIdle();
    if(!this.active || this.currentEntry !== entry || GameState.loadingModule) return;
    entry.playVoiceOver(this.audioEmitter);
  }

  /**
   * Speaker and listener look at each other. Computers have no one to look
   * at, and animated scenes place their actors' bodies themselves.
   */
  static faceConversationPartners(){
    if(this.dialog.getConversationType() == DLGConversationType.COMPUTER) return;
    const { speaker, listener } = this.currentEntry;
    for(const [actor, partner] of [[listener, speaker], [speaker, listener]]){
      if(!isCreature(actor)) continue;
      const creature = actor as Creature;
      if(
        this.cutsceneMode == CutsceneMode.DIALOG && isGameObject(partner) &&
        !creature.lockDialogOrientation && creature.orientOnClick !== false
      ){
        creature.faceInDialog(partner);
      }else{
        creature.lookAt(partner);
      }
    }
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
      // Silent lines with wait flags are held by those alone.
      if(entry.noReadingTime){
        return 0.01;
      }
      // The reading time counts in whole seconds, and is at least 0.01.
      return Math.max(0.01, Math.trunc(DLGNode.estimateSpokenTimeSeconds(entry.getCompiledString())));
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

  /** Take the full-screen look off for a new shot. TSL leaves one a script switched on. */
  static clearVideoEffect(){
    const effects = GameState.VideoEffectManager;
    if(GameState.GameKey == GameEngineType.TSL && effects.setByScript){ return; }
    effects.SetVideoEffect(-1);
  }

  /** The look of a computer's live feed. KotOR keeps the current one for a feed that asks for none. */
  static applyComputerVideoEffect(node: DLGNode){
    const effect = this.resolveComputerCamVidEffect(node);
    if(effect != -1){
      GameState.VideoEffectManager.SetVideoEffect(effect);
    }else if(GameState.GameKey == GameEngineType.TSL){
      this.clearVideoEffect();
    }
  }

  /**
   * The full-screen look of a new shot. KotOR looks only at placed cameras,
   * which keep the current look unless they name one; every other shot clears
   * it. In TSL any shot can name a look, and one that doesn't clears it.
   */
  static applyShotVideoEffect(node: DLGNode, angle: DLGCameraAngle){
    if(this.dialog?.getConversationType() == DLGConversationType.COMPUTER){ return; }
    const isTSL = GameState.GameKey == GameEngineType.TSL;
    const isPlaced = angle == DLGCameraAngle.ANGLE_PLACEABLE_CAMERA;
    if(node.camVidEffect >= 0 && (isTSL || isPlaced)){
      GameState.VideoEffectManager.SetVideoEffect(node.camVidEffect);
    }else if(isTSL || !isPlaced){
      this.clearVideoEffect();
    }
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
   * @param sound - Play the click; a mouse click on the row has its own
   */
  static selectReplyAtIndex(index: number, sound: boolean = true) {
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
    if(sound && !this.paused){
      GameState.guiAudioEmitter?.playSoundFireAndForget('gui_click');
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
    const gestures = this.getReplyGestures(reply);
    this.previousAnimations = reply.animations ?? [];
    this.closing = !reply.entries?.length;
    reply.updateJournal();
    reply.runScripts();
    const entry = this.getNextEntry(reply.entries);
    if(entry){
      this.showEntry(entry);
    }else{
      this.endConversation();
    }
    this.playReplyGestures(gestures, entry);
  }

  /**
   * The gestures of a reply the player picked. The next line follows at once and
   * settles everyone again, so only animations that play once are ever seen.
   */
  static getReplyGestures(reply: DLGNode): { actor: GameObject; animation: number }[] {
    if(this.cutsceneMode == CutsceneMode.ANIMATED || !reply.animations?.length || !reply.getCompiledString()){
      return [];
    }
    const gestures: { actor: GameObject; animation: number }[] = [];
    for(const { participant, animation } of reply.animations){
      const row = this.getDialogAnimationRow(animation);
      if(!row || !isAnimation2DAFlagSet(row.fireforget) || !isAnimation2DAFlagSet(row.dialog)){ continue; }
      const actor = participant ? this.resolveDialogParticipantObject(participant) : undefined;
      if(actor){ gestures.push({ actor, animation }); }
    }
    return gestures;
  }

  /** Play a picked reply's gestures over the next line, or on past the end of the conversation. */
  static playReplyGestures(gestures: { actor: GameObject; animation: number }[], entry: DLGNode | undefined) {
    for(const { actor, animation } of gestures){
      if(!this.canPlayDialogAnimations(actor)){ continue; }
      if(entry?.animations?.some((a) => a.participant && this.resolveDialogParticipantObject(a.participant) === actor)){ continue; }
      if(!this.active && isCreature(actor)){
        (actor as Creature).setAnimationState(animation);
        continue;
      }
      const clip = actor.animationConstantToAnimation(animation);
      if(clip){ actor.dialogPlayAnimation(clip); }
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
    this.holdAccept();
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

    for(const node of available){
      this.applyDialogUnequipFlags(node, [node.listenerTag ? this.resolveDialogParticipantObject(node.listenerTag) : undefined]);
    }
    this.resolveReplyAngles(available);

    const reply = available[0];
    const isContinueDialog = available.length == 1 && reply.isContinueDialog();
    const isEndDialog = available.length == 1 && reply.isEndDialog();

    //End Dialog
    if (isEndDialog) {
      // Blank replies picked for the player count as chosen: quest and plot XP first.
      this.closing = true;
      reply.updateJournal();
      reply.runScripts();
      this.endConversation();
      return;
    }

    // Continue Dialog — also auto-advance when every available reply is a continue
    // (blank PC nodes); otherwise index filtering would show an empty list.
    const selectable = available.filter((r) => !r.isContinueDialog());
    if (isContinueDialog || (selectable.length == 0 && available.every((r) => r.isContinueDialog()))) {
      this.startReplyFade(reply);
      reply.updateJournal();
      reply.runScripts();
      const nextEntry = this.getNextEntry(reply.entries);
      if(nextEntry){
        this.waitForBlankReply(reply, nextEntry);
      }else{
        this.endConversation();
      }
      return;
    }

    if(!selectable.length){
      // Available replies were end-nodes only (empty text, no entries).
      this.closing = true;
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
      this.frameNewShot();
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

  /** The next line, held back until the blank reply before it has finished. */
  static pendingReplyWait: { reply: DLGNode; entry: DLGNode; remainingMs: number } | undefined = undefined;

  /** A blank reply picked for the player plays its fade; a reply the player picks does not. */
  static startReplyFade(reply: DLGNode) {
    if(!reply.fade?.type){ return; }
    reply.fade.started = false;
    reply.processFadeOverlay();
  }

  /**
   * A blank reply holds the next line back for its wait flags, and for its
   * delay when it waits for sound. Animated cutscenes keep only the delay.
   */
  static waitForBlankReply(reply: DLGNode, entry: DLGNode) {
    const waitsForSound = (reply.waitFlags & DLGNode.WAIT_VOICE) !== 0;
    const delay = reply.delay >>> 0;
    const remainingMs = waitsForSound && delay !== DLGNode.DELAY_UNSET ? delay * 1000 : 0;
    if(remainingMs <= 0 && !this.isReplyWaiting(reply)){
      this.showEntry(entry);
      return;
    }
    this.state = ConversationState.LISTENING_TO_SPEAKER;
    this.currentReplies = [];
    this.pendingReplyWait = { reply, entry, remainingMs };
  }

  /** Whether the camera, animation or fade a blank reply waits for is still going. */
  static isReplyWaiting(reply: DLGNode): boolean {
    if(this.cutsceneMode == CutsceneMode.ANIMATED){ return false; }
    if((reply.waitFlags & DLGNode.WAIT_FADE) && !GameState.FadeOverlayManager.isFadeDone()){
      return true;
    }
    if((reply.waitFlags & DLGNode.WAIT_ANIM) && this.isListedAnimationPlaying()){
      return true;
    }
    return !!(reply.waitFlags & DLGNode.WAIT_CAMERA)
      && this.cameraState.mode == CameraMode.ANIMATED
      && !!this.dialog.animatedCamera?.animationManager?.currentAnimation;
  }

  static tickReplyWait(delta: number = 0) {
    const wait = this.pendingReplyWait;
    if(!wait){ return; }
    wait.remainingMs -= delta * 1000;
    if(wait.remainingMs > 0 || this.isReplyWaiting(wait.reply)){ return; }
    this.pendingReplyWait = undefined;
    this.showEntry(wait.entry);
  }

  /**
   * Objects whose end-dialogue script runs when a conversation ends.
   *
   * A bark tells only its owner. A conversation that ends normally tells every
   * creature (party included) and placeable in the owner's area, not only its
   * speakers: bystanders the conversation turned hostile start their fight from
   * that script. An aborted conversation tells no one.
   */
  static collectEndDialogTargets(speakers: GameObject[], wasBark: boolean, aborted: boolean): GameObject[] {
    if(aborted){
      return [];
    }
    if(wasBark){
      return speakers.slice(0, 1);
    }
    const targets = speakers.slice();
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
    this.dialogCameraSides = [];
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
    this.closing = false;
    this.paused = false;
    this.replySelectLocked = false;
    this.clearPendingDialog();
    this.clearParticipantRetry();
    this.dialogAnimParticipants = [];
    this.listedAnimations.clear();
    this.clearDialogLooks(this.lastDialogEntry);
    this.barkScreenX = -1;
    this.barkScreenY = -1;
    this.ignoreBarkRange = false;
    this.dialogNonDependantNames.clear();
    this.leaderShownForReplies = false;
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
    if(!wasBark) GameState.FollowerCamera?.returnFromConversation?.();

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
   * creatures keep their pose. A placeable goes back to its own state's.
   */
  static resetDialogIdleAnimations(actors: GameObject[]) {
    for(let i = 0; i < actors.length; i++){
      const actor = actors[i];
      if(isPlaceable(actor)){
        endPlaceableDialogAnimation(actor);
        continue;
      }
      if(!isCreature(actor) || !this.canPlayDialogAnimations(actor)){ continue; }
      const creature = actor as Creature;
      creature.dialogAnimation = null;
      if(creature.animationState?.index !== ModuleCreatureAnimState.PAUSE){
        creature.setAnimationState(ModuleCreatureAnimState.PAUSE);
      }
    }
  }

  /** The speaker and listener of a line that is over stop watching each other. */
  static clearDialogLooks(entry: DLGNode | undefined) {
    for(const actor of [entry?.speaker, entry?.listener]){
      if(isCreature(actor)){ (actor as Creature).lookAt?.(undefined); }
    }
  }

  /** Everyone an entry's AnimList names, as far as they are in the scene. */
  static getListedParticipants(entry: DLGNode): Set<GameObject> {
    const listed = new Set<GameObject>();
    for(const { participant } of entry.animations || []){
      if(!participant){ continue; }
      const stunt = this.dialog?.stuntActors?.get(participant.toLocaleLowerCase())?.gameObject;
      const actor = isGameObject(stunt) ? stunt : this.resolveDialogParticipantObject(participant);
      if(actor){ listed.add(actor); }
    }
    return listed;
  }

  /**
   * Play an entry's AnimList. StuntList participants play CUT clips from
   * their stunt model in both animated cutscenes and normal dialogs; other
   * participants resolve PLAYER / OWNER / NPC1 / NPC2 before tags.
   */
  static playParticipantAnimations(
    entry: DLGNode,
    carriesOn: (actor: GameObject, participant: { participant: string; animation: number }) => boolean = () => false
  ) {
    for (let i = 0; i < entry.animations.length; i++) {
      const participant = entry.animations[i];
      if(!participant.participant){ continue; }
      const stuntKey = participant.participant.toLocaleLowerCase();
      if (this.dialog?.stuntActors.has(stuntKey)) {
        const stuntObject = this.dialog.stuntActors.get(stuntKey)?.gameObject;
        if(stuntObject && carriesOn(stuntObject, participant)){ continue; }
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
      if(carriesOn(actor, participant)){ continue; }
      if (participant.animation >= 10000) {
        if (actor.animationConstantToAnimation(participant.animation)) {
          this.beginListedAnimation(actor, participant.animation);
          this.playDialogCreatureAnimation(actor, participant.animation);
        } else {
          console.error('Anim', participant.animation);
        }
      }else{
        const anim = this.getDialogAnimation(participant.animation);
        if (anim) {
          this.registerDialogAnimParticipant(actor);
          this.beginListedAnimation(actor, participant.animation);
          actor.dialogPlayAnimation(anim);
        } else {
          console.error('Anim', participant.animation);
        }
      }
    }
  }

  /** The line before lists the same animation for them: they carry on with it instead of starting over. */
  static isAnimationRepeated(participant: { participant: string; animation: number }): boolean {
    const name = participant.participant.toLocaleLowerCase();
    const last = this.previousAnimations.find((listed) => (listed.participant || '').toLocaleLowerCase() == name);
    return last?.animation === participant.animation;
  }

  /** Note a listed creature's animation. It idles under a cutscene clip, and once that is over. */
  static beginListedAnimation(actor: GameObject, animation: number) {
    if(!isCreature(actor)){ return; }
    (actor as Creature).lookAt?.(undefined);
    this.listedAnimations.set(actor, { animation, remaining: actor.getAnimationLength?.(animation) || 0 });
    if(animation < 10000 && this.canPlayDialogAnimations(actor)){
      (actor as Creature).setAnimationState(ModuleCreatureAnimState.PAUSE);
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
      if(!isCreature(actor.gameObject) && !isPlaceable(actor.gameObject)){
        const live = this.resolveDialogParticipantObject(participant.participant);
        if(isCreature(live) || isPlaceable(live)){
          actor.gameObject = live;
          live.setCutsceneMode(true);
        }else{
          if(!this.isDialogNonDependant(participant.participant)){
            console.warn('CutsceneManager: dialog missing stunt participant', participant.participant);
          }
          return;
        }
      }
      const creature = actor.gameObject as Creature | Placeable;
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
        this.beginListedAnimation(creature, participant.animation);
        if(isCreature(creature)){
          creature.dialogPlayOdysseyAnimation(odysseyAnimation, participant.animation);
        }else{
          creature.dialogAnimation = { animation: odysseyAnimation, data: this.getDialogAnimation(participant.animation), started: false };
        }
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
   * Pose everyone for a line, in animated cutscenes too. Whoever took part in
   * the last line idles again unless this one lists them; then the listed
   * animations play, and a speaker or listener the line doesn't list talks or
   * listens.
   * @param entry - The entry to set the participant animations for
   */
  static setEntryAnimations(entry: DLGNode) {
    const listed = this.getListedParticipants(entry);
    this.resetDialogIdleAnimations(this.dialogAnimParticipants.filter((actor) => !listed.has(actor)));
    const lastActors = this.dialogAnimParticipants;
    const lastListed = new Map(this.listedAnimations);
    this.dialogAnimParticipants = [];
    this.listedAnimations.clear();

    this.playParticipantAnimations(entry, (actor, participant) => {
      if(!lastActors.includes(actor) || !this.isAnimationRepeated(participant)){ return false; }
      this.registerDialogAnimParticipant(actor);
      const listedLast = lastListed.get(actor);
      if(listedLast){ this.listedAnimations.set(actor, listedLast); }
      return true;
    });
    this.previousAnimations = entry.animations;

    const { speaker, listener } = this.currentEntry;
    if(isCreature(listener) && !listed.has(listener) && this.canPlayDialogAnimations(listener)){
      this.playDialogCreatureAnimation(listener, this.getDialogListenAnimation(listener));
    }
    if(isCreature(speaker) && !listed.has(speaker) && this.canPlayDialogAnimations(speaker)){
      this.playDialogCreatureAnimation(speaker, this.getDialogTalkAnimation(speaker));
    }
  }

  /** The cutscene clip an actor plays for an animation id. */
  static getCUTAnimationName(index = 0) {
    return getCutsceneClipName(index);
  }

  /**
   * Get the dialog animation
   * @param index - The index of the animation
   * @returns The dialog animation
   */
  static getDialogAnimation(index = 0): any {
    console.log('GetDialogAnimation', index);
    if (index >= 1000 && index < 10000) {
      const name = getCutsceneClipName(index);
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
    let angle = this.randomAngles.get(entry) ?? entry.cameraAngle;
    if(this.dialogCameraPrng){
      angle = resolveEntryCameraAngle(angle, this.dialogCameraPrng);
      if(entry.cameraAngle == DLGCameraAngle.ANGLE_RANDOM){ this.randomAngles.set(entry, angle); }
    }else if(angle == DLGCameraAngle.ANGLE_RANDOM){
      angle = DLGCameraAngle.ANGLE_SPEAKER_BEHIND_PLAYER;
    }
    const fov = entry.camFieldOfView;
    const cameraAnimation = entry.cameraAnimation;
    this.cameraState.camHeightOffset = entry.camHeightOffset ?? 0;
    this.cameraState.tarHeightOffset = entry.tarHeightOffset ?? 0;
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
    if(angle != DLGCameraAngle.ANGLE_FOCUS_PLAYER){ this.applyShotVideoEffect(entry, angle); }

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
    this.holdCloseUp(angle == DLGCameraAngle.ANGLE_SPEAKER ? this.resolveCloseUpExtra(entry, entry.speaker) : 0);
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
   * Every list of replies moves the random angles on, a single blank one too,
   * and settles the angle of those that leave it open.
   */
  static resolveReplyAngles(replies: DLGNode[]){
    if(!this.dialogCameraPrng){ return; }
    const angle = resolveReplyCameraAngle(DLGCameraAngle.ANGLE_RANDOM, this.dialogCameraPrng);
    for(const reply of replies){
      if(reply.cameraAngle == DLGCameraAngle.ANGLE_RANDOM && !this.randomAngles.has(reply)){
        this.randomAngles.set(reply, angle);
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
      || (this.leaderShownForReplies ? GameState.PartyManager.party[0] : undefined)
      || GameState.PartyManager.getActivePlayer?.()
      || (this.listener && this.listener.isPM ? this.listener : undefined)
      || GameState.PartyManager.party[0]
      || this.listener;

    const isComputerCameraReply =
      this.dialog?.getConversationType() == DLGConversationType.COMPUTER
      && reply.cameraAngle == DLGCameraAngle.ANGLE_PLACEABLE_CAMERA;
    if(isComputerCameraReply){
      this.computerCameraPanel = true;
      this.applyComputerVideoEffect(reply);
    }

    let angle = this.randomAngles.get(reply) ?? reply.cameraAngle;
    if(angle == DLGCameraAngle.ANGLE_RANDOM){
      angle = DLGCameraAngle.ANGLE_SPEAKER_BEHIND_PLAYER;
    }

    this.cameraState.camHeightOffset = reply.camHeightOffset ?? 0;
    this.cameraState.tarHeightOffset = reply.tarHeightOffset ?? 0;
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
    this.applyShotVideoEffect(reply, angle);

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
    this.holdCloseUp(angle == DLGCameraAngle.ANGLE_SPEAKER ? this.resolveCloseUpExtra(reply, player) : 0);
  }

  /**
   * A close-up steps back to make room for the speaker's gesture, and stays as
   * far back for the close-ups that follow until one needs no room.
   */
  static holdCloseUp(range: number){
    if(Math.abs(range) < 0.001){
      this.cameraState.closeUpExtra = 0;
    }else if(!((this.cameraState.closeUpExtra ?? 0) > 0)){
      this.cameraState.closeUpExtra = range;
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
    let animId: number = ModuleCreatureAnimState.TALK_NORMAL;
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
    this.cameraState.shotType = 0;
    this.cameraState.cameraAnimation = nCamera;
    // A shot without an angle of its own keeps the one in use.
    const previousFOV = (GameState.currentCamera as PerspectiveCamera | undefined)?.fov;
    GameState.currentCamera = GameState.camera_animated;
    // SetAnimatedCamera SetClipDist(0.1, 10000)
    GameState.camera_animated.near = ANIMATED_CAMERA_NEAR;
    GameState.camera_animated.far = ANIMATED_CAMERA_FAR;
    GameState.camera_animated.fov = nFOV > 0 ? nFOV : previousFOV || DIALOG_CAMERA_FOV;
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
    // A two-shot right after another keeps everything about the first one.
    // Any other new shot is checked for obstacles when it is first framed.
    const shotType = dlgAngleToShotType(this.cameraState.cameraAngle);
    if(shotType !== 3 || this.cameraState.shotType !== 3){
      this.cameraState.shotBlocked = undefined;
    }
    this.cameraState.shotType = shotType;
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
    this.cameraState.shotType = 6;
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

    // A line held back by a movie.
    this.flushPendingDialog();

    // SendDialogEntryNode retry — before current-entry WaitFlags tick.
    this.tickParticipantRetry(delta);

    // The line just sent may have ended the conversation.
    if(!this.dialog) return;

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
    this.holdHostilesDuringDialog();

    for(const listed of this.listedAnimations.values()){
      listed.remaining -= delta;
    }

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

    this.tickReplyWait(delta);

    // UpdateDialog — flush deferred advance once unpaused.
    this.flushPendingDialog();
  }

  /** A line that waits for animation is held until its listed animations are over. */
  static pollParticipantAnimationWait() {
    const entry = this.currentEntry;
    if(!entry?.checkList) return;
    if((entry.waitFlags & DLGNode.WAIT_ANIM) === 0) return;
    if(entry.checkList.participantAnimationComplete) return;

    entry.checkList.participantAnimationComplete = !this.isListedAnimationPlaying();
  }

  /**
   * Whether the line's animation list is still playing. K1 waits for the last
   * creature to finish, TSL only for the first.
   */
  static isListedAnimationPlaying(): boolean {
    const playing = [...this.listedAnimations.keys()].map((actor) => this.isDialogAnimationPlaying(actor));
    if(!playing.length){ return false; }
    return GameState.GameKey == GameEngineType.TSL ? !playing.includes(false) : playing.includes(true);
  }

  /**
   * Whether a creature is still in the animation the line gave it. One that
   * loops counts for as long as the creature holds it.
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
        return true;
      }
      // Non-classified dialog clip still playing
      if(da.animation && creature.model?.animationManager?.currentAnimation === da.animation){
        return true;
      }
      return false;
    }
    // Gestures play as the creature's own animation state.
    const listed = this.listedAnimations.get(obj);
    if(!listed || creature.animationState?.index !== listed.animation){ return false; }
    const row = this.getDialogAnimationRow(listed.animation);
    if(!row || !isAnimation2DAFlagSet(row.dialog)){ return false; }
    if(isAnimation2DAFlagSet(row.looping)){ return true; }
    return isAnimation2DAFlagSet(row.fireforget) && listed.remaining > 0;
  }

  /** The dialoganimations.2da row of an animation constant. */
  static getDialogAnimationRow(animation: number): any {
    if(animation < 10000){ return undefined; }
    return GameState.TwoDAManager.datatables.get('dialoganimations')?.getByID(animation - 10000);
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

  /** Leave a computer's live feed for its interface while the PC chooses. True when there was one to leave. */
  static returnToComputer(): boolean {
    if(!this.active || this.state != ConversationState.WAITING_FOR_PC_CHOICE || !this.computerCameraPanel) return false;
    this.computerCameraPanel = false;
    this.clearVideoEffect();
    this.syncComputerPanels(true);
    return true;
  }

  /**
   * Enter / accept: skip the line being spoken; while the PC chooses, leave a
   * computer live feed for the interface (its replies are there), else pick
   * the highlighted reply (the first when none is highlighted).
   */
  static playerAccept(): void {
    if(!this.active || this.isAcceptHeld()) return;
    if(this.isListening){
      this.playerSkip();
      return;
    }
    if(this.state != ConversationState.WAITING_FOR_PC_CHOICE) return;
    if(this.dialog?.getConversationType() == DLGConversationType.COMPUTER){
      if(this.returnToComputer()) return;
      GameState.MenuManager.InGameComputer.acceptHighlightedReply();
    }else{
      GameState.MenuManager.InGameDialog.triggerControllerAPress();
    }
  }

  /**
   * Put the camera where the shot just set wants it. A line changes after the
   * camera's turn in the frame, and its poses show in that same frame: left to
   * the next update, they would be drawn once from the shot before.
   */
  static frameNewShot() {
    // The conversation may be over: a line's own script can end it.
    if(!this.dialog || !this.active || this.cutsceneMode == CutsceneMode.BARK) return;
    const state = this.cameraState;
    if(state.mode == CameraMode.ANIMATED){
      this.updateAnimatedCamera(0);
      return;
    }
    if(state.mode != CameraMode.DIALOG) return;
    // What is in the way, and the side that follows from it, is settled by the
    // next update, once everyone has taken the pose of the new line.
    const { shot, shotBlocked, dialogCamSide } = state;
    const sides = this.dialogCameraSides.slice();
    this.updateDialogShot();
    Object.assign(state, { shot, shotBlocked, dialogCamSide });
    this.dialogCameraSides = sides;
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
        // The shot, and with it the message, stays while the replies are listed.
        const camVid = (this.currentEntry ?? this.lastDialogEntry)?.camVidEffect ?? -1;
        GameState.MenuManager.InGameComputerCam.setLiveFeedVisible(
          this.isComputerLiveFeedVisible(camVid)
        );
      }
      return;
    }

    if (this.cameraState.mode == CameraMode.DIALOG) this.updateDialogShot();
  }

  /** Frame the pair of the current shot where they stand now. */
  static updateDialogShot() {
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

    // Angle 5 holds the framing it had.
    if(this.cameraState.cameraAngle != DLGCameraAngle.ANGLE_FOCUS_PLAYER){
      this.applyDialogCameraShot(dlgAngleToShotType(this.cameraState.cameraAngle));
    }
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
  static #tmpDialogCamBetween = new Vector3();

  /** Side of each speaker and listener pair framed so far in this conversation. */
  static dialogCameraSides: { speaker: GameObject; listener: GameObject; side: number }[] = [];
  static readonly DIALOG_CAMERA_SIDE_LIMIT = 4;

  /**
   * Frame the camera's speaker and listener on camera_dialog. Whether something
   * blocks the shot is checked once, when it is first framed; a blocked shot is
   * a close-up from then on, until the next shot is set. With OldHitCheck it
   * keeps its framing, and the camera stops short of whatever is in the way.
   */
  static applyDialogCameraShot(shotType: number){
    if(!this.cameraState.shot || this.cameraState.shotBlocked === undefined){
      this.cameraState.shot = {
        speaker: this.cameraState.speaker.participant,
        listener: this.cameraState.listener.participant,
        camHeightOffset: this.cameraState.camHeightOffset ?? 0,
        tarHeightOffset: this.cameraState.tarHeightOffset ?? 0,
      };
    }
    const {
      speaker: speakerObj, listener: listenerObj,
      camHeightOffset: heightBias, tarHeightOffset: focusHeightBias,
    } = this.cameraState.shot;
    const sp = this.getDialogFramingPosition(speakerObj);
    const lp = this.getDialogFramingPosition(listenerObj);
    let closeUpExtra = 0;
    if((shotType | 0) === 1){
      closeUpExtra = this.cameraState.closeUpExtra ?? 0;
    }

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

    const framing = {
      heightBias, focusHeightBias,
      lookFractionOverride: aspyr.lookFraction,
      pullBackOverride: aspyr.pullBack,
      yawOverrideDeg: aspyr.angleDeg,
    };
    const frame = () => computeDialogCameraShot(
      shotType, sp, lp,
      this.#tmpDialogCamPos, this.#tmpDialogCamLook,
      {
        ...framing, closeUpExtra,
        side: this.cameraState.dialogCamSide,
        collided: this.cameraState.shotBlocked,
        standingHeights: this.getDialogStandingHeights(speakerObj, listenerObj),
      }
    );
    if(this.cameraState.shotBlocked === undefined){
      this.cameraState.dialogCamSide = this.getDialogCameraSide(speakerObj, listenerObj, sp, lp, framing);
      frame();
      this.cameraState.shotBlocked = areDialogParticipantsTogether(sp, lp)
        || this.countDialogCameraHits(shotType, this.#tmpDialogCamPos, sp, lp) > 0;
    }
    frame();
    if(this.dialog?.oldHitCheck && this.cameraState.shotBlocked){
      this.stopDialogCameraShort(this.#tmpDialogCamPos, this.#tmpDialogCamLook, speakerObj, listenerObj);
    }

    const fov = this.cameraState.camFieldOfView;
    GameState.camera_dialog.fov =
      (typeof fov === 'number' && fov > 0) ? fov : DIALOG_CAMERA_FOV;
    GameState.camera_dialog.position.copy(this.#tmpDialogCamPos);
    // Control: YawPitchRoll from GetCameraParameters quat
    // (not Node.lookAt, which can introduce non-Aurora roll).
    this.applyDialogCameraLookAt(this.#tmpDialogCamPos, this.#tmpDialogCamLook);
    GameState.camera_dialog.updateProjectionMatrix();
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
   * Framing point for dialog shots: where someone stands with OldHitCheck,
   * otherwise their CAMERAHOOK (with height fallback).
   */
  static getDialogFramingPosition(obj: GameObject): Vector3 {
    return (this.dialog?.oldHitCheck ? obj.position : obj.getCameraHookPosition()).clone();
  }

  static getDialogStandingHeights(speaker: GameObject, listener: GameObject): { speaker: number; listener: number } | undefined {
    if(!this.dialog?.oldHitCheck){ return undefined; }
    return { speaker: speaker.getCameraHeight(), listener: listener.getCameraHeight() };
  }

  /** Put the camera a tenth of a unit in front of the first thing between it and the point it looks at. */
  static stopDialogCameraShort(pos: Vector3, look: Vector3, speaker: GameObject, listener: GameObject){
    const distance = dialogShotHitDistance(
      GameState.module?.area, GameState.PartyManager.party, look, pos, [speaker, listener]
    );
    if(distance === undefined){ return; }
    pos.sub(look).normalize().multiplyScalar(distance - 0.1).add(look);
  }

  /**
   * The side to frame a pair from. Up to four pairs keep the side first picked
   * for them, and the same pair the other way round gets the other side, so the
   * camera stays on one side of the two between lines and replies.
   */
  static getDialogCameraSide(speaker: GameObject, listener: GameObject, speakerPos: Vector3, listenerPos: Vector3, framing: DialogCameraShotOptions = {}): number {
    for(const pair of this.dialogCameraSides){
      if(pair.speaker === speaker && pair.listener === listener){ return pair.side; }
      if(pair.speaker === listener && pair.listener === speaker){ return pair.side === 2 ? 1 : 2; }
    }
    const pair = { speaker, listener, side: this.pickDialogCameraSide(speakerPos, listenerPos, framing) };
    if(this.dialogCameraSides.length < this.DIALOG_CAMERA_SIDE_LIMIT){
      this.dialogCameraSides.push(pair);
    }else{
      this.dialogCameraSides[0] = pair;
    }
    return pair.side;
  }

  /**
   * Pick the side with less in the way of its two-shot, its shot over the
   * listener's shoulder and the matching one over the speaker's, which is taken
   * from the opposite side. Side 2 wins ties.
   */
  static pickDialogCameraSide(speakerPos: Vector3, listenerPos: Vector3, framing: DialogCameraShotOptions = {}): number {
    const pos = new Vector3();
    const look = new Vector3();
    const { speaker, listener } = this.cameraState;
    const standingHeights = this.getDialogStandingHeights(speaker.participant, listener.participant);
    const hits = (type: number, side: number, sp: Vector3, lp: Vector3) => {
      computeDialogCameraShot(type, sp, lp, pos, look, { ...framing, side, standingHeights });
      return this.countDialogCameraHits(type, pos, sp, lp);
    };
    const [side1, side2] = [1, 2].map((side) =>
      hits(3, side, speakerPos, listenerPos)
      + hits(2, side, speakerPos, listenerPos)
      + hits(2, 3 - side, listenerPos, speakerPos));
    return side1 < side2 ? 1 : 2;
  }

  /**
   * What is in the way of a shot. The camera must be seen from the speaker's
   * head; for a two-shot from between the two and, unless OldHitCheck is set,
   * from both heads. With OldHitCheck a single speaker is seen from the ground.
   */
  static countDialogCameraHits(shotType: number, cameraPos: Vector3, speakerPos: Vector3, listenerPos: Vector3): number {
    const { speaker, listener } = this.cameraState.shot ?? {
      speaker: this.cameraState.speaker.participant, listener: this.cameraState.listener.participant,
    };
    const hit = (from: Vector3) => dialogShotHit(
      GameState.module?.area, GameState.PartyManager.party, from, cameraPos, [speaker, listener]
    );
    if((shotType | 0) !== 3){
      return hit(this.dialog?.oldHitCheck ? speakerPos.clone().setZ(speakerPos.z + 0.1) : speakerPos);
    }

    const between = this.#tmpDialogCamBetween.copy(speaker.position).add(listener.position).multiplyScalar(0.5);
    const speakerHeight = speaker.getCameraHeight();
    between.z += 0.1 + speakerHeight + (speakerHeight - listener.getCameraHeight()) * 0.5;
    const hits = hit(between);
    return this.dialog?.oldHitCheck ? hits : hits + hit(speakerPos) + hit(listenerPos);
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
    const index = listeners ? listeners.indexOf(listener) : -1;
    if(index !== -1) listeners.splice(index, 1);
  }

  static dispatchEvent(type: string, ...args: any[]){
    let listeners = this.#eventListeners.get(type);
    if(listeners){
      listeners.forEach(listener => listener(...args));
    }
  }

}
