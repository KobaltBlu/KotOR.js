import React, { useEffect, useState } from "react";
import * as KotOR from "@apps/game/KotOR";

const SCHEDULER_LABELS: Record<KotOR.UncappedScheduler, { label: string; title: string }> = {
  'adaptive': {
    label: 'Adaptive',
    title: 'A tick whenever the thread yields; ticks that find the GPU full simulate without drawing.',
  },
  'gpu-completion': {
    label: 'GPU completion',
    title: 'Experimental. A tick only when the GPU can take another frame, armed by the oldest frame finishing; every tick draws.',
  },
};

const TASK_LABELS: Record<KotOR.TickTaskSource, { label: string; title: string }> = {
  'message-channel': { label: 'MessageChannel', title: 'Post the next tick as a port message.' },
  'post-task': { label: 'postTask', title: 'scheduler.postTask at user-visible priority (MessageChannel where the browser lacks it).' },
  'timeout': { label: 'setTimeout', title: 'setTimeout(0); browsers clamp nested timers to about 4 ms.' },
};

/** Distances past which creatures pose at the distant rate (Infinity: never). */
const DISTANT_POSE_DISTANCES = [Infinity, 50, 30, 20] as const;
const DISTANT_POSE_RATES = [30, 20, 15] as const;

interface Rates {
  ticks: number;
  frames: number;
  waits: number;
  waitMs: number;
  timeouts: number;
  starved: number;
  pending: number;
}

const STAGE_LABELS: Record<KotOR.PresentStage, string> = {
  poses: 'Pose animated models',
  matrices: 'Settle scene and GUI matrices',
  sync: 'Sync area (rooms, objects, camera, effects)',
  objects: 'Update object models',
  animators: 'Room animators, weather, minigame',
  lights: 'Lights, placeable lightmaps, lens flares',
  grass: 'Grass',
  textures: 'Animated textures, lightmap bindings',
  gui: 'GUI and debug lines',
  ripples: 'Water ripples and foam',
  planar: 'Planar reflections',
  walk: 'Renderer: walk visible scene',
  prepare: 'Renderer: per-object prep',
  upload: 'Renderer: uniforms, lights, shadows',
  encode: 'Renderer: encode passes',
  submit: 'Renderer: finish and submit',
  probes: 'Reflection probes',
  other: 'Other',
};

const EMPTY_RATES: Rates = { ticks: 0, frames: 0, waits: 0, waitMs: 0, timeouts: 0, starved: 0, pending: 0 };

/**
 * How the uncapped (V-Sync off) loop is paced, for comparing schedulers under
 * the same conditions. Changes last until the page reloads.
 */
export const FramePacingDebugSection: React.FC = () => {
  const loop = KotOR.GameState.updateLoop;
  const [, setTick] = useState(0);
  const [rates, setRates] = useState<Rates>(EMPTY_RATES);
  const [cost, setCost] = useState<KotOR.PresentTimingSummary | null>(null);

  useEffect(() => {
    let last = { at: performance.now(), frames: KotOR.GameLoop.framesDrawn };
    loop.resetStats(last.at);
    KotOR.PresentTimings.reset();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const secs = Math.max(0.001, (now - last.at) / 1000);
      const s = loop.stats;
      setRates({
        ticks: s.ticks / secs,
        frames: (KotOR.GameLoop.framesDrawn - last.frames) / secs,
        waits: s.gpuWaits / secs,
        waitMs: s.gpuWaits ? s.gpuWaitMs / s.gpuWaits : 0,
        timeouts: s.gpuWaitTimeouts,
        starved: s.starvedTicks / secs,
        pending: loop.gpuFence?.pending ?? 0,
      });
      last = { at: now, frames: KotOR.GameLoop.framesDrawn };
      loop.resetStats(now);
      setCost(KotOR.PresentTimings.take());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [loop]);

  /** Apply a change and re-arm the loop, dropping any tick armed under the old settings. */
  const apply = (change: () => void) => {
    change();
    KotOR.GameLoop.applyVSyncOption();
    setTick((t) => t + 1);
  };

  const uncapped = !KotOR.GameLoop.isDisplayPaced();
  const gpuDriven = loop.scheduler === 'gpu-completion';

  return (
    <>
      <div className="console-pad-meta">
        {uncapped ? 'V-Sync off: these settings pace the loop.' : 'V-Sync on (or no module loaded): the loop follows the display; these apply once uncapped.'}
      </div>
      <div className="console-submenu-row">
        <span className="console-submenu-label">Scheduler</span>
      </div>
      <div className="debug-tools-btn-row">
        {KotOR.UNCAPPED_SCHEDULERS.map((value) => (
          <button
            key={value}
            type="button"
            className={`console-btn console-btn-small console-choice ${loop.scheduler === value ? 'on' : 'off'}`}
            onClick={() => apply(() => { loop.scheduler = value; })}
            aria-pressed={loop.scheduler === value}
            title={SCHEDULER_LABELS[value].title}
          >
            {SCHEDULER_LABELS[value].label}
          </button>
        ))}
      </div>
      <div className="console-submenu-row">
        <span className="console-submenu-label" title="Drawn frames the CPU may queue ahead of the GPU">Frames in flight</span>
      </div>
      <div className="debug-tools-btn-row">
        {Array.from({ length: KotOR.MAX_FRAMES_IN_FLIGHT - KotOR.MIN_FRAMES_IN_FLIGHT + 1 }, (_, i) => KotOR.MIN_FRAMES_IN_FLIGHT + i).map((n) => (
          <button
            key={n}
            type="button"
            className={`console-btn console-btn-small console-choice ${loop.framesInFlight === n ? 'on' : 'off'}`}
            onClick={() => apply(() => { loop.framesInFlight = n; })}
            aria-pressed={loop.framesInFlight === n}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="console-submenu-row">
        <span className="console-submenu-label" title="GPU completion only">Tick task</span>
      </div>
      <div className="debug-tools-btn-row">
        {KotOR.TICK_TASK_SOURCES.map((value) => (
          <button
            key={value}
            type="button"
            className={`console-btn console-btn-small console-choice ${loop.taskSource === value ? 'on' : 'off'}`}
            onClick={() => apply(() => { loop.taskSource = value; })}
            aria-pressed={loop.taskSource === value}
            disabled={!gpuDriven}
            title={TASK_LABELS[value].title}
          >
            {TASK_LABELS[value].label}
          </button>
        ))}
      </div>
      <div className="console-pad-meta">
        {rates.frames.toFixed(0)} frames/s · {rates.ticks.toFixed(0)} ticks/s · {rates.pending} in flight
      </div>
      <div className="console-pad-meta">
        {rates.waits.toFixed(0)} GPU waits/s ({rates.waitMs.toFixed(1)} ms each) · {rates.starved.toFixed(0)} starved/s
        {rates.timeouts ? ` · ${rates.timeouts} fence timeouts` : ''}
      </div>
      <div className="console-submenu-row">
        <span className="console-submenu-label" title="Creatures further than this from the camera pose at the rate below. Their animations, events and sounds still run every tick; only the drawn pose updates less often.">Distant creatures pose past</span>
      </div>
      <div className="debug-tools-btn-row">
        {DISTANT_POSE_DISTANCES.map((distance) => (
          <button
            key={distance}
            type="button"
            className={`console-btn console-btn-small console-choice ${KotOR.CreatureAnimationService.distantPoseDistance === distance ? 'on' : 'off'}`}
            onClick={() => apply(() => { KotOR.CreatureAnimationService.distantPoseDistance = distance; })}
            aria-pressed={KotOR.CreatureAnimationService.distantPoseDistance === distance}
          >
            {distance === Infinity ? 'Never' : `${distance} m`}
          </button>
        ))}
      </div>
      <div className="console-submenu-row">
        <span className="console-submenu-label" title="Poses a second for distant creatures and those in the fog's near band">Distant pose rate</span>
      </div>
      <div className="debug-tools-btn-row">
        {DISTANT_POSE_RATES.map((rate) => (
          <button
            key={rate}
            type="button"
            className={`console-btn console-btn-small console-choice ${KotOR.CreatureAnimationService.distantPoseRate === rate ? 'on' : 'off'}`}
            onClick={() => apply(() => { KotOR.CreatureAnimationService.distantPoseRate = rate; })}
            aria-pressed={KotOR.CreatureAnimationService.distantPoseRate === rate}
          >
            {rate}/s
          </button>
        ))}
      </div>
      <div className="console-submenu-row">
        <span className="console-submenu-label" title="CPU time spent drawing each frame (GameLoop.present), averaged over the last second">Frame cost (CPU)</span>
      </div>
      {cost && cost.frames > 0 ? (
        <table className="console-pad-table">
          <thead>
            <tr><th>Stage</th><th>ms</th></tr>
          </thead>
          <tbody>
            {KotOR.PRESENT_STAGES.map((stage) => (
              <tr key={stage}>
                <td>{STAGE_LABELS[stage]}</td>
                <td>{cost.stages[stage].toFixed(2)}</td>
              </tr>
            ))}
            <tr className="held">
              <td>Total (worst {cost.max.toFixed(1)})</td>
              <td>{cost.avg.toFixed(2)}</td>
            </tr>
          </tbody>
        </table>
      ) : (
        <div className="console-pad-meta">No frames drawn yet.</div>
      )}
    </>
  );
};
