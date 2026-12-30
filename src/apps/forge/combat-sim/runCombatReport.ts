import * as KotOR from "@apps/forge/KotOR";
import { EditorFile } from "@apps/forge/EditorFile";
import { Project } from "@apps/forge/Project";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { TabCombatSimState, type ReportForm } from "@apps/forge/states/tabs/TabCombatSimState";

export interface CombatReportRequest extends Partial<ReportForm> {
  game: FileSystemDirectoryHandle;
  project: FileSystemDirectoryHandle;
  /** From the project's folder. */
  scenario: string;
  onProgress?: (done: number, of: number) => void;
}

/** How long the tab has to appear. */
const TAB_MS = 10000;

/** Opens a project's scenario and reports on it, for a program that runs this page. */
export async function runCombatReport({ game, project, scenario, onProgress, ...form }: CombatReportRequest) {
  KotOR.GameFileSystem.bindRootDirectory(game);
  KotOR.ApplicationProfile.profile.directory_handle = game;
  if (!(await ForgeState.attachGameData())) throw new Error('The game’s files could not be read.');
  if (await Project.attachRootAndOpen({ handle: project }) !== 'opened') throw new Error('The project could not be opened.');
  const tab = new TabCombatSimState({ editorFile: new EditorFile({ path: EditorFile.referenceURIForProjectRelative(scenario), useProjectFileSystem: true }) });
  ForgeState.tabManager.addTab(tab);
  for (const until = Date.now() + TAB_MS; !tab.host;) {
    if (Date.now() > until) throw new Error('The simulator did not open.');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  tab.setReportForm(form);
  const report = await tab.runReport(onProgress);
  const problems = [...tab.loaded.problems, ...tab.messages.filter(({ kind }) => kind === 'problem').map(({ text }) => text)];
  if (!report) throw new Error([...new Set(problems)].join('\n') || 'The fight did not start.');
  const warnings = tab.messages.filter(({ kind }) => kind !== 'info').map(({ text }) => text);
  const whole = { ...report, notes: [...new Set([...report.notes, ...warnings])] };
  return { report: whole, text: KotOR.reportText(whole) };
}
