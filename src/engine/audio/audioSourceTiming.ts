/**
 * Remembers when each buffer source was started (and when it is due to stop),
 * so a playing sound can be moved to another audio context and carry on from
 * the same point. Machinima takes move the whole sound graph onto a
 * frame-stepped context and back.
 *
 * @file audioSourceTiming.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

interface SourceTiming {
  /** Context time the source starts (or started) playing. */
  startAt: number;
  /** Buffer offset (seconds) it starts from. */
  offset: number;
  /** Context time it is due to stop, if a stop was scheduled. */
  stopAt?: number;
  /** Set while the source is held: the rate it plays at once released. */
  heldRate?: number;
}

const timings = new WeakMap<AudioBufferSourceNode, SourceTiming>();

/** True when `node` belongs to a context other than `ctx` (false when either is unknown). */
export function onOtherContext(node: AudioNode | null | undefined, ctx: BaseAudioContext | null | undefined): boolean {
  const own = node?.context;
  return !!own && !!ctx && own !== ctx;
}

/** Start a source and remember when. `when` 0 or in the past means now. */
export function startSource(source: AudioBufferSourceNode, when = 0, offset = 0): void {
  const now = source.context?.currentTime ?? 0;
  source.start(when, offset);
  timings.set(source, { startAt: Math.max(when, now), offset });
}

/** Schedule a source's stop and remember when. */
export function stopSourceAt(source: AudioBufferSourceNode, when: number): void {
  source.stop(when);
  const timing = timings.get(source);
  if (timing) timing.stopAt = when;
}

/** Fields some callers hang on a source (its resref, its voice slot, whether it is streamed). */
const CARRIED_FIELDS = ['name', '__priorityVoiceId', '__streamed'];

/**
 * Where a source started at `timing` would be in its buffer after `elapsed`
 * seconds at `rate`: looping sources wrap inside their loop, one-shots may run
 * past the end (they have finished).
 */
export function bufferPosition(
  timing: { offset: number }, elapsed: number, rate: number,
  duration: number, loop: boolean, loopStart = 0, loopEnd = 0,
): number {
  let position = timing.offset + Math.max(0, elapsed) * rate;
  if (loop) {
    const end = loopEnd > 0 ? Math.min(loopEnd, duration) : duration;
    const start = Math.max(0, Math.min(loopStart, end));
    const span = end - start;
    if (span > 0 && position >= end) position = start + ((position - start) % span);
  }
  return position;
}

/** Where a source is in its buffer now, and when it starts if it has not yet. */
function markPosition(source: AudioBufferSourceNode, timing: SourceTiming): void {
  const now = source.context?.currentTime ?? 0;
  if (now < timing.startAt) return;
  timing.offset = bufferPosition(
    timing, now - timing.startAt, source.playbackRate.value, source.buffer?.duration ?? 0,
    source.loop, source.loopStart, source.loopEnd,
  );
  timing.startAt = now;
}

/** Stop a source where it is, silent, until `releaseSource`. It stays the same source. */
export function holdSource(source: AudioBufferSourceNode): void {
  const timing = timings.get(source);
  if (!timing || timing.heldRate !== undefined) return;
  markPosition(source, timing);
  timing.heldRate = source.playbackRate.value;
  source.playbackRate.value = 0;
  source.disconnect();
}

/** Let a held source play on into `destination`. */
export function releaseSource(source: AudioBufferSourceNode, destination: AudioNode): void {
  const timing = timings.get(source);
  if (timing?.heldRate === undefined) return;
  markPosition(source, timing);
  source.playbackRate.value = timing.heldRate;
  timing.heldRate = undefined;
  source.connect(destination);
}

/** Silence a playing source for now. Returns where it was, for `resumeSource`. */
export function pauseSource(source: AudioBufferSourceNode): number {
  const timing = timings.get(source);
  const duration = source.buffer?.duration ?? 0;
  const elapsed = (source.context?.currentTime ?? 0) - (timing?.startAt ?? 0);
  const offset = timing
    ? bufferPosition(timing, elapsed, source.playbackRate.value, duration, source.loop, source.loopStart, source.loopEnd)
    : 0;
  source.onended = null;
  try { source.stop(0); } catch { /* not started or already stopped */ }
  return Math.min(offset, duration);
}

/** A copy of a paused source, playing on from `offset` into `destination`. */
export function resumeSource(source: AudioBufferSourceNode, offset: number, destination: AudioNode): AudioBufferSourceNode {
  const copy = destination.context.createBufferSource();
  copy.buffer = source.buffer;
  copy.loop = source.loop;
  copy.playbackRate.value = timings.get(source)?.heldRate ?? source.playbackRate.value;
  for (const field of CARRIED_FIELDS) {
    if (field in source) (copy as any)[field] = (source as any)[field];
  }
  copy.connect(destination);
  startSource(copy, destination.context.currentTime, offset);
  return copy;
}

/**
 * Replace `source` with a copy on `destination`'s context that plays on from
 * the same point, keeping its `onended` handler (which then fires for the
 * copy). The original is silenced. A one-shot that has already played out is
 * still copied, positioned at its end, so its `onended` fires on the new
 * context and whatever waits for it carries on.
 */
export function moveSource(source: AudioBufferSourceNode, destination: AudioNode): AudioBufferSourceNode {
  const from = source.context;
  const to = destination.context;
  const timing = timings.get(source);
  const buffer = source.buffer;
  const onended = source.onended;

  const copy = to.createBufferSource();
  copy.buffer = buffer;
  copy.loop = source.loop;
  copy.loopStart = source.loopStart;
  copy.loopEnd = source.loopEnd;
  copy.playbackRate.value = source.playbackRate.value;
  copy.detune.value = source.detune.value;
  for (const field of CARRIED_FIELDS) {
    if (field in source) (copy as any)[field] = (source as any)[field];
  }
  copy.connect(destination);

  const fromNow = from.currentTime;
  const toNow = to.currentTime;
  const duration = buffer?.duration ?? 0;
  let when = toNow;
  let offset = duration;
  if (timing && buffer) {
    const elapsed = fromNow - timing.startAt;
    if (elapsed < 0) when = toNow - elapsed;
    offset = bufferPosition(timing, elapsed, source.playbackRate.value, duration, source.loop, source.loopStart, source.loopEnd);
  }
  const ended = !buffer || (!source.loop && offset >= duration) || (timing?.stopAt !== undefined && timing.stopAt <= fromNow);
  if (ended) { when = toNow; offset = duration; }
  copy.start(when, Math.max(0, offset));
  const moved: SourceTiming = { startAt: when, offset: Math.max(0, offset) };
  timings.set(copy, moved);
  if (ended) {
    copy.stop(when);
    moved.stopAt = when;
  } else if (timing?.stopAt !== undefined) {
    moved.stopAt = toNow + (timing.stopAt - fromNow);
    copy.stop(moved.stopAt);
  }
  if (timing?.heldRate !== undefined) {
    moved.heldRate = timing.heldRate;
    copy.disconnect();
  }
  copy.onended = onended;

  source.onended = null;
  try { source.disconnect(); } catch { /* already disconnected */ }
  try { source.stop(0); } catch { /* not started or already stopped */ }
  return copy;
}
