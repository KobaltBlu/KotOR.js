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

/** Open the stage for a tab. Another that has it lets it go: it keeps its work, and can have the stage back. */
export async function openStage(tab: StageUser, host: HTMLElement, tables: KotOR.TableFiles): Promise<KotOR.SpellStage> {
  if (ModulePreviewSession.active) throw new Error("A module preview is running. Exit it first.");
  user?.closeStage();
  const { current } = KotOR.CombatSimSession;
  if (current) throw new Error(current.inUse);
  const stage = await KotOR.SpellStage.open(host, `The ${tab.stageName} is using the game. Close its stage first.`, tables);
  user = tab;
  return stage;
}

/** A tab let the stage go. */
export function leaveStage(tab: StageUser): void {
  if (user === tab) user = undefined;
}
