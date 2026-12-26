/**
 * The lines that were selected, for going back and forward between them.
 *
 * @file dlgVisits.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

const MAX_VISITS = 200;

export class DLGVisits {
  private ids: string[] = [];
  private at = -1;

  clear(): void {
    this.ids = [];
    this.at = -1;
  }

  visit(id: string): void {
    if (this.ids[this.at] === id) return;
    this.ids = this.ids.slice(0, this.at + 1).concat(id).slice(-MAX_VISITS);
    this.at = this.ids.length - 1;
  }

  /** The nearest line that way which still `exists`, or undefined. */
  peek(step: -1 | 1, exists: (id: string) => boolean): string | undefined {
    const at = this.find(step, exists);
    return at < 0 ? undefined : this.ids[at];
  }

  go(step: -1 | 1, exists: (id: string) => boolean): string | undefined {
    const at = this.find(step, exists);
    if (at < 0) return undefined;
    this.at = at;
    return this.ids[at];
  }

  private find(step: -1 | 1, exists: (id: string) => boolean): number {
    const here = this.ids[this.at];
    for (let at = this.at + step; at >= 0 && at < this.ids.length; at += step) {
      if (this.ids[at] !== here && exists(this.ids[at])) return at;
    }
    return -1;
  }
}
