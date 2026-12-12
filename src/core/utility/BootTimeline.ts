import { GameFileSystem } from "@core/filesystem/GameFileSystem";

interface BootMark {
  name: string;
  time: number;
  opens: number;
  reads: number;
  bytes: number;
}

/**
 * Wall-clock marks for game startup. Unlike PerformanceMonitor spans, marks are
 * points on one timeline, so the gaps between them add up to the real boot time.
 * Each mark also records how many file opens/reads have happened so far.
 */
export class BootTimeline {

  static marks: BootMark[] = [];

  static reset(): void {
    BootTimeline.marks = [];
    GameFileSystem.resetIOStats();
  }

  static mark(name: string): void {
    const io = GameFileSystem.ioStats;
    const time = performance.now();
    BootTimeline.marks.push({ name, time, opens: io.opens, reads: io.reads, bytes: io.bytes });
    try { performance.mark(`boot:${name}`); } catch { /* old browsers */ }
  }

  /** Mark the end of boot and print the table, once per boot. */
  static finish(name: string): void {
    if(!BootTimeline.marks.length || BootTimeline.has(name)) return;
    BootTimeline.mark(name);
    console.log(BootTimeline.toString());
  }

  static has(name: string): boolean {
    return BootTimeline.marks.some((m) => m.name === name);
  }

  static toString(): string {
    const marks = BootTimeline.marks;
    if(!marks.length) return 'Boot timeline: empty';
    const t0 = marks[0].time;
    const lines = ['Boot timeline', 'mark                           at (s)   step (s)  opens  reads   MB read'];
    let prev = marks[0];
    for(const m of marks){
      lines.push(
        m.name.padEnd(30) + ' ' +
        ((m.time - t0) / 1000).toFixed(3).padStart(7) + '  ' +
        ((m.time - prev.time) / 1000).toFixed(3).padStart(8) + '  ' +
        String(m.opens - prev.opens).padStart(5) + '  ' +
        String(m.reads - prev.reads).padStart(5) + '  ' +
        ((m.bytes - prev.bytes) / (1024 * 1024)).toFixed(2).padStart(8)
      );
      prev = m;
    }
    return lines.join('\n');
  }
}
