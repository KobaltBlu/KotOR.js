/**
 * Update-loop arming helpers for GameState.
 * Keeps at most one live RAF/timeout/MessageChannel and derives uncapped yield from JS-thread work.
 *
 * Uncapped (V-Sync off) pacing has three layers of back-pressure:
 *  1. Render-step starvation: a no-op RAF heartbeat records when the browser
 *     last got a rendering opportunity (which is also when rAF-aligned input
 *     such as pointermove/wheel is dispatched). If it has been missed, the next
 *     tick waits for a RAF instead of a task.
 *  2. Adaptive yield: the idle gap after each tick scales with smoothed work
 *     times a back-off ratio that doubles on starvation and decays while healthy.
 *  3. GPU fences: never queue more than MAX_GPU_FRAMES_IN_FLIGHT unfinished
 *     frames. A tick that finds the GPU that far behind skips its draw rather
 *     than waiting, so simulation keeps running while the GPU catches up.
 *
 * The experimental gpu-completion scheduler keeps layer 1 and the input
 * breath, drops the adaptive yield, and replaces layer 3's skipped draws with
 * waiting: a full GPU arms the next tick from the oldest frame's completion.
 */

/**
 * Yield after uncapped Update work so the browser gets a real idle boundary.
 * workMs is JS-thread occupancy for this tick (not Clock/sim delta).
 * Browsers may clamp nested timeouts; 1ms is a lower bound, not a promise.
 */
export function uncappedYieldMs(workMs: number): number {
  return Math.min(8, Math.max(1, Math.ceil(workMs / 8)));
}

/**
 * Nested setTimeout is clamped to ~4ms in browsers. Yields at or below that
 * threshold use MessageChannel when the tick was busy, so gameplay is not
 * paced by the clamp. Idle / near-empty ticks always use setTimeout(0) so
 * input and painting are not starved by a MessageChannel spin.
 */
export const MESSAGE_CHANNEL_YIELD_MS = 4;

/**
 * Below this workMs the uncapped loop is spinning (main menu / init).
 * Always arm setTimeout(0) — MessageChannel chains starve mouse/pointer events.
 * Nested timer clamp caps idle FPS around ~250, which still feels uncapped
 * while keeping the event loop responsive. In-game ticks (~2ms) are real work:
 * they take the MessageChannel path, with INPUT_BREATH_INTERVAL_MS keeping input
 * flowing.
 */
export const IDLE_WORK_MS = 1;

/**
 * Even on busy MessageChannel frames, force a setTimeout(0) at least this often
 * so input is not queued behind an unbroken port-message chain.
 */
export const INPUT_BREATH_INTERVAL_MS = 16;

/** Base back-off ratio: idle gap = work / 8 (matches uncappedYieldMs). */
export const BACKOFF_BASE_RATIO = 1 / 8;
/** Ceiling: idle gap may grow to equal the tick's own work (50% duty). */
export const BACKOFF_MAX_RATIO = 1;
/** Per healthy rendering opportunity, ratio decays toward base by this factor. */
export const BACKOFF_DECAY = 0.95;
/** Largest adaptive timeout gap, so back-off never drops below ~60 ticks/s on its own. */
export const MAX_BACKOFF_YIELD_MS = 16;

/** Missed-render threshold, in multiples of the measured display frame interval. */
export const RENDER_STARVED_FRAMES = 2;
/** Absolute floor for the starvation threshold (high-refresh displays). */
export const RENDER_STARVED_MIN_MS = 20;
/** Default display frame interval before the heartbeat has measured one. */
export const DEFAULT_FRAME_INTERVAL_MS = 1000 / 60;

/** Frames the CPU may run ahead of the GPU while uncapped. */
export const MAX_GPU_FRAMES_IN_FLIGHT = 2;
/** Give up waiting on a GPU fence after this long (driver stall / lost context). */
export const MAX_GPU_FENCE_WAIT_MS = 100;

/**
 * How uncapped ticks are paced.
 *  - adaptive: a tick every time the thread yields; ticks that find the GPU
 *    full simulate without drawing.
 *  - gpu-completion: a tick only when the GPU can take another frame, so every
 *    tick draws; when the GPU is full, the oldest frame's completion arms the
 *    next tick (no polling, and no simulation-only ticks).
 */
export type UncappedScheduler = 'adaptive' | 'gpu-completion';
export const UNCAPPED_SCHEDULERS: readonly UncappedScheduler[] = ['adaptive', 'gpu-completion'];

/** The task that runs the next busy gpu-completion tick. */
export type TickTaskSource = 'message-channel' | 'post-task' | 'timeout';
export const TICK_TASK_SOURCES: readonly TickTaskSource[] = ['message-channel', 'post-task', 'timeout'];

export const MIN_FRAMES_IN_FLIGHT = 1;
export const MAX_FRAMES_IN_FLIGHT = 4;

/** Counters since the last reset, for comparing schedulers. */
export interface UpdateLoopStats {
  /** Ticks armed. */
  ticks: number;
  /** Ticks that waited for the GPU to finish a frame first. */
  gpuWaits: number;
  /** Total time spent waiting on the GPU, ms. */
  gpuWaitMs: number;
  /** Waits the fence timeout ended (the completion never came). */
  gpuWaitTimeouts: number;
  /** Ticks moved onto requestAnimationFrame because the browser missed rendering. */
  starvedTicks: number;
  /** performance.now() at the last reset. */
  since: number;
}

function emptyStats(now: number): UpdateLoopStats {
  return { ticks: 0, gpuWaits: 0, gpuWaitMs: 0, gpuWaitTimeouts: 0, starvedTicks: 0, since: now };
}

type PostTask = (callback: () => void, options?: { priority?: 'user-blocking' | 'user-visible' | 'background' }) => Promise<unknown>;

function postTaskFn(): PostTask | null {
  const scheduler = (globalThis as { scheduler?: { postTask?: PostTask } }).scheduler;
  return typeof scheduler?.postTask === 'function' ? scheduler.postTask.bind(scheduler) : null;
}

/** Smoothing for the work-time EWMA (weight of the newest sample). */
const WORK_EWMA_ALPHA = 0.2;
/** Smoothing for the display frame interval EWMA. */
const FRAME_EWMA_ALPHA = 0.1;

/**
 * Graphics Options.V-Sync — defaults on (RAF-paced). Missing/empty → enabled;
 * existing V-Sync=0 stays uncapped until the user changes it.
 */
export function isVSyncEnabledRaw(raw: unknown, hasConfig: boolean): boolean {
  if(!hasConfig) return true;
  if(raw === undefined || raw === null || raw === '') return true;
  return String(raw) !== '0';
}

/**
 * Whether ticks follow the display (requestAnimationFrame): with V-Sync on,
 * and with V-Sync off while no module is loaded, since the main menu and its
 * screens gain nothing from drawing faster than the screen shows them.
 */
export function paceToDisplay(vsync: boolean, moduleLoaded: boolean): boolean {
  return vsync || !moduleLoaded;
}

/** Adaptive idle gap: ceil(work * ratio), clamped to 1..MAX_BACKOFF_YIELD_MS. */
export function backoffYieldMs(workMs: number, ratio: number): number {
  return Math.min(MAX_BACKOFF_YIELD_MS, Math.max(1, Math.ceil(workMs * ratio)));
}

/**
 * Bounds how far the CPU runs ahead of the GPU. Each uncapped tick that drew
 * records the queue's submitted work after its frame; a later tick may draw
 * only while fewer than MAX_GPU_FRAMES_IN_FLIGHT of those are still pending.
 */
export class GpuFrameFence {
  /** Frames that may be unfinished at once before another draw waits. */
  limit = MAX_GPU_FRAMES_IN_FLIGHT;
  private queue: GPUQueue | null = null;
  private pendingCount = 0;
  /** One promise a tracked frame, oldest first; each settles when that frame's GPU work is done. */
  private readonly frames: Promise<void>[] = [];
  private epoch = 0;
  private waitStartedAt = 0;

  attach(queue: GPUQueue | null): void {
    if(queue === this.queue) return;
    this.reset();
    this.queue = queue;
  }

  /** Drawn frames whose GPU work has not finished yet. */
  get pending(): number {
    return this.pendingCount;
  }

  /** Record the end of this frame's GPU work. */
  insert(): void {
    const queue = this.queue;
    if(!queue || this.pendingCount > this.limit) return;
    const epoch = this.epoch;
    this.pendingCount++;
    // The queue finishes work in submission order, so the oldest frame settles first.
    const settled = queue.onSubmittedWorkDone().then(() => {}, () => {}).then(() => {
      if(epoch !== this.epoch) return;
      this.pendingCount = Math.max(0, this.pendingCount - 1);
      this.frames.shift();
    });
    this.frames.push(settled);
  }

  /** True while `limit` frames are unfinished. */
  get full(): boolean {
    return !!this.queue && this.pendingCount >= this.limit;
  }

  /**
   * Settles once the oldest unfinished frame is done (at once when none is
   * tracked). Waiting on it does not poll: the GPU's completion wakes the caller.
   */
  oldest(): Promise<void> {
    return this.frames[0] ?? Promise.resolve();
  }

  /** True when another frame may be queued. */
  isReady(now: number): boolean {
    if(!this.queue) return true;
    if(this.pendingCount < this.limit){
      this.waitStartedAt = 0;
      return true;
    }
    if(this.waitStartedAt === 0){
      this.waitStartedAt = now;
      return false;
    }
    if(now - this.waitStartedAt >= MAX_GPU_FENCE_WAIT_MS){
      // Work never completed in time; stop tracking it rather than freeze.
      this.reset();
      return true;
    }
    return false;
  }

  reset(): void {
    this.epoch++;
    this.pendingCount = 0;
    this.frames.length = 0;
    this.waitStartedAt = 0;
  }
}

/**
 * Owns the pending Update callback. Invariant: at most one valid future tick.
 */
export class UpdateLoopArm {
  rafId = 0;
  timeoutId = 0;
  generation = 0;
  /** True while a MessageChannel port message is outstanding (cannot cancel). */
  channelPending = false;

  /** Current uncapped back-off ratio (BACKOFF_BASE_RATIO..BACKOFF_MAX_RATIO). */
  backoffRatio = BACKOFF_BASE_RATIO;
  /** Smoothed JS work per tick, ms. */
  workEwmaMs = -1;
  /** Measured display frame interval, ms. */
  frameIntervalMs = DEFAULT_FRAME_INTERVAL_MS;
  /** performance.now() of the last rendering opportunity seen by the heartbeat. */
  lastRenderAt = 0;

  /** Optional GPU back-pressure gate, consulted before each uncapped draw. */
  gpuFence: GpuFrameFence | null = null;
  /** How uncapped ticks are paced (V-Sync on always follows the display). */
  scheduler: UncappedScheduler = 'adaptive';
  /** The task gpu-completion arms for a busy tick. */
  taskSource: TickTaskSource = 'message-channel';
  /** Frames the CPU may run ahead of the GPU while uncapped. */
  framesInFlight = MAX_GPU_FRAMES_IN_FLIGHT;
  stats: UpdateLoopStats = emptyStats(0);
  /** performance.now() of last setTimeout input breath (idle or interval). */
  private lastInputBreathAt = 0;

  private channel: MessageChannel | undefined;
  private channelToken = 0;
  private heartbeatId = 0;
  /** True while a tick waits on the GPU (a completion promise, which cannot be cancelled). */
  gpuWaitPending = false;
  private gpuWaitToken = 0;
  private gpuWaitGuardId = 0;
  /** True while a scheduler.postTask task is outstanding. */
  postTaskPending = false;
  private postTaskToken = 0;

  private ensureChannel(): MessageChannel {
    if(!this.channel){
      this.channel = new MessageChannel();
    }
    return this.channel;
  }

  clear(): void {
    if(this.rafId){
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if(this.timeoutId){
      clearTimeout(this.timeoutId);
      this.timeoutId = 0;
    }
    // Posted messages cannot be cancelled — bump token so stale handlers no-op.
    if(this.channelPending){
      this.channelToken++;
      this.channelPending = false;
    }
    // Neither can a posted task or a GPU completion.
    if(this.postTaskPending){
      this.postTaskToken++;
      this.postTaskPending = false;
    }
    if(this.gpuWaitPending){
      this.gpuWaitToken++;
      this.gpuWaitPending = false;
    }
    if(this.gpuWaitGuardId){
      clearTimeout(this.gpuWaitGuardId);
      this.gpuWaitGuardId = 0;
    }
  }

  get armedCount(): number {
    return (this.rafId ? 1 : 0) + (this.timeoutId ? 1 : 0) + (this.channelPending ? 1 : 0)
      + (this.postTaskPending ? 1 : 0) + (this.gpuWaitPending ? 1 : 0);
  }

  /** Start the counters again (the debug menu's rates read them). */
  resetStats(now: number = performance.now()): void {
    this.stats = emptyStats(now);
  }

  get heartbeatRunning(): boolean {
    return this.heartbeatId !== 0;
  }

  /**
   * No-op RAF loop while uncapped. Each firing marks a rendering opportunity
   * (style/paint and rAF-aligned input ran) and relaxes the back-off ratio.
   */
  private startHeartbeat(now: number): void {
    if(this.heartbeatId) return;
    this.lastRenderAt = now;
    const beat = (frameTime?: number) => {
      // rAF's timestamp is the refresh-aligned frame start; the callback itself
      // can run late behind a long task, which would skew refresh prediction.
      const now = performance.now();
      const t = (typeof frameTime === 'number' && frameTime > 0 && frameTime <= now) ? frameTime : now;
      const interval = t - this.lastRenderAt;
      // Only learn the display rate from beats that were not themselves starved.
      if(interval > 0 && interval < this.renderStarvedThresholdMs()){
        this.frameIntervalMs += (interval - this.frameIntervalMs) * FRAME_EWMA_ALPHA;
      }
      this.lastRenderAt = t;
      this.backoffRatio = Math.max(BACKOFF_BASE_RATIO, this.backoffRatio * BACKOFF_DECAY);
      this.heartbeatId = requestAnimationFrame(beat);
    };
    this.heartbeatId = requestAnimationFrame(beat);
  }

  stopHeartbeat(): void {
    if(this.heartbeatId){
      cancelAnimationFrame(this.heartbeatId);
      this.heartbeatId = 0;
    }
  }

  renderStarvedThresholdMs(): number {
    return Math.max(RENDER_STARVED_MIN_MS, this.frameIntervalMs * RENDER_STARVED_FRAMES);
  }

  /**
   * V-Sync off draws on every tick the GPU can take: a draw is skipped only
   * while `framesInFlight` drawn frames are still unfinished. gpu-completion
   * arms a tick only once the GPU has room, so its ticks always draw.
   */
  shouldPresentFrame(vsync: boolean, now: number): boolean {
    if(vsync || !this.gpuFence) return true;
    if(this.scheduler === 'gpu-completion') return true;
    this.gpuFence.limit = this.framesInFlight;
    return this.gpuFence.isReady(now);
  }

  isRenderStarved(now: number): boolean {
    return this.heartbeatId !== 0 && now - this.lastRenderAt > this.renderStarvedThresholdMs();
  }

  private recordWork(workMs: number): void {
    this.workEwmaMs = this.workEwmaMs < 0
      ? workMs
      : this.workEwmaMs + (workMs - this.workEwmaMs) * WORK_EWMA_ALPHA;
  }

  private armRaf(generation: number, onTick: () => void): void {
    this.rafId = requestAnimationFrame(() => {
      this.rafId = 0;
      if(generation !== this.generation) return;
      onTick();
    });
  }

  private armMessageChannel(generation: number, onTick: () => void): void {
    const token = this.channelToken;
    const channel = this.ensureChannel();
    this.channelPending = true;
    channel.port1.onmessage = () => {
      if(token !== this.channelToken) return;
      this.channelPending = false;
      if(generation !== this.generation) return;
      onTick();
    };
    channel.port2.postMessage(null);
  }

  private armPostTask(generation: number, onTick: () => void): boolean {
    const postTask = postTaskFn();
    if(!postTask) return false;
    const token = this.postTaskToken;
    this.postTaskPending = true;
    postTask(() => {
      if(token !== this.postTaskToken) return;
      this.postTaskPending = false;
      if(generation !== this.generation) return;
      onTick();
    }, { priority: 'user-visible' }).catch(() => { /* aborted */ });
    return true;
  }

  /**
   * gpu-completion: wait for the oldest unfinished frame, then arm the tick.
   * A completion that never comes (a hung or lost device) ends the wait after
   * MAX_GPU_FENCE_WAIT_MS and the fence stops tracking those frames.
   */
  private armGpuWait(generation: number, fence: GpuFrameFence, onTick: () => void): void {
    const token = this.gpuWaitToken;
    const startedAt = performance.now();
    this.gpuWaitPending = true;
    const resume = (timedOut: boolean) => {
      if(token !== this.gpuWaitToken) return;
      this.gpuWaitPending = false;
      if(this.gpuWaitGuardId){
        clearTimeout(this.gpuWaitGuardId);
        this.gpuWaitGuardId = 0;
      }
      if(generation !== this.generation) return;
      this.stats.gpuWaits++;
      this.stats.gpuWaitMs += performance.now() - startedAt;
      if(timedOut){
        this.stats.gpuWaitTimeouts++;
        fence.reset();
      }
      this.armGpuTick(generation, onTick, performance.now(), 1);
    };
    fence.oldest().then(() => resume(false));
    this.gpuWaitGuardId = setTimeout(() => {
      this.gpuWaitGuardId = 0;
      resume(true);
    }, MAX_GPU_FENCE_WAIT_MS) as unknown as number;
  }

  /**
   * gpu-completion with room on the GPU: ride the next frame when the browser
   * has missed rendering, breathe through a timer now and then so input is
   * not stuck behind a chain of tasks, and otherwise post the tick at once.
   */
  private armGpuTick(generation: number, onTick: () => void, now: number, workMs: number): void {
    if(this.isRenderStarved(now)){
      this.stats.starvedTicks++;
      this.lastInputBreathAt = now;
      this.armRaf(generation, onTick);
      return;
    }
    if(workMs < IDLE_WORK_MS || this.lastInputBreathAt === 0 || now - this.lastInputBreathAt >= INPUT_BREATH_INTERVAL_MS){
      this.armTimeout(generation, 0, onTick);
      return;
    }
    if(this.taskSource === 'timeout'){
      this.armTimeout(generation, 0, onTick);
      return;
    }
    if(this.taskSource === 'post-task' && this.armPostTask(generation, onTick)) return;
    this.armMessageChannel(generation, onTick);
  }

  private armTimeout(generation: number, delayMs: number, onTick: () => void): void {
    this.lastInputBreathAt = performance.now();
    this.timeoutId = setTimeout(() => {
      this.timeoutId = 0;
      if(generation !== this.generation) return;
      onTick();
    }, delayMs) as unknown as number;
  }

  /**
   * Clear any prior handle, then arm exactly one RAF (vsync or render-starved),
   * MessageChannel (busy short uncapped), idle/interval setTimeout breath, or
   * adaptive timeout.
   *
   * Do not chain MessageChannel (or scheduler.yield) on idle ticks — that
   * monopolizes the task queue and starves mouse input.
   */
  schedule(vsync: boolean, workMs: number, onTick: () => void): void {
    this.arm(vsync, workMs, onTick, true);
  }

  private arm(vsync: boolean, workMs: number, onTick: () => void, measured: boolean): void {
    const generation = this.generation;
    this.clear();
    if(vsync){
      this.stopHeartbeat();
      this.gpuFence?.reset();
      this.backoffRatio = BACKOFF_BASE_RATIO;
      this.armRaf(generation, onTick);
      return;
    }

    const now = performance.now();
    if(measured) this.recordWork(workMs);
    this.startHeartbeat(now);
    this.stats.ticks++;
    if(this.stats.since === 0) this.stats.since = now;

    if(this.scheduler === 'gpu-completion'){
      const fence = this.gpuFence;
      if(fence){
        fence.limit = this.framesInFlight;
        if(fence.full){
          this.armGpuWait(generation, fence, onTick);
          return;
        }
      }
      this.armGpuTick(generation, onTick, now, workMs);
      return;
    }

    // The browser has missed rendering opportunities (and with them rAF-aligned
    // input). Back off harder and let this tick ride the next frame.
    if(this.isRenderStarved(now)){
      this.backoffRatio = Math.min(BACKOFF_MAX_RATIO, this.backoffRatio * 2);
      this.lastInputBreathAt = now;
      this.armRaf(generation, onTick);
      return;
    }

    const sizedWork = Math.max(workMs, this.workEwmaMs);
    const yieldMs = backoffYieldMs(sizedWork, this.backoffRatio);
    if(yieldMs > MESSAGE_CHANNEL_YIELD_MS){
      this.armTimeout(generation, yieldMs, onTick);
      return;
    }

    // Idle spin (menu / init): always timer-yield so input can drain.
    if(workMs < IDLE_WORK_MS){
      this.armTimeout(generation, 0, onTick);
      return;
    }

    // Busy short tick: prefer MessageChannel, but breathe on a wall-clock
    // interval so port messages cannot form an unbroken input-starving chain.
    if(this.lastInputBreathAt === 0){
      this.lastInputBreathAt = now;
    }else if(now - this.lastInputBreathAt >= INPUT_BREATH_INTERVAL_MS){
      this.armTimeout(generation, 0, onTick);
      return;
    }

    this.armMessageChannel(generation, onTick);
  }

  /**
   * Invalidate pending ticks and re-arm. Safe mid-Update when the enclosing
   * finally also calls schedule() — schedule always clears first.
   */
  applyOption(vsync: boolean, onTick: () => void): void {
    this.generation++;
    this.clear();
    this.arm(vsync, 0, onTick, false);
  }
}

/**
 * Measure JS-thread occupancy for a tick body and schedule afterward (finally).
 */
export function runUpdateTick(
  body: () => void,
  schedule: (workMs: number) => void,
): void {
  const updateStart = performance.now();
  try {
    body();
  } finally {
    schedule(performance.now() - updateStart);
  }
}
