import { Quaternion, type QuaternionLike, Vector3 } from "@math";
import type { IAnimatedModel, IAnimatedNode } from "@engine/odyssey/IAnimationTarget";
import { RenderPerfStats } from "@engine/render/RenderPerfStats";
import type { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import type { OdysseyModelAnimationNode } from "@engine/odyssey/OdysseyModelAnimationNode";
import { OdysseyController } from "@engine/odyssey/controllers/OdysseyController";
import { PositionController } from "@engine/odyssey/controllers/PositionController";
import type { ScaleController } from "@engine/odyssey/controllers/ScaleController";
import { sampleKeyPair } from "@engine/odyssey/binary/sampleBezierKeys";
import { OrientationController } from "@engine/odyssey/controllers/OrientationController";
import { IOdysseyControllerFrameGeneric } from "@core/interface/odyssey/controller/IOdysseyControllerFrameGeneric";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { OdysseyModelAnimationManagerState } from "@core/enums/odyssey/OdysseyModelAnimationManagerState";
import { AuroraAnimationFlag } from "@core/enums/animation/AuroraAnimationFlag";
import {
  ANIM_RUN_STACK_CAP,
  ANIM_BLEND_RATE,
  AnimRun,
  blendRemaining,
  createAnimRun,
  invalidateAnimRunFrameCursors,
  isAdditiveRun,
  isLoopingRun,
  isOverlayRun,
  isQueuedRun,
} from "@engine/odyssey/AnimRun";
import {
  BoundControllerKind,
  SPAN_STRIDE,
  bindAnimation,
  ensureRunFrameCursorArray,
  ensureStateFrameCursorArray,
  type BoundAnimation,
  type BoundController,
} from "@engine/odyssey/BoundAnimation";
import {
  binarySearchFrameCursor,
  isPlaybackDiscontinuity,
  resolveFrameCursor,
} from "@engine/odyssey/resolveFrameCursor";

/** The last controller sample's interpolation, reused (one object, not one per sample); read at once. */
const _interp: { last: IOdysseyControllerFrameGeneric; next: IOdysseyControllerFrameGeneric; fl: number } = {
  last: undefined as unknown as IOdysseyControllerFrameGeneric,
  next: undefined as unknown as IOdysseyControllerFrameGeneric,
  fl: 0,
};

/** Scratch for the value a clip gives a channel. */
const _sample = {} as IOdysseyControllerFrameGeneric;

/**
 * OdysseyModelAnimationManager — multi-clip AnimRun stack.
 *
 * Transform / matrix / skeleton ownership:
 * - Controllers (and external writers via markNodeTransformDirty) write locals.
 * - During pose batches, controller dirty marks are deferred; the manager
 *   compares final TRS and marks nodes once when values actually change.
 * - flushTouchedNodeMatrices updateMatrix + selective skeleton dirty.
 * - After a flush the model's onNodesPosed hook gets the touched nodes
 *   (renderers refresh only the skins those bones drive).
 * - animateFrame gates pose/animLoops sampling; stack timing still advances.
 *
 * External bone writers that must call markNodeTransformDirty (or equivalent):
 * LipSyncPlayer, applyHeadTrackingToHturn / CreatureAnimationService,
 * EffectVisualEffect node copy, GpuOdysseyModelEditorSync.
 *
 * @file OdysseyModelAnimationManager.ts
 */
export class OdysseyModelAnimationManager {
  /**
   * Set by an editor that changes keys or rest poses in place: every sample
   * then reads the keys afresh. In the game they never change once loaded.
   */
  static keysMayChange = false;

  model: IAnimatedModel;

  /** AnimRun stack, posed in order: base clips oldest first, then queued ones, then overlays. */
  runs: AnimRun[] = [];

  /**
   * @deprecated Compatibility — prefer runs. Synced from primary base run.
   * Direct assignment still supported for cutscene / forge / pose paths.
   */
  lastAnimation: OdysseyModelAnimation;
  lastAnimationState: OdysseyModelAnimationManagerState;
  trans: boolean;
  lastFrame: number;
  modelNode: IAnimatedNode;

  /**
   * The attached head's manager. Whatever starts, stops or settles a clip here
   * does the same there, with the head's own version of the clip.
   */
  follower: OdysseyModelAnimationManager | null = null;

  /** Size of the clip's movements on the node being posed. */
  positionScale: number = 1;

  /** @deprecated Weight ramp replaces transtime dual-clip path. */
  transElapsed: number = 0;

  /** Contiguous per-animLoop playback states (index == animLoops index). */
  animLoopStates: OdysseyModelAnimationManagerState[] = [];

  _vec3: Vector3 = new Vector3();
  _quat: Quaternion = new Quaternion();
  _animPosition: Vector3 = new Vector3();
  _animQuaternion: Quaternion = new Quaternion();
  _animPosition2: Vector3 = new Vector3();
  _animQuaternion2: Quaternion = new Quaternion();
  _prevPosition: Vector3 = new Vector3();
  _prevQuaternion: Quaternion = new Quaternion();
  _prevScale: Vector3 = new Vector3();

  private _emptyState: OdysseyModelAnimationManagerState;
  private _matrixBatchDepth = 0;
  /** When true, controller markNodeTransformDirty is a no-op (manager compares). */
  private _deferControllerDirty = false;
  private _touchedTransformNodes: IAnimatedNode[] = [];
  /** This batch's number (never reused by any manager): a node carrying it is already in the list. */
  private _touchBatch = ++touchBatches;
  /** Model-local bound animation cache (targets are instance-specific). */
  private _boundAnimations = new WeakMap<OdysseyModelAnimation, BoundAnimation>();

  constructor(model: IAnimatedModel){
    this.model = model;
    this._emptyState = this.createAnimationState();
    this.lastAnimation = undefined;
    this.lastAnimationState = this.createAnimationState();
    this.trans = false;
    this.modelNode = undefined;
  }

  /**
   * Notify that a node's local TRS changed. Safe for animation controllers and
   * external writers (lip sync, head look, VFX, Forge).
   */
  markNodeTransformDirty(node: IAnimatedNode = this.modelNode): void {
    if(!node) return;
    if(this._deferControllerDirty){
      return;
    }
    if(this._matrixBatchDepth === 0){
      node.updateMatrix();
      node.matrixWorldNeedsUpdate = true;
      if(this.model){
        this.model.onNodesPosed?.([node]);
        this.model.posedThisFrame = true;
      }
      return;
    }
    if(node.touchedInBatch !== this._touchBatch){
      node.touchedInBatch = this._touchBatch;
      this._touchedTransformNodes.push(node);
    }
  }

  private beginMatrixBatch(): void {
    this._matrixBatchDepth++;
  }

  private endMatrixBatch(): void {
    this._matrixBatchDepth = Math.max(0, this._matrixBatchDepth - 1);
    if(this._matrixBatchDepth === 0){
      this.flushTouchedNodeMatrices();
    }
  }

  private flushTouchedNodeMatrices(): void {
    const perf = RenderPerfStats.enabled;
    const t0 = perf && typeof performance !== "undefined" ? performance.now() : 0;
    const len = this._touchedTransformNodes.length;
    for(let i = 0; i < len; i++){
      const node = this._touchedTransformNodes[i];
      node.updateMatrix();
      node.matrixWorldNeedsUpdate = true;
    }
    if(perf){
      RenderPerfStats.animDirtyNodes += len;
      RenderPerfStats.animLocalMatrixUpdates += len;
    }
    if(len > 0 && this.model){
      this.model.onNodesPosed?.(this._touchedTransformNodes);
      this.model.posedThisFrame = true;
    }
    this._touchedTransformNodes.length = 0;
    this._touchBatch = ++touchBatches;
    if(perf){
      RenderPerfStats.animMatrixFlushMs += performance.now() - t0;
    }
  }

  createAnimationState(): OdysseyModelAnimationManagerState {
    return {
      loop: false,
      cFrame: 0,
      elapsed: 0,
      elapsedCount: 0,
      lastTime: 0,
      delta: 0,
      lastEvent: -1,
      events: [],
      frameCursors: new Map(),
    };
  }

  destroy(){
    this.model = undefined;
    this.runs = [];
  }

  // --- Compatibility accessors (active/newest base / newest overlay) ---

  /**
   * Newest non-overlay run — target of the latest base PlayAnimation.
   * Used by currentAnimation accessors (not oldest; oldest stays for pose blend).
   */
  getActiveBaseRun(): AnimRun | undefined {
    for(let i = this.runs.length - 1; i >= 0; i--){
      const r = this.runs[i];
      if(!isOverlayRun(r) && !r.done && !isQueuedRun(r)){
        return r;
      }
    }
    return undefined;
  }

  /**
   * Add flags to the playing base clip. Fire-forget on a loop lets it finish
   * its current cycle, so clips queued behind it then take over.
   */
  addAnimationFlag(flag: number): void {
    this.follower?.addAnimationFlag(flag);
    const run = this.getActiveBaseRun();
    if(!run) return;
    run.flags |= flag;
    if(flag & AuroraAnimationFlag.FIRE_FORGET){
      run.flags &= ~AuroraAnimationFlag.LOOPING;
      run.state.loop = false;
    }
  }

  /** @deprecated Use getActiveBaseRun — kept as alias. */
  getPrimaryBaseRun(): AnimRun | undefined {
    return this.getActiveBaseRun();
  }

  getNewestOverlayRun(): AnimRun | undefined {
    for(let i = this.runs.length - 1; i >= 0; i--){
      if(isOverlayRun(this.runs[i]) && !this.runs[i].done){
        return this.runs[i];
      }
    }
    return undefined;
  }

  /**
   * True if a non-overlay run with this clip name is active (not done / not fading out).
   */
  hasActiveBaseNamed(name: string): boolean {
    if(!name) return false;
    const want = name.toLowerCase();
    for(let i = 0; i < this.runs.length; i++){
      const r = this.runs[i];
      if(isOverlayRun(r) || r.done || r.fadingOut || isQueuedRun(r)) continue;
      if(r.animation?.name?.toLowerCase() === want) return true;
    }
    return false;
  }

  /**
   * True if the leading base clip has this name: the newest non-overlay run
   * that is neither finished, queued nor fading out. A clip lower on the
   * stack with a newer base crossfading over it is on its way out, so it does
   * not count even though it is still active.
   */
  isLeadingBaseNamed(name: string): boolean {
    if(!name) return false;
    const want = name.toLowerCase();
    for(let i = this.runs.length - 1; i >= 0; i--){
      const r = this.runs[i];
      if(isOverlayRun(r) || r.done || r.fadingOut || isQueuedRun(r)) continue;
      return r.animation?.name?.toLowerCase() === want;
    }
    return false;
  }

  get currentAnimation(): OdysseyModelAnimation {
    return this.getActiveBaseRun()?.animation;
  }

  set currentAnimation(anim: OdysseyModelAnimation){
    if(!anim){
      this.clearBaseRuns(true);
      return;
    }
    const base = this.getActiveBaseRun();
    if(base){
      base.animation = anim;
      const counterpart = this.counterpartOf(anim);
      if(this.follower && counterpart) this.follower.currentAnimation = counterpart;
      return;
    }
    this.playAnimation(anim, AuroraAnimationFlag.LOOPING, { loop: true });
  }

  get currentAnimationState(): OdysseyModelAnimationManagerState {
    return this.getActiveBaseRun()?.state ?? this._emptyState;
  }

  set currentAnimationState(state: OdysseyModelAnimationManagerState){
    const base = this.getActiveBaseRun();
    if(base && state){
      base.state = state;
      if(state.loop){
        base.flags |= AuroraAnimationFlag.LOOPING;
      }
    }
  }

  get overlayAnimation(): OdysseyModelAnimation {
    return this.getNewestOverlayRun()?.animation;
  }

  set overlayAnimation(anim: OdysseyModelAnimation){
    if(!anim){
      this.stopOverlayAnimation(AuroraAnimationFlag.OVERLAY_STOP);
      return;
    }
    this.playOverlayAnimation(anim, AuroraAnimationFlag.OVERLAY_SLOT);
  }

  get overlayAnimationState(): OdysseyModelAnimationManagerState {
    return this.getNewestOverlayRun()?.state ?? this._emptyState;
  }

  set overlayAnimationState(state: OdysseyModelAnimationManagerState){
    const overlay = this.getNewestOverlayRun();
    if(overlay && state){
      overlay.state = state;
    }
  }

  // --- Play / stop ---

  /** The attached head's own version of a clip this model plays. */
  private counterpartOf(anim: OdysseyModelAnimation): OdysseyModelAnimation | undefined {
    return this.follower?.model?.counterpartOf?.(anim, this.model);
  }

  /**
   * Insert an AnimRun (PlayAnimation), here and on the attached head.
   * @returns the new or reused run
   */
  playAnimation(
    anim: OdysseyModelAnimation,
    flags: number = 0,
    state?: Partial<OdysseyModelAnimationManagerState>
  ): AnimRun | undefined {
    const run = this.startRun(anim, flags, state);
    if(run) this.playOnFollower(anim, flags, state);
    return run;
  }

  /** The head starts at the same moment of its version, which may be shorter or longer. */
  private playOnFollower(anim: OdysseyModelAnimation, flags: number, state?: Partial<OdysseyModelAnimationManagerState>): void {
    const clip = this.counterpartOf(anim);
    if(!this.follower || !clip) return;
    let elapsed = state?.elapsed ?? 0;
    if((state?.speed ?? 1) < 0) elapsed = clip.length;
    else if(elapsed > clip.length) elapsed = clip.length > 0 ? elapsed % clip.length : 0;
    this.follower.playAnimation(clip, flags, {
      loop: state?.loop, animation: state?.animation, speed: state?.speed, elapsed, lastTime: elapsed,
    });
  }

  private startRun(
    anim: OdysseyModelAnimation,
    flags: number,
    state?: Partial<OdysseyModelAnimationManagerState>
  ): AnimRun | undefined {
    if(!anim || anim.type !== "OdysseyModelAnimation"){
      return undefined;
    }

    const incomingQueued = !!(flags & AuroraAnimationFlag.QUEUE);
    const skipSameName = !!(flags & AuroraAnimationFlag.REUSE);

    // Additive same-name: OR flags and refresh (0x400 path)
    if(flags & AuroraAnimationFlag.ADDITIVE_GESTURE){
      for(let i = 0; i < this.runs.length; i++){
        const existing = this.runs[i];
        if(
          isAdditiveRun(existing) &&
          existing.animation?.name === anim.name &&
          !existing.done
        ){
          existing.flags |= flags;
          existing.fadingOut = false;
          existing.done = false;
          existing.queued = false;
          existing.flags &= ~AuroraAnimationFlag.QUEUE;
          existing.weight = Math.max(existing.weight, 0.01);
          existing.state.elapsed = state?.elapsed ?? 0;
          existing.state.lastTime = 0;
          existing.state.events.length = 0;
          existing.state.lastEvent = -1;
          existing.state.elapsedCount = 0;
          invalidateAnimRunFrameCursors(existing);
          if(typeof state?.speed === "number") existing.state.speed = state.speed;
          if(state?.animation !== undefined) existing.state.animation = state.animation;
          return existing;
        }
      }
    }

    const incomingOverlay =
      !!(flags & AuroraAnimationFlag.OVERLAY_SLOT) ||
      !!(flags & AuroraAnimationFlag.ADDITIVE_GESTURE);

    // Same-name base replace when REUSE (0x40) is clear — default.
    // When REUSE is set, skip and allocate a new run.
    if(!incomingOverlay && !incomingQueued && !skipSameName){
      const want = anim.name?.toLowerCase();
      let matchIdx = -1;
      for(let i = 0; i < this.runs.length; i++){
        const existing = this.runs[i];
        if(isOverlayRun(existing) || existing.done || isQueuedRun(existing)) continue;
        if(existing.animation?.name?.toLowerCase() === want){
          matchIdx = i;
          break;
        }
      }
      if(matchIdx >= 0){
        const existing = this.runs[matchIdx];
        existing.fadingOut = false;
        existing.done = false;
        existing.queued = false;
        existing.flags &= ~AuroraAnimationFlag.QUEUE;
        if(state?.loop || (flags & AuroraAnimationFlag.LOOPING)){
          existing.state.loop = true;
          existing.flags |= AuroraAnimationFlag.LOOPING;
        }
        if(flags & AuroraAnimationFlag.FIRE_FORGET){
          existing.flags |= AuroraAnimationFlag.FIRE_FORGET;
        }
        if(typeof state?.speed === "number") existing.state.speed = state.speed;
        if(state?.animation !== undefined) existing.state.animation = state.animation;
        this.runs.splice(matchIdx, 1);
        this.insertRun(existing);
        this.purgeOlderNonOverlay(existing);
        this.syncLegacyLastAnimation();
        return existing;
      }
    }

    const run = createAnimRun(anim, flags, state);
    if(state?.loop || (flags & AuroraAnimationFlag.LOOPING)){
      run.state.loop = true;
      run.flags |= AuroraAnimationFlag.LOOPING;
    }

    this.ensureStackCapacity(incomingOverlay, incomingQueued);
    this.insertRun(run);

    // The older clips end here. The new one blends in from the pose they left.
    if(!incomingOverlay && !incomingQueued){
      this.purgeOlderNonOverlay(run);
    }

    this.syncLegacyLastAnimation();
    return run;
  }

  /** Put a run in its place on the stack: overlays last, queued clips before them, the base before those. */
  private insertRun(run: AnimRun): void {
    let at = this.runs.length;
    if(!isOverlayRun(run)){
      const queued = isQueuedRun(run);
      const over = this.runs.findIndex((r) => isOverlayRun(r) || (!queued && isQueuedRun(r)));
      if(over >= 0) at = over;
    }
    this.runs.splice(at, 0, run);
  }

  /**
   * Overlay insert — does not clear locomotion base.
   */
  playOverlayAnimation(
    anim: OdysseyModelAnimation,
    flags: number = AuroraAnimationFlag.OVERLAY_SLOT,
    state?: Partial<OdysseyModelAnimationManagerState>
  ): AnimRun | undefined {
    let f = flags;
    if(!(f & AuroraAnimationFlag.OVERLAY_SLOT) && !(f & AuroraAnimationFlag.ADDITIVE_GESTURE)){
      f |= AuroraAnimationFlag.OVERLAY_SLOT;
    }
    return this.playAnimation(anim, f, state);
  }

  /**
   * Compatibility shim — base PlayAnimation via setCurrentAnimation.
   */
  setCurrentAnimation(anim: OdysseyModelAnimation, state: OdysseyModelAnimationManagerState){
    if(typeof state === "undefined"){
      console.warn("setCurrentAnimation: state is undefined");
      state = this.createAnimationState();
    }
    if(!anim){
      this.clearBaseRuns(false);
      return;
    }
    let flags = 0;
    if(state.loop) flags |= AuroraAnimationFlag.LOOPING;
    else flags |= AuroraAnimationFlag.FIRE_FORGET;

    this.playAnimation(anim, flags, state);
  }

  /** @deprecated Weight ramp replaces lastAnimation dual-clip. */
  setLastAnimation(anim: OdysseyModelAnimation, state: OdysseyModelAnimationManagerState){
    if(typeof state === "undefined"){
      state = this.createAnimationState();
    }
    this.transElapsed = 0;
    this.lastAnimation = anim;
    this.lastAnimationState = Object.assign({}, state);
  }

  setLastFromCurrentAnimation(){
    this.setLastAnimation(this.currentAnimation, this.currentAnimationState);
  }

  /**
   * Compatibility shim — overlay slot.
   */
  setOverlayAnimation(anim: OdysseyModelAnimation, state: OdysseyModelAnimationManagerState){
    if(typeof state === "undefined"){
      console.warn("setOverlayAnimation: state is undefined");
      state = this.createAnimationState();
    }
    if(!anim){
      this.stopOverlayAnimation(AuroraAnimationFlag.OVERLAY_STOP);
      return;
    }
    let flags = AuroraAnimationFlag.OVERLAY_SLOT;
    if(state.loop) flags |= AuroraAnimationFlag.LOOPING;
    else flags |= AuroraAnimationFlag.FIRE_FORGET;
    this.playOverlayAnimation(anim, flags, state);
  }

  /** Clear all runs (full stop). Overlays are cleared too. */
  stopAnimation(){
    this.follower?.stopAnimation();
    this.runs = [];
    this.lastAnimation = undefined;
    this.lastAnimationState = this.createAnimationState();
    this.transElapsed = 0;
  }

  /**
   * Clear non-overlay runs. When keepOverlay is true, overlay/additive runs remain.
   */
  clearBaseRuns(keepOverlay: boolean = true){
    this.follower?.clearBaseRuns(keepOverlay);
    if(keepOverlay){
      this.runs = this.runs.filter((r) => isOverlayRun(r) && !r.done);
    }else{
      this.runs = [];
    }
    this.syncLegacyLastAnimation();
  }

  /**
   * Filter-remove overlay runs by stop flag (0x80 / 0x400).
   * - 0x400: fade out additive (0x400) runs
   * - 0x80: remove non-additive overlays; fade additives
   * - neither: clear all overlays (legacy single-slot)
   */
  stopOverlayAnimation(stopFlag: number = AuroraAnimationFlag.OVERLAY_STOP){
    this.follower?.stopOverlayAnimation(stopFlag);
    const wantAdditive = !!(stopFlag & AuroraAnimationFlag.ADDITIVE_GESTURE);
    const wantOverlayStop = !!(stopFlag & AuroraAnimationFlag.OVERLAY_STOP);

    if(!wantAdditive && !wantOverlayStop){
      for(let i = this.runs.length - 1; i >= 0; i--){
        if(isOverlayRun(this.runs[i])) this.runs.splice(i, 1);
      }
      return;
    }

    for(let i = this.runs.length - 1; i >= 0; i--){
      const run = this.runs[i];
      if(!isOverlayRun(run)) continue;
      const isAdd = isAdditiveRun(run);

      if(wantAdditive && isAdd){
        run.fadingOut = true;
        continue;
      }
      if(wantOverlayStop){
        if(isAdd){
          run.fadingOut = true;
        }else{
          this.runs.splice(i, 1);
        }
      }
    }
  }

  // --- Per-frame ---

  update(delta = 0){
    if(!this.model) return;

    const perf = RenderPerfStats.enabled;
    const t0 = perf && typeof performance !== "undefined" ? performance.now() : 0;

    // Nothing plays: a prop, or a marker inside a room.
    if(!perf && this.runs.length === 0 && this.model.animLoops.length === 0){
      this.syncLegacyLastAnimation();
      return;
    }

    // Promote queued runs whose predecessors have finished (QUEUE flag 0x20).
    this.promoteQueuedRuns();

    // Advance + weight ramp (skip still-queued)
    for(let i = this.runs.length - 1; i >= 0; i--){
      if(isQueuedRun(this.runs[i])) continue;
      this.advanceRun(this.runs[i], delta);
    }

    // After FAF finish starts fading, promote any queued sibling under it.
    this.promoteQueuedRuns();

    // Purge done / zero-weight
    for(let i = this.runs.length - 1; i >= 0; i--){
      const run = this.runs[i];
      if(run.done || (run.fadingOut && run.weight <= 1e-4)){
        this.runs.splice(i, 1);
      }
    }

    // When a non-overlay run reaches full weight, drop older bases
    for(let i = 0; i < this.runs.length; i++){
      const run = this.runs[i];
      if(!isOverlayRun(run) && !isQueuedRun(run) && run.weight >= 1 && !run.fadingOut){
        this.purgeOlderNonOverlay(run);
      }
    }

    if(this.model.bonesInitialized && this.model.animateFrame) this.pose(delta);

    this.syncLegacyLastAnimation();
    if(perf){
      RenderPerfStats.animCpuMs += performance.now() - t0;
    }
  }

  /**
   * Pose the stack at its current time (blended oldest to newest), then
   * sample the world loops and step them by `loopDelta`. update() calls it
   * while animateFrame is set; a model posing once per drawn frame calls it
   * then, with the time its loops are owed.
   */
  pose(loopDelta = 0){
    if(!this.model?.bonesInitialized) return;
    const perf = RenderPerfStats.enabled;
    this.beginMatrixBatch();
    try{
      // Pose: oldest -> newest, blend by weight (skip queued / zero contribution)
      // Paused (speed 0) still contributes frozen pose via run.weight.
      let activeRuns = 0;
      for(let i = 0; i < this.runs.length; i++){
        const run = this.runs[i];
        if(!run.animation || isQueuedRun(run)) continue;
        if(run.weight <= 1e-4) continue;
        const blend = this.blendOf(run, i);
        run.left = 1;
        if(blend <= 1e-4) continue;
        activeRuns++;
        this.applyRunPose(run, blend);
      }
      if(perf) RenderPerfStats.animActiveRuns += activeRuns;

      // World Model Animation Loops — BoundAnimation + typed cursors.
      if(this.model.animLoops.length){
        for(let i = 0, len = this.model.animLoops.length; i < len; i++){
          if(!this.animLoopStates[i]){
            this.animLoopStates[i] = {
              loop: true,
              cFrame: 0,
              elapsed: 0,
              elapsedCount: 0,
              lastTime: 0,
              delta: 0,
              lastEvent: -1,
              events: [],
              frameCursors: new Map(),
            };
          }
          this.updateAnimation(this.model.animLoops[i], this.animLoopStates[i], loopDelta);
        }
      }
    }finally{
      this.endMatrixBatch();
    }
  }

  /** Show every playing clip in full from the next pose on (a model just built has no pose worth blending from). */
  completeBlends(): void {
    this.follower?.completeBlends();
    for(const run of this.runs){
      if(!isQueuedRun(run) && !run.fadingOut) run.weight = 1;
    }
  }

  /** Show the playing base clip in full from the next pose on, rather than blending into it. */
  completeBaseBlend(): void {
    this.follower?.completeBaseBlend();
    const run = this.getActiveBaseRun();
    if(run) run.weight = 1;
  }

  /**
   * How far a run draws the pose so far towards its own. Over a base clip at
   * full weight, which sets the pose afresh each time, that is an overlay's
   * weight; otherwise the pose carries over and the mixing adds up.
   */
  private blendOf(run: AnimRun, index: number): number {
    if(run.weight >= 1) return 1;
    if(isOverlayRun(run)){
      for(let i = 0; i < index; i++){
        const under = this.runs[i];
        if(!isOverlayRun(under) && !isQueuedRun(under) && under.weight >= 1) return run.weight;
      }
    }
    return 1 - run.left;
  }

  /**
   * Clear QUEUE on the oldest queued run that has no active non-queued
   * predecessor (Animate promotes when FAF ends / tip is queued).
   */
  private promoteQueuedRuns(){
    for(let i = 0; i < this.runs.length; i++){
      const run = this.runs[i];
      if(!isQueuedRun(run) || run.done) continue;

      let blocked = false;
      for(let j = 0; j < i; j++){
        const prev = this.runs[j];
        if(isQueuedRun(prev) || prev.done) continue;
        // Overlays do not block base QUEUE handoff
        if(isOverlayRun(prev)) continue;
        // Predecessor still playing (not yet finished / fading out)
        if(!prev.fadingOut){
          blocked = true;
          break;
        }
      }
      if(blocked) continue;

      run.queued = false;
      run.flags &= ~AuroraAnimationFlag.QUEUE;
      // Start visible unless MDL transition requires a ramp
      if(!(run.transition > 0)){
        run.weight = 1;
      }
      // Only one promote per pass (FIFO queue)
      break;
    }
  }

  private advanceRun(run: AnimRun, delta: number){
    if(!run.animation){
      run.done = true;
      return;
    }
    const state = run.state;
    const rate = typeof state.speed === "number" ? state.speed : 1;
    const step = delta * rate;
    state.delta = step;
    state.lastTime = state.elapsed;
    state.elapsed += step;

    const len = run.animation.length > 0 ? run.animation.length : 0;

    if(rate >= 0){
      if(len > 0 && state.elapsed >= len){
        this.updateAnimationEvents(run.animation, state);
        if(isLoopingRun(run)){
          state.elapsed = ((state.elapsed % len) + len) % len;
          state.elapsedCount++;
          state.events.length = 0;
          state.lastEvent = -1;
        }else{
          state.elapsed = len;
          state.lastTime = len;
          state.elapsedCount++;
          // Fire-forget / non-loop: fade or finish
          if(isAdditiveRun(run) || (run.flags & AuroraAnimationFlag.FIRE_FORGET)){
            run.fadingOut = true;
          }else if(isOverlayRun(run)){
            run.fadingOut = true;
          }else{
            // Non-loop base finished — mark done (caller may replace)
            run.done = true;
          }
        }
      }
    }else{
      // Reverse
      if(state.elapsed < 0){
        if(isLoopingRun(run) && len > 0){
          this.playEventsBackwards(run.animation, state.lastTime, 0);
          state.elapsed = ((state.elapsed % len) + len) % len;
          state.elapsedCount++;
          this.playEventsBackwards(run.animation, Infinity, state.elapsed);
        }else{
          state.elapsed = 0;
          state.elapsedCount++;
          run.fadingOut = true;
          this.playEventsBackwards(run.animation, state.lastTime, 0);
        }
      }else{
        // An event on the very last frame counts for a clip that starts there.
        this.playEventsBackwards(run.animation, state.lastTime >= len ? Infinity : state.lastTime, state.elapsed);
      }
    }

    if(rate >= 0) this.updateAnimationEvents(run.animation, state);

    // Weight ramp
    const trans = run.transition > 0 ? run.transition : 0;
    if(run.fadingOut){
      if(trans > 0){
        run.weight = Math.max(0, run.weight - Math.abs(delta) / trans);
      }else{
        run.weight = 0;
      }
      if(run.weight <= 1e-4){
        run.weight = 0;
        run.done = true;
      }
      run.left *= Math.pow(1 - run.weight, Math.abs(delta) * ANIM_BLEND_RATE);
    }else if(run.weight < 1){
      if(trans > 0){
        const before = run.weight;
        run.weight = Math.min(1, before + Math.abs(delta) / trans);
        run.left *= blendRemaining(before, run.weight, trans);
      }else{
        run.weight = 1;
      }
    }
  }

  /** Rebind clips against the model's nodes (after an edit changes them). */
  invalidateBoundAnimations(): void {
    this._boundAnimations = new WeakMap();
  }

  /**
   * Put each node that `anim` moves or turns back to the pose the model file
   * gives it. A clip leaves its last keys on its nodes, and a later clip
   * that doesn't key a node never moves it back. Channels that `keep` keys
   * are left alone, since that clip poses them itself.
   */
  resetNodesKeyedBy(anim: OdysseyModelAnimation, keep?: OdysseyModelAnimation): void {
    if(!anim || !this.model) return;
    const counterpart = this.counterpartOf(anim);
    if(counterpart) this.follower?.resetNodesKeyedBy(counterpart, keep && this.counterpartOf(keep));
    const kept = new Set<string>();
    if(keep && keep !== anim){
      for(const boundNode of this.getBoundAnimation(keep).nodes){
        if(!boundNode.target) continue;
        if(boundNode.shape) kept.add(boundNode.target.uuid + ':shape');
        for(const bc of boundNode.controllers){
          kept.add(boundNode.target.uuid + ':' + bc.controller?.type);
        }
      }
    }
    const bound = this.getBoundAnimation(anim);
    for(const boundNode of bound.nodes){
      const node = boundNode.target;
      const rest = node?.odysseyModelNode;
      if(!node || !rest) continue;
      if(boundNode.shape && !kept.has(node.uuid + ':shape')) node.animMesh.reset();
      let moved = false;
      for(const bc of boundNode.controllers){
        const type = bc.controller?.type;
        if(kept.has(node.uuid + ':' + type)) continue;
        if(type === OdysseyModelControllerType.Position){
          node.position.set(rest.position.x, rest.position.y, rest.position.z);
          moved = true;
        }else if(type === OdysseyModelControllerType.Orientation){
          node.quaternion.set(rest.quaternion.x, rest.quaternion.y, rest.quaternion.z, rest.quaternion.w);
          moved = true;
        }
      }
      if(moved){
        this.markNodeTransformDirty(node);
      }
    }
  }

  /**
   * Nodes of one bound animation to leave unsampled at a given time: set by
   * the renderer for parts it has shown cannot be seen. A skipped node keeps
   * its last pose; its frame cursor catches up when it is sampled again.
   */
  poseSkip: { bound: BoundAnimation; skip(index: number, elapsed: number): boolean } | null = null;

  /** The animation's nodes bound to this model (what {@link poseSkip} indexes). */
  boundAnimation(anim: OdysseyModelAnimation): BoundAnimation {
    return this.getBoundAnimation(anim);
  }

  private getBoundAnimation(anim: OdysseyModelAnimation): BoundAnimation {
    if(!this._boundAnimations){
      this._boundAnimations = new WeakMap();
    }
    let bound = this._boundAnimations.get(anim);
    if(!bound){
      bound = bindAnimation(this.model, anim);
      this._boundAnimations.set(anim, bound);
    }
    return bound;
  }

  /**
   * What samplePlainTransform needs of the model, settled once a clip: its
   * nodes skip updateAnimationNodeBound, which asks the same for each.
   */
  private canSamplePlain(): boolean {
    return !this.model.wasOffscreen && !this.model.playOutOfPlaceActive && !RenderPerfStats.enabled;
  }

  /** Pose a node by samplePlainTransform, `blend` of the way from where it is; false leaves it to updateAnimationNodeBound. */
  private posePlainNode(
    boundNode: BoundAnimation["nodes"][number],
    state: OdysseyModelAnimationManagerState,
    discontinuity: boolean,
    cursors: Int32Array,
    blend: number
  ): boolean {
    if(!(blend === 1 ? boundNode.plainTransform : boundNode.plainBlend && !OdysseyModelAnimationManager.keysMayChange)) return false;
    if(boundNode.controllers.length === 0) return true;
    const node = this.modelNode = boundNode.target;
    if(!node) return true;
    const sampled = this.samplePlainTransform(boundNode, state, discontinuity, cursors, blend);
    if(sampled === PlainSample.Unchanged) return true;
    if(sampled !== PlainSample.Changed) return false;
    this.markNodeTransformDirty(node);
    return true;
  }

  private applyRunPose(run: AnimRun, blendWeight: number){
    if(!run.animation) return;
    const bound = this.getBoundAnimation(run.animation);
    ensureRunFrameCursorArray(run, bound);
    const state = run.state;
    const rate = typeof state.speed === "number" ? state.speed : 1;
    const discontinuity = isPlaybackDiscontinuity(state.elapsed, state.lastTime, rate);
    const cursors = run.frameCursorArray;
    const nodes = bound.nodes;
    const plain = this.canSamplePlain();
    const blend = blendWeight < 1 - 1e-6 ? Math.max(0, blendWeight) : 1;
    for(let i = 0, nl = nodes.length; i < nl; i++){
      const boundNode = nodes[i];
      if(boundNode.shape) boundNode.target.animMesh.sample(boundNode.shape, state.elapsed, blend);
      if(plain && this.posePlainNode(boundNode, state, discontinuity, cursors, blend)) continue;
      this.updateAnimationNodeBound(boundNode, run.animation, state, blendWeight, discontinuity, cursors, run);
    }
  }

  private purgeOlderNonOverlay(keep: AnimRun){
    const keepIdx = this.runs.indexOf(keep);
    if(keepIdx < 0) return;
    // When a non-overlay run hits weight 1, remove older bases only.
    // Preserve queued runs that are waiting behind the keep run.
    for(let i = keepIdx - 1; i >= 0; i--){
      const r = this.runs[i];
      if(isOverlayRun(r) || isQueuedRun(r)) continue;
      this.runs.splice(i, 1);
    }
  }

  /**
   * Evict to make room for a new run. Prefer done → oldest finished-looking
   * overlay → oldest non-overlay (when inserting base). Never evict a queued
   * run that is the sole pending handoff behind an active FAF, and prefer
   * not evicting that FAF predecessor either.
   */
  private ensureStackCapacity(incomingOverlay: boolean, incomingQueued: boolean = false){
    while(this.runs.length >= ANIM_RUN_STACK_CAP){
      let idx = this.runs.findIndex((r) => r.done);
      if(idx < 0){
        // Prefer evicting an overlay that is not the only stack content
        idx = this.runs.findIndex((r) => isOverlayRun(r));
      }
      if(idx < 0 && !incomingOverlay && !incomingQueued){
        idx = this.runs.findIndex(
          (r) => !isOverlayRun(r) && !isQueuedRun(r) && !this.isQueueHandoffPredecessor(r)
        );
      }
      if(idx < 0){
        idx = this.runs.findIndex(
          (r) => !isQueuedRun(r) && !this.isQueueHandoffPredecessor(r)
        );
      }
      if(idx < 0) idx = 0;
      this.runs.splice(idx, 1);
    }
  }

  /** True if this run is an active base with a queued successor (galaxy handoff). */
  private isQueueHandoffPredecessor(run: AnimRun): boolean {
    if(isOverlayRun(run) || isQueuedRun(run) || run.done) return false;
    const idx = this.runs.indexOf(run);
    if(idx < 0) return false;
    for(let i = idx + 1; i < this.runs.length; i++){
      if(isQueuedRun(this.runs[i]) && !this.runs[i].done) return true;
    }
    return false;
  }

  private syncLegacyLastAnimation(){
    // Reverse scan for newest two eligible bases (no filter alloc)
    let newest: AnimRun | undefined;
    let prev: AnimRun | undefined;
    for(let i = this.runs.length - 1; i >= 0; i--){
      const r = this.runs[i];
      if(isOverlayRun(r) || r.done || isQueuedRun(r)) continue;
      if(!newest){
        newest = r;
        continue;
      }
      prev = r;
      break;
    }
    if(prev && newest){
      this.lastAnimation = prev.animation;
      this.lastAnimationState = prev.state;
      this.transElapsed = prev.transition > 0 ? prev.weight * prev.transition : 0;
      this.trans = true;
    }else{
      this.lastAnimation = undefined;
      this.trans = false;
      this.transElapsed = 0;
    }
  }

  // --- Legacy helpers kept for animLoops / node sampling ---

  updateAnimation(anim: OdysseyModelAnimation, state: OdysseyModelAnimationManagerState, delta: number = 0){
    if(typeof state === "undefined"){
      state = this.createAnimationState();
    }
    state.delta = delta;
    if(!state.elapsedCount) state.elapsedCount = 0;
    this.trans = false;

    if(!this.model.bonesInitialized){
      return false;
    }

    const standaloneMatrixBatch = this._matrixBatchDepth === 0;
    if(standaloneMatrixBatch) this.beginMatrixBatch();
    try{
      if(this.model.animateFrame && anim){
        const bound = this.getBoundAnimation(anim);
        ensureStateFrameCursorArray(state, bound);
        const rate = typeof state.speed === "number" ? state.speed : 1;
        const discontinuity = isPlaybackDiscontinuity(state.elapsed, state.lastTime, rate);
        const skip = this.poseSkip !== null && this.poseSkip.bound === bound ? this.poseSkip : null;
        const cursors = state.frameCursorArray;
        const plain = this.canSamplePlain();
        for(let i = 0, nl = bound.nodes.length; i < nl; i++){
          if(skip !== null && skip.skip(i, state.elapsed)){
            // Out of view: on a loop wrap or seek its cursor is stale, so search afresh when it is next sampled.
            if(discontinuity) invalidateCursors(bound.nodes[i], state.frameCursorArray);
            continue;
          }
          const { shape, target } = bound.nodes[i];
          if(shape) target.animMesh.sample(shape, state.elapsed);
          if(plain && this.posePlainNode(bound.nodes[i], state, discontinuity, cursors, 1)) continue;
          this.updateAnimationNodeBound(bound.nodes[i], anim, state, 1, discontinuity, cursors);
        }
      }
    }finally{
      if(standaloneMatrixBatch) this.endMatrixBatch();
    }

    state.lastTime = state.elapsed;
    state.elapsed += delta;
    if(delta >= 0){
      state.elapsed = Math.min(state.elapsed, anim.length);
    }else if(state.elapsed < 0){
      if(state.loop && anim.length > 0){
        state.elapsed = ((state.elapsed % anim.length) + anim.length) % anim.length;
        state.elapsedCount++;
        state.events.length = 0;
        state.lastEvent = -1;
        state.frameCursors?.clear();
        if(state.frameCursorArray) state.frameCursorArray.fill(0);
      }else{
        state.elapsed = 0;
        state.frameCursors?.clear();
        if(state.frameCursorArray) state.frameCursorArray.fill(0);
      }
    }

    this.updateAnimationEvents(anim, state);

    if(delta >= 0 && state.elapsed >= anim.length){
      this.updateAnimationEvents(anim, state);
      state.lastTime = anim.length;
      state.elapsed = 0;
      state.elapsedCount++;
      state.events.length = 0;
      state.lastEvent = -1;
      state.frameCursors?.clear();
      if(state.frameCursorArray) state.frameCursorArray.fill(0);
      return false;
    }
    return true;
  }

  /** @deprecated Use stack update; kept for any direct overlay callers. */
  updateOverlayAnimation(anim: OdysseyModelAnimation, state: OdysseyModelAnimationManagerState, delta: number = 0){
    return this.updateAnimation(anim, state, delta);
  }

  updateAnimationEvents(anim: OdysseyModelAnimation, state: OdysseyModelAnimationManagerState){
    if(typeof state === "undefined"){
      state = this.createAnimationState();
    }
    if(!anim?.events?.length) return;
    if(!state.events) state.events = [];

    // Monotonic event cursor via lastEvent; reset on loop (events.length = 0)
    let f = Math.max(0, (state.lastEvent | 0) + 1);
    for(let el = anim.events.length; f < el; f++){
      if(anim.events[f].length <= state.elapsed){
        if(!state.events[f]){
          this.model.playEvent(anim.events[f].name, f);
          state.events[f] = true;
        }
        state.lastEvent = f;
      }else{
        break;
      }
    }
  }

  /** Fire the events a clip played backwards passed on its way down from `from` to `to`. */
  private playEventsBackwards(anim: OdysseyModelAnimation, from: number, to: number): void {
    for(let i = (anim.events?.length ?? 0) - 1; i >= 0; i--){
      const time = anim.events[i].length;
      if(time < from && time >= to) this.model.playEvent(anim.events[i].name, i);
    }
  }

  /**
   * Stack pose path: sample one bound node using per-AnimRun frame cursors.
   */
  updateAnimationNode(
    run: AnimRun,
    boundNode: BoundAnimation["nodes"][number],
    blendWeight: number = 1,
    discontinuity?: boolean
  ){
    if(!run?.animation || !boundNode) return;
    const state = run.state;
    if(boundNode.shape) boundNode.target.animMesh.sample(boundNode.shape, state.elapsed, blendWeight);
    const rate = typeof state.speed === "number" ? state.speed : 1;
    const disc =
      typeof discontinuity === "boolean"
        ? discontinuity
        : isPlaybackDiscontinuity(state.elapsed, state.lastTime, rate);
    this.updateAnimationNodeBound(
      boundNode,
      run.animation,
      state,
      blendWeight,
      disc,
      run.frameCursorArray,
      run
    );
  }

  /**
   * Legacy entry — resolves node then samples via BoundAnimation-compatible path.
   * Prefer updateAnimation (bound) for animLoops; kept for direct callers/tests.
   */
  updateAnimationNodeLegacy(
    anim: OdysseyModelAnimation,
    node: OdysseyModelAnimationNode,
    state: OdysseyModelAnimationManagerState,
    blendWeight: number = 1
  ){
    if(typeof state === "undefined"){
      state = this.createAnimationState();
    }
    if(!node || !anim) return;
    const bound = this.getBoundAnimation(anim);
    ensureStateFrameCursorArray(state, bound);
    const rate = typeof state.speed === "number" ? state.speed : 1;
    const discontinuity = isPlaybackDiscontinuity(state.elapsed, state.lastTime, rate);
    for(let i = 0; i < bound.nodes.length; i++){
      const bn = bound.nodes[i];
      const src = bn.source;
      if(src !== node && src?.name !== node.name && src?.nodeNumber !== node.nodeNumber){
        continue;
      }
      if(bn.shape) bn.target.animMesh.sample(bn.shape, state.elapsed, blendWeight);
      this.updateAnimationNodeBound(
        bn,
        anim,
        state,
        blendWeight,
        discontinuity,
        state.frameCursorArray
      );
      return;
    }
  }

  private updateAnimationNodeBound(
    boundNode: BoundAnimation["nodes"][number],
    anim: OdysseyModelAnimation,
    state: OdysseyModelAnimationManagerState,
    blendWeight: number,
    discontinuity: boolean,
    cursors?: Int32Array,
    run?: AnimRun
  ){
    if(!anim || !boundNode) return;

    this.modelNode = boundNode.target;
    if(!this.modelNode) return;

    if(RenderPerfStats.enabled){
      RenderPerfStats.animBoundNodesVisited++;
    }

    const w = Math.max(0, Math.min(1, blendWeight));
    const canBlend = w < 1 - 1e-6;

    // Most bones, most frames: position and orientation keys at full weight.
    let sampled = PlainSample.Unhandled;
    if(
      boundNode.plainTransform && !canBlend && cursors &&
      !this.model.wasOffscreen && !this.model.playOutOfPlaceActive && !RenderPerfStats.enabled
    ){
      sampled = this.samplePlainTransform(boundNode, state, discontinuity, cursors, 1);
      if(sampled === PlainSample.Unchanged) return;
      if(sampled === PlainSample.Changed){
        this.markNodeTransformDirty(this.modelNode);
        return;
      }
    }

    anim._position.x = anim._position.y = anim._position.z = 0;
    anim._quaternion.x = anim._quaternion.y = anim._quaternion.z = 0;
    anim._quaternion.w = 1;

    this.positionScale = boundNode.positionScale ?? 1;
    this._prevPosition.copy(this.modelNode.position);
    this._prevQuaternion.copy(this.modelNode.quaternion);
    this._prevScale.copy(this.modelNode.scale);

    this._deferControllerDirty = true;
    try{
      for(let i = 0, cl = boundNode.controllers.length; i < cl; i++){
        const bc: BoundController = boundNode.controllers[i];
        const controller = bc.controller;
        if(!controller || !bc.valid) continue;

        let lastFrame = 0;
        if(controller.frameCount > 1){
          if(cursors){
            let cursor = cursors[bc.cursorIndex];
            if(discontinuity || cursor < 0 || cursor >= controller.data.length){
              cursor = binarySearchFrameCursor(controller.data, state.elapsed);
              if(RenderPerfStats.enabled) RenderPerfStats.animBinarySearchFallbacks++;
            }else{
              cursor = resolveFrameCursor(controller.data, state.elapsed, cursor);
            }
            cursors[bc.cursorIndex] = cursor;
            lastFrame = cursor;
          }else if(run){
            if(!run.frameCursors) run.frameCursors = new Map();
            let cursor = run.frameCursors.get(controller) ?? 0;
            if(discontinuity || cursor < 0 || cursor >= controller.data.length){
              cursor = binarySearchFrameCursor(controller.data, state.elapsed);
              if(RenderPerfStats.enabled) RenderPerfStats.animBinarySearchFallbacks++;
            }else{
              cursor = resolveFrameCursor(controller.data, state.elapsed, cursor);
            }
            run.frameCursors.set(controller, cursor);
            lastFrame = cursor;
          }else{
            if(!state.frameCursors) state.frameCursors = new Map();
            let cursor = state.frameCursors.get(controller) ?? 0;
            if(discontinuity){
              cursor = binarySearchFrameCursor(controller.data, state.elapsed);
              if(RenderPerfStats.enabled) RenderPerfStats.animBinarySearchFallbacks++;
            }else{
              cursor = resolveFrameCursor(controller.data, state.elapsed, cursor);
            }
            state.frameCursors.set(controller, cursor);
            lastFrame = cursor;
          }
        }

        this.applyControllerSample(
          anim,
          state,
          controller,
          lastFrame,
          w,
          canBlend,
          bc
        );
      }
    }finally{
      this._deferControllerDirty = false;
    }

    if(sampled === PlainSample.UnhandledChanged || this.nodeTransformChanged()){
      if(RenderPerfStats.enabled) RenderPerfStats.animTransformWrites++;
      this.markNodeTransformDirty(this.modelNode);
    }else if(RenderPerfStats.enabled){
      RenderPerfStats.animUnchangedTransforms++;
    }
  }

  /**
   * Sample a node whose keys are all plain positions and orientations: what
   * PositionController and OrientationController work out, without a call and
   * several vector copies per key. A curved (bezier) key, or an emitter, is
   * left to the controllers.
   *
   * The keys either side of the time are worked out once and kept in
   * boundNode.spans until playback leaves them. A bone keyed to the same turn
   * at both holds it: blending a turn with itself only wobbles its last digit,
   * which would recompose the bone and the skins on it every frame.
   */
  private samplePlainTransform(
    boundNode: BoundAnimation["nodes"][number],
    state: OdysseyModelAnimationManagerState,
    discontinuity: boolean,
    cursors: Int32Array,
    blend: number
  ): PlainSample {
    const node = this.modelNode;
    const elapsed = state.elapsed;
    const controllers = boundNode.controllers;
    const spans = boundNode.spans;
    const kept = !discontinuity && !OdysseyModelAnimationManager.keysMayChange;
    const scale = boundNode.positionScale;
    let changed = false;
    for(let i = 0, cl = controllers.length; i < cl; i++){
      const bc = controllers[i];
      const o = bc.cursorIndex * SPAN_STRIDE;
      if(kept && elapsed >= spans[o] && elapsed < spans[o + 1]){
        const kind: SpanKind = spans[o + 2];
        let x = spans[o + 3], y = spans[o + 4], z = spans[o + 5];
        if(kind === SpanKind.Curve){
          if(writeCurve(node, bc.curve, (elapsed - spans[o]) / (spans[o + 1] - spans[o]), blend)) changed = true;
          continue;
        }
        if(kind <= SpanKind.Move){
          if(kind === SpanKind.Move){
            const fl = (elapsed - spans[o]) / (spans[o + 1] - spans[o]);
            x += spans[o + 7] * fl;
            y += spans[o + 8] * fl;
            z += spans[o + 9] * fl;
          }
          if(writePosition(node, x, y, z, blend)) changed = true;
          continue;
        }
        let w = spans[o + 6];
        if(kind !== SpanKind.HoldTurn){
          let t = (elapsed - spans[o]) / (spans[o + 1] - spans[o]);
          let s = 1 - t;
          if(kind === SpanKind.WideTurn){
            const theta = spans[o + 11], sin = spans[o + 12];
            s = Math.sin(s * theta) / sin;
            t = Math.sin(t * theta) / sin;
          }
          x = x * s + spans[o + 7] * t;
          y = y * s + spans[o + 8] * t;
          z = z * s + spans[o + 9] * t;
          w = w * s + spans[o + 10] * t;
          if(kind === SpanKind.NarrowTurn){
            const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
            x *= l; y *= l; z *= l; w *= l;
          }
        }
        if(writeTurn(node, x, y, z, w, blend)) changed = true;
        continue;
      }
      const data = bc.controller.data as PlainKey[];
      const isPosition = bc.kind === BoundControllerKind.TransformPos;
      if(!isPosition && node.emitter) return changed ? PlainSample.UnhandledChanged : PlainSample.Unhandled;

      let last = data[0];
      let next = last;
      let fl = 0;
      // How long this pair of keys holds (never, where it can't be kept).
      let from = 0, until = 0;
      const single = bc.controller.frameCount === 1;
      if(single){
        from = -Infinity;
        until = Infinity;
      }else{
        let cursor = cursors[bc.cursorIndex];
        if(discontinuity || cursor < 0 || cursor >= data.length) cursor = binarySearchFrameCursor(data, elapsed);
        else cursor = resolveFrameCursor(data, elapsed, cursor);
        cursors[bc.cursorIndex] = cursor;
        last = data[cursor];
        if(!last) return changed ? PlainSample.UnhandledChanged : PlainSample.Unhandled;
        next = data[cursor + 1];
        if(next){
          const dt = next.time - last.time;
          fl = dt === 0 ? 0 : (elapsed - last.time) / dt;
          if(elapsed >= last.time && elapsed < next.time){ from = last.time; until = next.time; }
        }else{
          // Past the last key: hold it.
          fl = 1;
          if(elapsed >= last.time){ from = last.time; until = Infinity; }
          next = last;
          last = data[cursor - 1] || last;
        }
        if(elapsed < last.time) fl = 0;
        if(fl !== fl) fl = 0;
        else if(fl > 1) fl = 1;
        else if(fl < 0) fl = 0;
        if(isPosition && last !== next && (last.isBezier || next.isBezier)){
          const rest = restKey(node);
          const curve = bc.curve ??= new Float64Array(12);
          layCurve(curve, last, next, scale, rest ? rest.x : 0, rest ? rest.y : 0, rest ? rest.z : 0);
          if(until === Infinity) keepSpan(spans, o, from, until, SpanKind.HoldPosition, curve[9], curve[10], curve[11], 0);
          else if(until !== 0) keepSpan(spans, o, from, until, SpanKind.Curve, 0, 0, 0, 0);
          if(writeCurve(node, curve, fl, blend)) changed = true;
          continue;
        }
      }

      if(isPosition){
        const rest = restKey(node);
        const bx = rest ? rest.x : 0, by = rest ? rest.y : 0, bz = rest ? rest.z : 0;
        let x = last.x * scale + bx, y = last.y * scale + by, z = last.z * scale + bz;
        if(!single){
          const dx = (next.x - last.x) * scale, dy = (next.y - last.y) * scale, dz = (next.z - last.z) * scale;
          if(until !== Infinity && (dx !== 0 || dy !== 0 || dz !== 0)){
            keepSpan(spans, o, from, until, SpanKind.Move, x, y, z, 0);
            spans[o + 7] = dx; spans[o + 8] = dy; spans[o + 9] = dz;
            until = 0;
          }
          x += dx * fl;
          y += dy * fl;
          z += dz * fl;
        }
        if(until !== 0) keepSpan(spans, o, from, until, SpanKind.HoldPosition, x, y, z, 0);
        if(writePosition(node, x, y, z, blend)) changed = true;
        continue;
      }

      let x = last.x, y = last.y, z = last.z, w = last.w;
      if(next !== last){
        let nx = next.x, ny = next.y, nz = next.z, nw = next.w;
        let dot = x * nx + y * ny + z * nz + w * nw;
        if(dot < 0){
          nx = -nx; ny = -ny; nz = -nz; nw = -nw;
          dot = -dot;
        }
        const wide = dot < 0.9995;
        const theta = wide ? Math.acos(dot) : 0;
        const sin = wide ? Math.sin(theta) : 1;
        if(!wide && nx === x && ny === y && nz === z && nw === w) fl = 0;
        else if(until !== Infinity){
          keepSpan(spans, o, from, until, wide ? SpanKind.WideTurn : SpanKind.NarrowTurn, x, y, z, w);
          spans[o + 7] = nx; spans[o + 8] = ny; spans[o + 9] = nz; spans[o + 10] = nw;
          spans[o + 11] = theta; spans[o + 12] = sin;
          until = 0;
        }
        let s = 1 - fl;
        let t = fl;
        if(wide){
          s = Math.sin(s * theta) / sin;
          t = Math.sin(t * theta) / sin;
        }
        x = x * s + nx * t;
        y = y * s + ny * t;
        z = z * s + nz * t;
        w = w * s + nw * t;
        if(!wide){
          let l = Math.sqrt(x * x + y * y + z * z + w * w);
          if(l === 0){
            x = 0; y = 0; z = 0; w = 1;
          }else{
            l = 1 / l;
            x *= l; y *= l; z *= l; w *= l;
          }
        }
      }
      if(until !== 0) keepSpan(spans, o, from, until, SpanKind.HoldTurn, x, y, z, w);
      if(writeTurn(node, x, y, z, w, blend)) changed = true;
    }
    return changed ? PlainSample.Changed : PlainSample.Unchanged;
  }

  private nodeTransformChanged(): boolean {
    const n = this.modelNode;
    if(!n) return false;
    const p = n.position;
    const s = n.scale;
    if(
      p.x !== this._prevPosition.x ||
      p.y !== this._prevPosition.y ||
      p.z !== this._prevPosition.z
    ){
      return true;
    }
    if(
      s.x !== this._prevScale.x ||
      s.y !== this._prevScale.y ||
      s.z !== this._prevScale.z
    ){
      return true;
    }
    return !this.quaternionsEqual(n.quaternion, this._prevQuaternion);
  }

  /** Exact equality with q/-q equivalence. */
  private quaternionsEqual(a: QuaternionLike, b: QuaternionLike): boolean {
    return (
      (a.x === b.x && a.y === b.y && a.z === b.z && a.w === b.w) ||
      (a.x === -b.x && a.y === -b.y && a.z === -b.z && a.w === -b.w)
    );
  }

  private isPlayOutOfPlaceRootNode(node: IAnimatedNode | undefined): boolean {
    if(!node || !this.model) return false;
    return node === this.model || node === this.model.rootdummy;
  }

  private computeInterpolationFactor(
    state: OdysseyModelAnimationManagerState,
    last: IOdysseyControllerFrameGeneric,
    next: IOdysseyControllerFrameGeneric | undefined,
    lastFrame: number,
    controller: OdysseyController
  ): { last: IOdysseyControllerFrameGeneric; next: IOdysseyControllerFrameGeneric; fl: number } {
    let fl = 0;
    let useLast = last;
    let useNext = next;
    if(useNext){
      const dt = useNext.time - useLast.time;
      if(dt === 0){
        fl = 0;
      }else{
        fl = (state.elapsed - useLast.time) / dt;
      }
    }else{
      fl = 1;
      useNext = controller.data[lastFrame];
      useLast = controller.data[lastFrame - 1] || controller.data[lastFrame];
    }
    if(state.elapsed < useLast.time) fl = 0;
    if(fl === Infinity || fl === -Infinity) fl = 1;
    if(isNaN(fl)) fl = 0;
    if(fl > 1) fl = 1;
    if(fl < 0) fl = 0;
    const out = _interp;
    out.last = useLast;
    out.next = useNext;
    out.fl = fl;
    return out;
  }

  /**
   * Shared last/next/fl interpolation + blend.
   * Returns true if a transform channel was written (for diagnostics).
   * Dirty marking is owned by updateAnimationNodeBound change detection.
   */
  private applyControllerSample(
    anim: OdysseyModelAnimation,
    state: OdysseyModelAnimationManagerState,
    controller: OdysseyController,
    lastFrame: number,
    w: number,
    canBlend: boolean,
    bc?: BoundController
  ): boolean {
    if(
      this.model?.playOutOfPlaceActive &&
      this.isPlayOutOfPlaceRootNode(this.modelNode) &&
      (
        controller.type == OdysseyModelControllerType.Position ||
        controller.type == OdysseyModelControllerType.Orientation
      )
    ){
      return false;
    }

    if(RenderPerfStats.enabled){
      RenderPerfStats.animControllerSamples++;
      if(bc?.constant || controller.frameCount === 1){
        RenderPerfStats.animConstantSamples++;
      }
    }

    let last: IOdysseyControllerFrameGeneric = controller.data[lastFrame];
    if(!last && controller.frameCount !== 1) return false;

    const nextRaw: IOdysseyControllerFrameGeneric | undefined =
      controller.frameCount > 1 ? controller.data[lastFrame + 1] : undefined;
    const { last: useLast, next: useNext, fl } = this.computeInterpolationFactor(
      state,
      last || controller.data[0],
      nextRaw,
      lastFrame,
      controller
    );

    // --- Full weight ---
    if(!canBlend){
      if(controller.frameCount == 1){
        controller.setFrame(this, anim, controller.data[0]);
      }else{
        controller.animate(this, anim, useLast, useNext, fl);
      }
      const channel = bc?.channel;
      if(channel){
        channel.last = useLast;
        channel.next = useNext;
        channel.fl = fl;
        channel.mixed = undefined;
      }
      return (
        controller.type === OdysseyModelControllerType.Position ||
        controller.type === OdysseyModelControllerType.Orientation ||
        controller.type === OdysseyModelControllerType.Scale
      );
    }

    // --- Partial weight: stateless sample for Position / mesh Orientation ---
    if(controller.type == OdysseyModelControllerType.Position){
      const posCtrl = controller as PositionController;
      if(typeof posCtrl.samplePosition === "function"){
        if(controller.frameCount == 1){
          posCtrl.samplePositionFrame(this, anim, controller.data[0], this._animPosition2);
        }else{
          posCtrl.samplePosition(this, anim, useLast, useNext, fl, this._animPosition2);
        }
        this.modelNode.position.lerp(this._animPosition2, w);
        return true;
      }
      this._animPosition.copy(this.modelNode.position);
      if(controller.frameCount == 1){
        controller.setFrame(this, anim, controller.data[0]);
      }else{
        controller.animate(this, anim, useLast, useNext, fl);
      }
      this._animPosition2.copy(this.modelNode.position);
      this.modelNode.position.copy(this._animPosition);
      this.modelNode.position.lerp(this._animPosition2, w);
      return true;
    }

    if(controller.type == OdysseyModelControllerType.Orientation){
      const oriCtrl = controller as OrientationController;
      if(
        typeof oriCtrl.sampleOrientation === "function" &&
        !this.modelNode.emitter
      ){
        if(controller.frameCount == 1){
          oriCtrl.sampleOrientationFrame(this, anim, controller.data[0], this._animQuaternion2);
        }else if(
          !oriCtrl.sampleOrientation(this, anim, useLast, useNext, fl, this._animQuaternion2)
        ){
          // Emitter / unsupported — fall through to live path
          this._animQuaternion.copy(this.modelNode.quaternion);
          controller.animate(this, anim, useLast, useNext, fl);
          this._animQuaternion2.copy(this.modelNode.quaternion);
          this.modelNode.quaternion.copy(this._animQuaternion);
          this.modelNode.quaternion.slerp(this._animQuaternion2, w);
          return true;
        }
        this.modelNode.quaternion.slerp(this._animQuaternion2, w);
        return true;
      }
      this._animQuaternion.copy(this.modelNode.quaternion);
      if(controller.frameCount == 1){
        controller.setFrame(this, anim, controller.data[0]);
      }else{
        controller.animate(this, anim, useLast, useNext, fl);
      }
      this._animQuaternion2.copy(this.modelNode.quaternion);
      this.modelNode.quaternion.copy(this._animQuaternion);
      this.modelNode.quaternion.slerp(this._animQuaternion2, w);
      return true;
    }

    if(controller.type === OdysseyModelControllerType.Scale){
      const size = (controller as ScaleController).sampleScale(this, useLast, useNext, fl);
      this.modelNode.scale.lerp(this._vec3.setScalar(size), w);
      return true;
    }

    // Colours, lights, materials and particles blend from the value they have.
    const channel = bc?.channel;
    if(!channel) return false;
    const mixed = channel.mixed ?? {} as IOdysseyControllerFrameGeneric;
    const known = !!channel.mixed || !!channel.last;
    if(!channel.mixed && known) sampleFrame(channel.last, channel.next, channel.fl, mixed);
    sampleFrame(useLast, useNext, fl, _sample);
    if(!known){
      Object.assign(mixed, _sample);
    }else if(typeof _sample.value === "number"){
      mixed.value += (_sample.value - mixed.value) * w;
    }else{
      mixed.x += (_sample.x - mixed.x) * w;
      mixed.y += (_sample.y - mixed.y) * w;
      mixed.z += (_sample.z - mixed.z) * w;
    }
    channel.mixed = mixed;
    controller.setFrame(this, anim, mixed);
    return false;
  }
}

/** How {@link OdysseyModelAnimationManager} got on sampling a node's plain keys. */
const enum PlainSample {
  /** Left to the controllers, nothing written yet. */
  Unhandled,
  /** Left to the controllers, after the node was already moved. */
  UnhandledChanged,
  Unchanged,
  Changed,
}

/** How a kept pair of keys is sampled: positions first, turns after. */
const enum SpanKind {
  HoldPosition,
  Move,
  HoldTurn,
  /** Near enough to blend straight and normalize. */
  NarrowTurn,
  WideTurn,
  /** Along BoundController.curve. */
  Curve,
}

/** Keep the pair of keys (or the one value held) for the times in [from, until). */
function keepSpan(spans: Float64Array, o: number, from: number, until: number, kind: SpanKind, x: number, y: number, z: number, w: number): void {
  spans[o] = from;
  spans[o + 1] = until;
  spans[o + 2] = kind;
  spans[o + 3] = x;
  spans[o + 4] = y;
  spans[o + 5] = z;
  spans[o + 6] = w;
}

/** Place the node, `blend` of the way from where it is; true when that moves it. */
function writePosition(node: IAnimatedNode, x: number, y: number, z: number, blend: number): boolean {
  const p = node.position;
  const px = p.x, py = p.y, pz = p.z;
  if(blend !== 1){
    x = px + (x - px) * blend;
    y = py + (y - py) * blend;
    z = pz + (z - pz) * blend;
  }
  if(px === x && py === y && pz === z) return false;
  p.set(x, y, z);
  return true;
}

/** The curve joining two keys (see sampleKeyPair), sized and moved to the node's rest position: four points. */
function layCurve(curve: Float64Array, last: PlainKey, next: PlainKey, scale: number, bx: number, by: number, bz: number): void {
  const leave = last.c, arrive = next.b;
  curve[0] = last.x * scale + bx; curve[1] = last.y * scale + by; curve[2] = last.z * scale + bz;
  curve[3] = curve[0] + (leave?.x || 0) * scale; curve[4] = curve[1] + (leave?.y || 0) * scale; curve[5] = curve[2] + (leave?.z || 0) * scale;
  curve[9] = next.x * scale + bx; curve[10] = next.y * scale + by; curve[11] = next.z * scale + bz;
  curve[6] = curve[9] + (arrive?.x || 0) * scale; curve[7] = curve[10] + (arrive?.y || 0) * scale; curve[8] = curve[11] + (arrive?.z || 0) * scale;
}

/** Place the node `t` of the way along a curve, `blend` of the way there from where it is; true when that moves it. */
function writeCurve(node: IAnimatedNode, curve: Float64Array, t: number, blend: number): boolean {
  const s = 1 - t;
  const a = s * s * s, b = 3 * s * s * t, c = 3 * s * t * t, d = t * t * t;
  return writePosition(node,
    a * curve[0] + b * curve[3] + c * curve[6] + d * curve[9],
    a * curve[1] + b * curve[4] + c * curve[7] + d * curve[10],
    a * curve[2] + b * curve[5] + c * curve[8] + d * curve[11],
    blend);
}

const _turn = new Quaternion(), _turnTo = new Quaternion();

/** Turn the node, `blend` of the way from how it is; true when that moves it. */
function writeTurn(node: IAnimatedNode, x: number, y: number, z: number, w: number, blend: number): boolean {
  const q = node.quaternion;
  const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
  if(blend !== 1){
    _turn.set(qx, qy, qz, qw).slerp(_turnTo.set(x, y, z, w), blend);
    x = _turn.x; y = _turn.y; z = _turn.z; w = _turn.w;
  }
  if(qx === x && qy === y && qz === z && qw === w) return false;
  q.set(x, y, z, w);
  // The negated quaternion is the same turn.
  return qx !== -x || qy !== -y || qz !== -z || qw !== -w;
}

type PlainKey = IOdysseyControllerFrameGeneric & { x: number; y: number; z: number; w: number };

let touchBatches = 0;

/** The first key of the node's own position controller (its rest place), found once a node. */
function restKey(node: IAnimatedNode): PlainKey | undefined {
  const helpers = node.controllerHelpers;
  if(helpers.hasPosition === undefined){
    helpers.position = node.controllers.get(OdysseyModelControllerType.Position);
    helpers.hasPosition = helpers.position !== undefined;
  }
  return helpers.hasPosition ? helpers.position.data[0] : undefined;
}

/** A channel's value between two keys: a single number, or a colour. */
function sampleFrame(
  last: IOdysseyControllerFrameGeneric,
  next: IOdysseyControllerFrameGeneric,
  fl: number,
  out: IOdysseyControllerFrameGeneric
): void {
  if(typeof last.value === "number"){
    out.value = OdysseyController.lerp1(last, next, fl);
  }else{
    out.value = undefined;
    sampleKeyPair(last, next, fl, out);
  }
}

/** Mark a bound node's frame cursors unknown, so its next sample searches rather than walks. */
function invalidateCursors(node: BoundAnimation["nodes"][number], cursors: Int32Array | undefined): void {
  if(!cursors) return;
  for(const bc of node.controllers) cursors[bc.cursorIndex] = -1;
}
