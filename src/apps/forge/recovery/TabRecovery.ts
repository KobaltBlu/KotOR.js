/**
 * Keeps a copy of every edited tab, so a crash, a power cut or a closed window
 * costs no work. The file itself is never touched: a copy goes once its tab is
 * saved or closed, and one that is left is offered the next time.
 *
 * The module editor keeps its own copies (see ModuleRecovery).
 *
 * @file TabRecovery.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import type { EditorFile, StoredEditorFile } from "@apps/forge/EditorFile";
import type { TabState } from "@apps/forge/states/tabs/TabState";
import { askRecovery, notifyError } from "@apps/forge/messages/ForgeMessages";
import { RecoveryCopy, RecoveryProject, recoveryStore } from "@apps/forge/recovery/recoveryStore";

/** A copy is written once editing pauses this long... */
export const COPY_AFTER = 2000;
/** ...or has gone on this long without a pause. */
export const COPY_AT_LEAST_EVERY = 10000;

const LOCK_PREFIX = "forge-recovery:";

interface Kept {
  buffer?: Uint8Array;
  buffer2?: Uint8Array;
  state?: string;
}

interface Waiting {
  timer: ReturnType<typeof setTimeout>;
  since: number;
}

export interface TabRecoveryHost {
  tabs: () => TabState[];
  game: () => string;
  project: () => RecoveryProject | undefined;
}

const sameBytes = (a?: Uint8Array, b?: Uint8Array): boolean => {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/** What makes two copies copies of the same file. A file without a place of its own is only itself. */
const placeOf = (copy: RecoveryCopy): string => `${copy.tabType}|${copy.file.path || copy.id}`;

export class TabRecovery {
  private readonly session: string = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  private readonly ids = new WeakMap<TabState, string>();
  private readonly kept = new Map<TabState, Kept>();
  private readonly waiting = new Map<TabState, Waiting>();
  /** One at a time: a copy still being written must not land after its removal. */
  private last: Promise<unknown> = Promise.resolve();
  private nextId = 0;
  private failed = false;

  constructor(private readonly host: TabRecoveryHost) {
    this.holdLock();
  }

  /** Call whenever a file is edited or saved. */
  fileChanged(file: EditorFile): void {
    this.host.tabs().filter((tab) => tab.file === file).forEach((tab) => {
      if (!this.covers(tab)) return;
      if (file.unsaved_changes) this.schedule(tab);
      else this.forget(tab);
    });
  }

  /** Call when tabs were closed: what was not saved then was given up. */
  tabsChanged(): void {
    const open = new Set(this.host.tabs());
    new Set([...this.kept.keys(), ...this.waiting.keys()]).forEach((tab) => {
      if (!open.has(tab)) this.forget(tab);
    });
  }

  /** The id a tab's copies are kept under, so a remembered tab can be matched to them. */
  idOf(tab: TabState): string {
    const id = this.ids.get(tab) ?? `${this.session}:${this.nextId++}`;
    this.ids.set(tab, id);
    return id;
  }

  /** Write what is waiting now, without waiting for a pause. */
  async flush(): Promise<void> {
    [...this.waiting.keys()].forEach((tab) => this.copyNow(tab));
    await this.last;
  }

  /**
   * Offer the copies other windows left behind for this game, in the open
   * project or, without one, outside of any.
   */
  async offer(): Promise<{ restored: RecoveryCopy[]; others: RecoveryCopy[] }> {
    let left: RecoveryCopy[];
    try {
      left = await this.leftBehind();
    } catch (error) {
      console.warn("TabRecovery: the copies could not be read", error);
      return { restored: [], others: [] };
    }
    if (!left.length) return { restored: [], others: [] };

    const newest = new Map<string, RecoveryCopy>();
    left.forEach((copy) => { if (!newest.has(placeOf(copy))) newest.set(placeOf(copy), copy); });
    const offered = [...newest.values()];
    const answer = await askRecovery(offered.map(({ name, savedAt }) => ({ name, savedAt })));
    if (answer === "later") return { restored: [], others: left };
    const restored = answer === "restore" ? offered : [];
    const others = left.filter((copy) => !restored.includes(copy));
    await this.queue(async () => {
      for (const copy of others) await recoveryStore.remove(copy.id);
    });
    return { restored, others };
  }

  /** The projects other windows left edited files of. */
  async projectsWithCopies(): Promise<string[]> {
    const live = await this.liveSessions();
    const all = await recoveryStore.all().catch((): RecoveryCopy[] => []);
    return [...new Set(all.filter((copy) => copy.project && !live.has(copy.session)).map((copy) => copy.project!.name))];
  }

  /** Take over a restored copy: it stays in the store until the tab is saved or closed. */
  adopt(tab: TabState, copy: RecoveryCopy): void {
    this.ids.set(tab, copy.id);
    this.kept.set(tab, {});
    this.schedule(tab);
  }

  private covers(tab: TabState): boolean {
    return tab.isClosable && tab.type !== "TabModuleEditorState";
  }

  private schedule(tab: TabState): void {
    const before = this.waiting.get(tab);
    if (before) clearTimeout(before.timer);
    const since = before?.since ?? Date.now();
    const wait = Math.max(0, Math.min(COPY_AFTER, since + COPY_AT_LEAST_EVERY - Date.now()));
    this.waiting.set(tab, { since, timer: setTimeout(() => this.copyNow(tab), wait) });
  }

  private stopWaiting(tab: TabState): void {
    const waiting = this.waiting.get(tab);
    if (waiting) clearTimeout(waiting.timer);
    this.waiting.delete(tab);
  }

  private copyNow(tab: TabState): void {
    this.stopWaiting(tab);
    this.queue(() => this.copy(tab)).then(() => { this.failed = false; }, (error) => {
      console.error("TabRecovery: no copy could be kept", tab.tabName, error);
      if (!this.failed) {
        notifyError(`Unsaved changes to ${tab.tabName} can't be recovered if Forge closes: no copy could be kept. Save often. ${error?.message || error}`);
      }
      this.failed = true;
    });
  }

  private isEdited(tab: TabState): boolean {
    return this.host.tabs().includes(tab) && !!tab.file?.unsaved_changes;
  }

  private async copy(tab: TabState): Promise<void> {
    if (!this.isEdited(tab)) return;
    const { buffer, buffer2, state } = await tab.getRecoveryFiles();
    // Saved or closed while the file was being put together.
    if (!this.isEdited(tab)) return;
    if (!buffer?.length && state === undefined) return;

    const id = this.idOf(tab);
    const kept = this.kept.get(tab);
    const stateText = state === undefined ? undefined : JSON.stringify(state);
    if (kept && kept.state === stateText && sameBytes(kept.buffer, buffer) && sameBytes(kept.buffer2, buffer2)) return;

    const file: StoredEditorFile = { ...tab.file.toStored(), unsaved: true };
    if (buffer) file.buffer = buffer.slice();
    if (buffer2) file.buffer2 = buffer2.slice();
    await recoveryStore.put({
      id,
      session: this.session,
      savedAt: Date.now(),
      game: this.host.game(),
      ...(tab.file.useProjectFileSystem ? { project: this.host.project() } : {}),
      tabType: tab.recoveryType(),
      name: tab.file.getFilename(),
      file,
      ...(state === undefined ? {} : { state }),
    });
    this.kept.set(tab, { buffer: file.buffer, buffer2: file.buffer2, state: stateText });
  }

  private forget(tab: TabState): void {
    this.stopWaiting(tab);
    this.queue(async () => {
      // Edited again since it was saved: the next copy replaces this one.
      if (this.isEdited(tab)) return;
      if (this.kept.delete(tab)) await recoveryStore.remove(this.idOf(tab));
    }).catch((error) => console.warn("TabRecovery: a copy could not be removed", error));
  }

  private queue<T>(run: () => Promise<T>): Promise<T> {
    const next = this.last.then(run, run);
    this.last = next.catch((): undefined => undefined);
    return next;
  }

  private async leftBehind(): Promise<RecoveryCopy[]> {
    const live = await this.liveSessions();
    const project = this.host.project();
    const found: RecoveryCopy[] = [];
    for (const copy of await recoveryStore.all()) {
      if (live.has(copy.session) || copy.game !== this.host.game()) continue;
      if (project ? await isSameProject(copy.project, project) : !copy.project) found.push(copy);
    }
    return found;
  }

  /** Every open window holds a lock, so its copies are not offered in another. */
  private holdLock(): void {
    const locks = globalThis.navigator?.locks;
    locks?.request(LOCK_PREFIX + this.session, () => new Promise<void>(() => { /* until the window goes */ }))
      .catch((error) => console.warn("TabRecovery: no lock", error));
  }

  private async liveSessions(): Promise<Set<string>> {
    const live = new Set([this.session]);
    try {
      const { held = [] } = await globalThis.navigator?.locks?.query() ?? {};
      held.forEach(({ name }) => { if (name?.startsWith(LOCK_PREFIX)) live.add(name.slice(LOCK_PREFIX.length)); });
    } catch (error) {
      console.warn("TabRecovery: locks could not be read", error);
    }
    return live;
  }
}

async function isSameProject(a: RecoveryProject | undefined, b: RecoveryProject): Promise<boolean> {
  if (!a) return false;
  // The folder dialog gives C:\mods, the recent list C:/mods.
  const place = (path = "") => path.replace(/\\/g, "/").replace(/\/+$/, "");
  if (a.path || b.path) return place(a.path) === place(b.path);
  if (!a.handle || !b.handle) return false;
  return a.handle.isSameEntry(b.handle).catch(() => false);
}
