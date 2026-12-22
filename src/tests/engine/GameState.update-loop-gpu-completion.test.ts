/**
 * The experimental gpu-completion scheduler: ticks armed by GPU capacity.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  GpuFrameFence,
  MAX_GPU_FENCE_WAIT_MS,
  UpdateLoopArm,
} from '@engine/runtime/UpdateLoopSchedule';

function polyfillAnimationFrame(): void {
  if(typeof globalThis.requestAnimationFrame === 'function') return;
  globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
    return setTimeout(() => cb(performance.now()), 16) as unknown as number;
  }) as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = ((id: number) => {
    clearTimeout(id);
  }) as typeof cancelAnimationFrame;
}

/** A queue whose submitted work finishes only when the test says so, in order. */
class FakeQueue {
  private readonly waiting: (() => void)[] = [];
  onSubmittedWorkDone(): Promise<void> {
    return new Promise<void>((resolve) => this.waiting.push(resolve));
  }
  finishOldest(): void {
    this.waiting.shift()?.();
  }
  get outstanding(): number {
    return this.waiting.length;
  }
}

const flush = async () => {
  for(let i = 0; i < 5; i++) await Promise.resolve();
};

describe('GpuFrameFence', () => {
  it('counts unfinished frames up to its limit and settles them oldest first', async () => {
    const queue = new FakeQueue();
    const fence = new GpuFrameFence();
    fence.limit = 2;
    fence.attach(queue as unknown as GPUQueue);
    fence.insert();
    expect(fence.full).toBe(false);
    fence.insert();
    expect(fence.pending).toBe(2);
    expect(fence.full).toBe(true);

    const oldest = jest.fn();
    fence.oldest().then(oldest);
    await flush();
    expect(oldest).not.toHaveBeenCalled();

    queue.finishOldest();
    await flush();
    expect(oldest).toHaveBeenCalledTimes(1);
    expect(fence.pending).toBe(1);
    expect(fence.full).toBe(false);
  });

  it('stops tracking frames from before a reset', async () => {
    const queue = new FakeQueue();
    const fence = new GpuFrameFence();
    fence.attach(queue as unknown as GPUQueue);
    fence.insert();
    fence.reset();
    fence.insert();
    queue.finishOldest();
    await flush();
    // The finished frame belonged to the old epoch: the new one is still pending.
    expect(fence.pending).toBe(1);
  });

  it('starts over when the device (and its queue) changes', () => {
    const fence = new GpuFrameFence();
    fence.attach(new FakeQueue() as unknown as GPUQueue);
    fence.insert();
    fence.attach(new FakeQueue() as unknown as GPUQueue);
    expect(fence.pending).toBe(0);
  });
});

describe('UpdateLoopArm gpu-completion', () => {
  let arm: UpdateLoopArm;
  let onTick: jest.Mock;
  let queue: FakeQueue;
  let fence: GpuFrameFence;

  beforeEach(() => {
    polyfillAnimationFrame();
    jest.useFakeTimers({ doNotFake: ['queueMicrotask'] });
    arm = new UpdateLoopArm();
    arm.scheduler = 'gpu-completion';
    arm.framesInFlight = 2;
    queue = new FakeQueue();
    fence = new GpuFrameFence();
    fence.attach(queue as unknown as GPUQueue);
    arm.gpuFence = fence;
    onTick = jest.fn();
  });

  afterEach(() => {
    arm.clear();
    arm.stopHeartbeat();
    // An open port keeps the test process alive.
    (arm as unknown as { channel?: MessageChannel }).channel?.port1.close();
    jest.useRealTimers();
  });

  it('draws on every tick it arms', () => {
    expect(arm.shouldPresentFrame(false, performance.now())).toBe(true);
    fence.insert();
    fence.insert();
    expect(arm.shouldPresentFrame(false, performance.now())).toBe(true);
  });

  it('posts the next tick at once while the GPU has room', () => {
    arm.schedule(false, 3, onTick);
    expect(arm.gpuWaitPending).toBe(false);
    expect(arm.armedCount).toBe(1);
  });

  it('waits for the oldest frame when the GPU is full, without polling', async () => {
    fence.insert();
    fence.insert();
    const setTimeoutSpy = jest.spyOn(global, 'setTimeout');
    arm.schedule(false, 3, onTick);
    expect(arm.gpuWaitPending).toBe(true);
    expect(arm.armedCount).toBe(1);
    // Besides the display heartbeat (the rAF stand-in here), only the fence-timeout
    // guard is a timer: nothing re-checks the GPU on an interval.
    expect(setTimeoutSpy.mock.calls.map((c) => c[1]).filter((ms) => ms !== 16)).toEqual([MAX_GPU_FENCE_WAIT_MS]);
    setTimeoutSpy.mockRestore();

    jest.advanceTimersByTime(50);
    expect(onTick).not.toHaveBeenCalled();

    queue.finishOldest();
    await flush();
    expect(arm.gpuWaitPending).toBe(false);
    expect(arm.stats.gpuWaits).toBe(1);
    // The completion armed the tick; it runs on the next task.
    expect(arm.armedCount).toBe(1);
    jest.advanceTimersByTime(1);
    await flush();
    expect(onTick).toHaveBeenCalledTimes(1);
  });

  it('ends a wait whose completion never comes after the fence timeout', async () => {
    fence.insert();
    fence.insert();
    arm.schedule(false, 3, onTick);
    jest.advanceTimersByTime(MAX_GPU_FENCE_WAIT_MS);
    await flush();
    expect(arm.stats.gpuWaitTimeouts).toBe(1);
    expect(fence.pending).toBe(0);
    jest.advanceTimersByTime(1);
    await flush();
    expect(onTick).toHaveBeenCalledTimes(1);
  });

  it('drops a wait armed before the loop was re-armed', async () => {
    fence.insert();
    fence.insert();
    arm.schedule(false, 3, onTick);
    const fresh = jest.fn();
    arm.applyOption(true, fresh);
    queue.finishOldest();
    await flush();
    jest.advanceTimersByTime(MAX_GPU_FENCE_WAIT_MS + 20);
    await flush();
    expect(onTick).not.toHaveBeenCalled();
    expect(arm.stats.gpuWaits).toBe(0);
    // Only the tick armed after the change ran.
    expect(fresh).toHaveBeenCalledTimes(1);
  });

  it('honours the frames-in-flight setting', () => {
    arm.framesInFlight = 1;
    fence.insert();
    arm.schedule(false, 3, onTick);
    expect(arm.gpuWaitPending).toBe(true);
    arm.clear();
    arm.framesInFlight = 3;
    fence.insert();
    arm.schedule(false, 3, onTick);
    expect(arm.gpuWaitPending).toBe(false);
  });

  it('falls back to MessageChannel when scheduler.postTask is missing', () => {
    arm.taskSource = 'post-task';
    jest.advanceTimersByTime(1);
    arm.schedule(false, 3, onTick); // first busy tick breathes through a timer
    arm.schedule(false, 3, onTick);
    expect(arm.postTaskPending).toBe(false);
    expect(arm.channelPending).toBe(true);
  });

  it('keeps the adaptive scheduler skipping draws at the frames-in-flight limit', () => {
    arm.scheduler = 'adaptive';
    arm.framesInFlight = 3;
    fence.insert();
    fence.insert();
    expect(arm.shouldPresentFrame(false, performance.now())).toBe(true);
    fence.insert();
    expect(arm.shouldPresentFrame(false, performance.now())).toBe(false);
  });
});
