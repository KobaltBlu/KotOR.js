import * as KotOR from "@apps/forge/KotOR";
import { ModulePreviewSession } from "@apps/forge/module-editor/ModulePreviewSession";

/** A tab that shows something on the stage. */
export interface StageUser {
  /** What to call it when something else wants the game. */
  readonly stageName: string;
  closeStage(): void;
}

/** There is one game to a page, so one stage for all of these tabs. */
let user: StageUser | undefined;

/** Loading a module gives the game the keyboard. Whatever had it last goes on with it, also when that changed on the way. */
async function keepingKeys<T>(host: HTMLElement, load: () => Promise<T>): Promise<T> {
  let last = document.activeElement;
  const onFocus = ({ target }: FocusEvent): void => {
    if (target instanceof HTMLElement && !(target instanceof HTMLCanvasElement) && !host.contains(target)) last = target;
  };
  document.addEventListener("focusin", onFocus);
  try {
    return await load();
  } finally {
    document.removeEventListener("focusin", onFocus);
    if (last instanceof HTMLElement && last.isConnected) last.focus({ preventScroll: true });
  }
}

/** Open the stage for a tab. Another that has it lets it go: it keeps its work, and can have the stage back. */
export async function openStage(tab: StageUser, host: HTMLElement, tables: KotOR.TableFiles): Promise<KotOR.SpellStage> {
  if (ModulePreviewSession.active) throw new Error("A module preview is running. Exit it first.");
  user?.closeStage();
  const { current } = KotOR.CombatSimSession;
  if (current) throw new Error(current.inUse);
  const stage = await keepingKeys(host, () => KotOR.SpellStage.open(host, `The ${tab.stageName} is using the game. Close its stage first.`, tables));
  user = tab;
  return stage;
}

/** A tab let the stage go. */
export function leaveStage(tab: StageUser): void {
  if (user === tab) user = undefined;
}
