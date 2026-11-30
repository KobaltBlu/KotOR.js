import type { RenderStats } from "@gpu";

/**
 * What the renderer was doing when its device was lost, so a driver reset
 * on someone else's machine (a GPU hang on an integrated chip, say) comes
 * back with the adapter, the load and the last pass timings.
 */
export interface DeviceLossState {
  reason: string;
  message: string;
  adapter?: { vendor?: string; architecture?: string; description?: string; device?: string } | null;
  canvas?: { width: number; height: number } | null;
  pixelRatio?: number;
  sampleCount?: number;
  volumetricFog?: boolean;
  enhancedWater?: boolean;
  shadowMaps?: number;
  shadowMapSize?: number;
  grassPatches?: number;
  emitters?: number;
  area?: string | null;
  /** `gpu=` debug flags the page was loaded with. */
  flags?: readonly string[];
  /** Pipelines first drawn shortly before the loss, oldest first. */
  recentPipelines?: readonly { key: string; msBeforeLoss: number }[];
  stats?: RenderStats | null;
}

/** Whether a loss was the driver resetting a GPU that stopped responding. */
export function isGpuHang(message: string): boolean {
  return /DEVICE_HUNG|TDR|device hung|timed out|watchdog/i.test(message);
}

/** A readable multi-line report of the renderer's state at a device loss. */
export function formatDeviceLossReport(state: DeviceLossState): string {
  const lines = [`WebGPU device lost (${state.reason || 'unknown'})${isGpuHang(state.message) ? ' - GPU hang' : ''}`];
  const adapter = state.adapter;
  if (adapter) {
    const name = [adapter.vendor, adapter.architecture, adapter.description || adapter.device].filter(Boolean).join(' / ');
    if (name) lines.push(`adapter: ${name}`);
  }
  if (state.area) lines.push(`area: ${state.area}`);
  if (state.canvas) {
    lines.push(`canvas: ${state.canvas.width}x${state.canvas.height}${state.pixelRatio !== undefined ? ` at ${state.pixelRatio}x` : ''}`);
  }
  const settings: string[] = [];
  if (state.sampleCount !== undefined) settings.push(`msaa ${state.sampleCount}x`);
  if (state.volumetricFog !== undefined) settings.push(`volumetric fog ${state.volumetricFog ? 'on' : 'off'}`);
  if (state.enhancedWater !== undefined) settings.push(`enhanced water ${state.enhancedWater ? 'on' : 'off'}`);
  if (state.shadowMaps !== undefined) settings.push(`shadow maps ${state.shadowMaps}${state.shadowMapSize ? ` at ${state.shadowMapSize}` : ''}`);
  if (state.grassPatches !== undefined) settings.push(`grass patches ${state.grassPatches}`);
  if (state.emitters !== undefined) settings.push(`emitters ${state.emitters}`);
  if (settings.length) lines.push(settings.join(', '));
  if (state.flags?.length) lines.push(`gpu flags: ${state.flags.join(', ')}`);
  const stats = state.stats;
  if (stats) {
    lines.push(`last frame ${stats.frame}: draws ${stats.drawCalls} + ${stats.bundleDraws} in bundles, objects ${stats.objects}, compiling ${stats.pendingPipelines}`);
    if (stats.gpuTimes.size) {
      lines.push(`gpu passes: ${[...stats.gpuTimes.entries()].map(([label, ms]) => `${label} ${ms.toFixed(2)} ms`).join(', ')}`);
    }
  }
  if (state.recentPipelines?.length) {
    lines.push('pipelines first drawn before the loss:');
    for (const { key, msBeforeLoss } of state.recentPipelines) lines.push(`  ${Math.round(msBeforeLoss)} ms before: ${pipelineLabel(key)}`);
  }
  lines.push(state.message.trim());
  return lines.join('\n');
}

/** How long before a loss a pipeline's first draw still counts as recent. */
export const RECENT_PIPELINE_MS = 10000;

/** A pipeline cache key shortened to its shader and defines. */
export function pipelineLabel(key: string): string {
  const [shader, defines] = key.split('|');
  return defines ? `${shader} [${defines}]` : shader;
}

/** First uses within {@link RECENT_PIPELINE_MS} of `now`, newest last, as time before it. */
export function recentPipelineUses(firstUses: readonly { key: string; time: number }[], now: number, limit = 8): { key: string; msBeforeLoss: number }[] {
  return firstUses
    .filter((use) => now - use.time <= RECENT_PIPELINE_MS)
    .slice(-limit)
    .map((use) => ({ key: use.key, msBeforeLoss: Math.max(0, now - use.time) }));
}

/**
 * Delays between attempts to get a device back. After a driver reset the GPU
 * stays removed until the browser restarts its GPU process, so asking at once
 * fails; this backs off and gives up after the last delay.
 */
export const DEVICE_RECOVERY_DELAYS_MS: readonly number[] = [250, 500, 1000, 2000, 4000, 8000];

/** Run `attempt` until it succeeds, waiting the given delays between tries. */
export async function retryWithBackoff<T>(
  attempt: () => Promise<T>,
  delays: readonly number[] = DEVICE_RECOVERY_DELAYS_MS,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  shouldStop: () => boolean = () => false,
): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i <= delays.length; i++) {
    if (i > 0) {
      await wait(delays[i - 1]);
      if (shouldStop()) break;
    }
    try {
      return await attempt();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error('retryWithBackoff stopped');
}
