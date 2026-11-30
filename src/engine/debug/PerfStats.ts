/**
 * The performance overlay the debug console toggles (Toggle Stats).
 *
 * Three levels, cycled by the console button or a click on the panel:
 *   0. a one-line readout: FPS, frame time, CPU and GPU time
 *   1. the readout over a frame-time graph against the 60 / 30 FPS budgets
 *   2. the graph plus the renderer's counters and its slowest GPU passes
 *
 * The game loop brackets each drawn frame with `begin` / `end`. Frame time is
 * the interval between drawn frames; CPU time is the work inside the bracket;
 * GPU time is the renderer's timestamp-query total (a few frames old), when
 * the device supports timestamp queries.
 */
import type { RenderStats } from "@gpu";

export type RenderStatsSource = () => RenderStats | null | undefined;

/** Level the overlay is showing; undefined hides it. */
export type PerfStatsLevel = 0 | 1 | 2;

const LEVELS = 3;
const HISTORY = 120;
const BUDGET_60 = 1000 / 60;
const BUDGET_30 = 1000 / 30;
/** Text and graph redraw at most this often; samples are taken every frame. */
const REDRAW_MS = 100;

const WIDTH = 248;
const LINE = 14;
const PAD = 6;
const GRAPH_HEIGHT = 56;

const COLORS = {
  background: 'rgba(8, 12, 18, 0.82)',
  border: 'rgba(120, 170, 220, 0.35)',
  text: '#dfe8f0',
  dim: '#8796a6',
  good: '#5fd38d',
  warn: '#f2c14e',
  bad: '#ef5f5f',
  cpu: 'rgba(110, 170, 255, 0.85)',
  guide: 'rgba(223, 232, 240, 0.22)',
};

/** Rolling record of the last frames' timings. */
export class FrameTimeHistory {
  readonly frameMs: Float32Array;
  readonly cpuMs: Float32Array;
  /** Samples recorded so far (caps at the capacity). */
  count = 0;
  /** Index the next sample is written to. */
  head = 0;

  constructor(readonly capacity = HISTORY) {
    this.frameMs = new Float32Array(capacity);
    this.cpuMs = new Float32Array(capacity);
  }

  push(frameMs: number, cpuMs: number): void {
    this.frameMs[this.head] = frameMs;
    this.cpuMs[this.head] = cpuMs;
    this.head = (this.head + 1) % this.capacity;
    if (this.count < this.capacity) this.count++;
  }

  /** The i-th oldest sample still held (0 = oldest). */
  at(i: number): { frameMs: number; cpuMs: number } {
    const index = (this.head - this.count + i + this.capacity) % this.capacity;
    return { frameMs: this.frameMs[index], cpuMs: this.cpuMs[index] };
  }

  summary(): FrameTimeSummary {
    if (!this.count) return { fps: 0, frameMs: 0, cpuMs: 0, worstMs: 0 };
    let frameTotal = 0, cpuTotal = 0, worst = 0;
    for (let i = 0; i < this.count; i++) {
      const { frameMs, cpuMs } = this.at(i);
      frameTotal += frameMs;
      cpuTotal += cpuMs;
      if (frameMs > worst) worst = frameMs;
    }
    const frameMs = frameTotal / this.count;
    return { fps: frameMs > 0 ? 1000 / frameMs : 0, frameMs, cpuMs: cpuTotal / this.count, worstMs: worst };
  }
}

export interface FrameTimeSummary {
  fps: number;
  /** Mean interval between drawn frames. */
  frameMs: number;
  /** Mean work inside begin / end. */
  cpuMs: number;
  /** Longest frame in the window. */
  worstMs: number;
}

/** Sum of the renderer's GPU pass times, or null without timestamp queries. */
export function totalGpuMs(stats: RenderStats | null | undefined): number | null {
  if (!stats || !stats.gpuTimes.size) return null;
  let total = 0;
  for (const ms of stats.gpuTimes.values()) total += ms;
  return total;
}

/** Colour for a frame time against the 60 / 30 FPS budgets. */
export function budgetColor(frameMs: number): string {
  if (frameMs <= BUDGET_60 + 0.5) return COLORS.good;
  if (frameMs <= BUDGET_30 + 0.5) return COLORS.warn;
  return COLORS.bad;
}

/** The readout line. */
export function formatSummary(summary: FrameTimeSummary, gpuMs: number | null): string {
  const gpu = gpuMs === null ? 'n/a' : gpuMs.toFixed(1);
  return `${Math.round(summary.fps)} FPS  ${summary.frameMs.toFixed(1)} ms  CPU ${summary.cpuMs.toFixed(1)}  GPU ${gpu}`;
}

/** Counter lines for the detailed level. */
export function formatCounters(stats: RenderStats | null | undefined, heapMb: number | null, passes = 4): string[] {
  const lines: string[] = [];
  if (stats) {
    lines.push(`draws ${stats.drawCalls + stats.bundleDraws} = ${stats.drawCalls} + ${stats.bundleDraws} in ${stats.bundles} bundles`);
    lines.push(`culled ${stats.culled} cpu, ${stats.gpuCulled} sent to gpu cull`);
    lines.push(`objects ${stats.objects}  materials ${stats.materials}`);
    if (stats.pendingPipelines || stats.pendingDraws) {
      lines.push(`compiling ${stats.pendingPipelines} pipelines, ${stats.pendingDraws} draws waiting`);
    }
    const slowest = [...stats.gpuTimes.entries()].sort((a, b) => b[1] - a[1]).slice(0, passes);
    for (const [label, ms] of slowest) lines.push(`  ${label} ${ms.toFixed(2)} ms`);
  } else {
    lines.push('no renderer');
  }
  if (heapMb !== null) lines.push(`heap ${Math.round(heapMb)} MB`);
  return lines;
}

export class PerfStats {
  readonly domElement: HTMLCanvasElement;
  readonly history = new FrameTimeHistory();
  private readonly context: CanvasRenderingContext2D | null;
  private readonly ratio: number;
  private level: PerfStatsLevel | undefined = undefined;
  private beginTime = performance.now();
  private lastEnd = 0;
  private lastDraw = 0;

  constructor(private readonly renderStats: RenderStatsSource = () => null) {
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;top:0;left:0;cursor:pointer;z-index:10000;display:none';
    canvas.addEventListener('click', (event) => {
      event.preventDefault();
      this.showPanel((((this.level ?? -1) + 1) % LEVELS) as PerfStatsLevel);
    }, false);
    this.domElement = canvas;
    this.ratio = Math.max(1, Math.round(window.devicePixelRatio || 1));
    this.context = canvas.getContext('2d');
  }

  get dom(): HTMLCanvasElement {
    return this.domElement;
  }

  /** Show a level (0 readout, 1 graph, 2 detail); anything else hides it. */
  showPanel(level: number | undefined): void {
    this.level = level === 0 || level === 1 || level === 2 ? level : undefined;
    this.domElement.style.display = this.level === undefined ? 'none' : 'block';
    this.lastDraw = 0;
    this.draw(performance.now());
  }

  begin(): void {
    this.beginTime = performance.now();
  }

  end(): number {
    const time = performance.now();
    if (this.lastEnd) this.history.push(time - this.lastEnd, time - this.beginTime);
    this.lastEnd = time;
    if (this.level !== undefined && time - this.lastDraw >= REDRAW_MS) this.draw(time);
    return time;
  }

  update(): void {
    this.beginTime = this.end();
  }

  private draw(time: number): void {
    const context = this.context;
    if (!context || this.level === undefined) return;
    this.lastDraw = time;
    const level = this.level;
    const stats = this.renderStats();
    const summary = this.history.summary();
    const counters = level === 2 ? formatCounters(stats, heapMb()) : [];
    const graph = level >= 1 ? GRAPH_HEIGHT + PAD : 0;
    const height = PAD * 2 + LINE + graph + counters.length * LINE;
    this.resize(WIDTH, height);

    const r = this.ratio;
    context.setTransform(r, 0, 0, r, 0, 0);
    context.clearRect(0, 0, WIDTH, height);
    context.fillStyle = COLORS.background;
    context.fillRect(0, 0, WIDTH, height);
    context.strokeStyle = COLORS.border;
    context.lineWidth = 1;
    context.strokeRect(0.5, 0.5, WIDTH - 1, height - 1);

    context.font = '11px Consolas, "DejaVu Sans Mono", monospace';
    context.textBaseline = 'top';
    context.fillStyle = budgetColor(summary.frameMs);
    context.fillText(formatSummary(summary, totalGpuMs(stats)), PAD, PAD);

    let y = PAD + LINE;
    if (level >= 1) {
      this.drawGraph(context, PAD, y + PAD / 2, WIDTH - PAD * 2, GRAPH_HEIGHT, summary.worstMs);
      y += graph;
    }
    context.fillStyle = COLORS.dim;
    for (const line of counters) {
      context.fillText(line, PAD, y);
      y += LINE;
    }
  }

  /** Frame-time bars (CPU share shaded) against the 60 and 30 FPS budget lines. */
  private drawGraph(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, worstMs: number): void {
    const history = this.history;
    const scaleMs = Math.max(BUDGET_30 * 1.5, worstMs);
    const toY = (ms: number) => y + height - Math.min(height, (ms / scaleMs) * height);
    const bar = width / history.capacity;
    const start = history.capacity - history.count;
    for (let i = 0; i < history.count; i++) {
      const { frameMs, cpuMs } = history.at(i);
      const left = x + (start + i) * bar;
      const top = toY(frameMs);
      context.fillStyle = budgetColor(frameMs);
      context.fillRect(left, top, Math.max(1, bar - 0.25), y + height - top);
      const cpuTop = toY(Math.min(cpuMs, frameMs));
      context.fillStyle = COLORS.cpu;
      context.fillRect(left, cpuTop, Math.max(1, bar - 0.25), y + height - cpuTop);
    }
    context.strokeStyle = COLORS.guide;
    context.fillStyle = COLORS.dim;
    context.font = '9px Consolas, "DejaVu Sans Mono", monospace';
    for (const [ms, label] of [[BUDGET_60, '60'], [BUDGET_30, '30']] as const) {
      const lineY = Math.round(toY(ms)) + 0.5;
      context.beginPath();
      context.moveTo(x, lineY);
      context.lineTo(x + width, lineY);
      context.stroke();
      context.fillText(label, x + width - 12, lineY - 10);
    }
    context.font = '11px Consolas, "DejaVu Sans Mono", monospace';
  }

  private resize(width: number, height: number): void {
    const canvas = this.domElement;
    const w = width * this.ratio, h = height * this.ratio;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
  }
}

function heapMb(): number | null {
  const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
  return memory ? memory.usedJSHeapSize / 1048576 : null;
}
