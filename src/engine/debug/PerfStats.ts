/**
 * The frame-time panel the game shows in its corner (FPS, milliseconds per
 * frame, and heap MB where the browser reports it); click cycles the panels.
 * `begin` / `end` go around a frame, `showPanel(index)` picks a panel, and
 * `domElement` is what to mount.
 *
 * Adapted from stats.js (MIT License, Copyright 2009-2016 stats.js authors).
 * See LICENSE-STATS.md in this directory.
 */
export class PerfStats {
  readonly domElement: HTMLDivElement;
  private readonly panels: PerfStatsPanel[] = [];
  private readonly fps: PerfStatsPanel;
  private readonly ms: PerfStatsPanel;
  private readonly mb: PerfStatsPanel | null = null;
  private mode = 0;
  private beginTime = performance.now();
  private prevTime = this.beginTime;
  private frames = 0;
  private concealed = false;

  constructor() {
    const container = document.createElement('div');
    container.style.cssText = 'position:fixed;top:0;left:0;cursor:pointer;opacity:0.9;z-index:10000';
    container.addEventListener('click', (event) => {
      event.preventDefault();
      this.showPanel(++this.mode % this.panels.length);
    }, false);
    this.domElement = container;
    this.fps = this.addPanel(new PerfStatsPanel('FPS', '#0ff', '#002'));
    this.ms = this.addPanel(new PerfStatsPanel('MS', '#0f0', '#020'));
    if (heap()) this.mb = this.addPanel(new PerfStatsPanel('MB', '#f08', '#201'));
    this.showPanel(0);
  }

  get dom(): HTMLDivElement {
    return this.domElement;
  }

  addPanel(panel: PerfStatsPanel): PerfStatsPanel {
    this.domElement.appendChild(panel.dom);
    this.panels.push(panel);
    return panel;
  }

  /** Show one panel by index (none for an index out of range). */
  showPanel(id: number | undefined): void {
    this.panels.forEach((panel, i) => {
      panel.shown = i === id;
      panel.dom.style.display = panel.shown ? 'block' : 'none';
    });
    this.mode = id ?? 0;
  }

  /** Hide the whole panel for a while, keeping which graph is picked. */
  setConcealed(concealed: boolean): void {
    if (this.concealed === concealed) return;
    this.concealed = concealed;
    this.domElement.style.visibility = concealed ? 'hidden' : '';
  }

  begin(): void {
    this.beginTime = performance.now();
  }

  end(): number {
    this.frames++;
    const time = performance.now();
    this.ms.update(time - this.beginTime, 200);
    if (time >= this.prevTime + 1000) {
      this.fps.update((this.frames * 1000) / (time - this.prevTime), 100);
      this.prevTime = time;
      this.frames = 0;
      const memory = heap();
      if (this.mb && memory) this.mb.update(memory.usedJSHeapSize / 1048576, memory.jsHeapSizeLimit / 1048576);
    }
    return time;
  }

  update(): void {
    this.beginTime = this.end();
  }
}

/** One scrolling graph with a value / min-max caption. */
export class PerfStatsPanel {
  readonly dom: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D | null;
  private min = Infinity;
  private max = 0;
  private readonly pr = Math.round(window.devicePixelRatio || 1);
  /** Hidden panels keep their min and max but skip drawing: the panel is usually off, and update runs every frame. */
  shown = true;

  constructor(private readonly name: string, private readonly fg: string, private readonly bg: string) {
    const pr = this.pr;
    const canvas = document.createElement('canvas');
    canvas.width = 80 * pr;
    canvas.height = 48 * pr;
    canvas.style.cssText = 'width:80px;height:48px';
    this.dom = canvas;
    const context = this.context = canvas.getContext('2d');
    if (!context) return;
    context.font = `bold ${9 * pr}px Helvetica,Arial,sans-serif`;
    context.textBaseline = 'top';
    context.fillStyle = bg;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = fg;
    context.fillText(name, 3 * pr, 2 * pr);
    context.fillRect(3 * pr, 15 * pr, 74 * pr, 30 * pr);
    context.fillStyle = bg;
    context.globalAlpha = 0.9;
    context.fillRect(3 * pr, 15 * pr, 74 * pr, 30 * pr);
  }

  update(value: number, maxValue: number): void {
    const context = this.context;
    if (!context) return;
    this.min = Math.min(this.min, value);
    this.max = Math.max(this.max, value);
    if (!this.shown) return;
    const pr = this.pr, round = Math.round;
    const gx = 3 * pr, gy = 15 * pr, gw = 74 * pr, gh = 30 * pr;
    context.fillStyle = this.bg;
    context.globalAlpha = 1;
    context.fillRect(0, 0, this.dom.width, gy);
    context.fillStyle = this.fg;
    context.fillText(`${round(value)} ${this.name} (${round(this.min)}-${round(this.max)})`, 3 * pr, 2 * pr);
    context.drawImage(this.dom, gx + pr, gy, gw - pr, gh, gx, gy, gw - pr, gh);
    context.fillRect(gx + gw - pr, gy, pr, gh);
    context.fillStyle = this.bg;
    context.globalAlpha = 0.9;
    context.fillRect(gx + gw - pr, gy, pr, round((1 - value / maxValue) * gh));
  }
}

function heap(): { usedJSHeapSize: number; jsHeapSizeLimit: number } | undefined {
  return (performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
}
