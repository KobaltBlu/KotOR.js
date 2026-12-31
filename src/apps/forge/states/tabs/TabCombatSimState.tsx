import React from "react";
import * as KotOR from "@apps/forge/KotOR";
import { EditorFile } from "@apps/forge/EditorFile";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { findCast, nameOfPower, type CastForm } from "@apps/forge/combat-sim/castForm";
import { gameScriptSites } from "@apps/forge/combat-sim/gameScriptSites";
import { MoveWorkshop, type NewMove, type StepTarget } from "@apps/forge/combat-sim/MoveWorkshop";
import { editorsOf, mustBeSaved } from "@apps/forge/combat-sim/editorsOf";
import { POWERS_FILE, TEXT_FILE, write, type PowerChange } from "@apps/forge/combat-sim/ProjectTables";
import { scriptParts } from "@apps/forge/combat-sim/scriptParts";
import { NEAR_HELPER, STEP_FORMS, type ScriptStep } from "@apps/forge/combat-sim/scriptSteps";
import { openScriptLine } from "@apps/forge/combat-sim/openScriptLine";
import { loadScenario, type LoadedScenario } from "@apps/forge/combat-sim/loadScenario";
import { ScenarioScripts } from "@apps/forge/combat-sim/ScenarioScripts";
import type { ScriptEdit } from "@apps/forge/combat-sim/ScriptDrafts";
import { numberIn, writeNumber } from "@apps/forge/combat-sim/sourceValues";
import { readGameNames, tunedValuesAt, type GameNames, type TunedValue } from "@apps/forge/combat-sim/tunedValues";
import { TabCombatSim } from "@apps/forge/components/tabs/tab-combat-sim/TabCombatSim";
import { editorFileProjectRelativePath, normalizeProjectRel } from "@apps/forge/helpers/editorFileProjectPath";
import { decodeGameText, encodeGameText } from "@apps/forge/helpers/gameText";
import { functionAt, type NssSite, type NssSites } from "@apps/forge/helpers/nssSource";
import { projectAssets } from "@apps/forge/helpers/projectAssets";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { askSaveChanges } from "@apps/forge/messages/ForgeMessages";
import { ModulePreviewSession } from "@apps/forge/module-editor/ModulePreviewSession";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { TabState } from "@apps/forge/states/tabs/TabState";
import { TabTextEditorState } from "@apps/forge/states/tabs/TabTextEditorState";

/** Files saved together are taken together. */
const SAVE_SETTLE_MS = 100;
const MAX_MESSAGES = 50;
/** Between one cast and the next, while they repeat. */
const REPEAT_MS = 700;
/** How long an area stays on the ground while the cast is running, in seconds. */
const REACH_SECONDS = 1;

const metresIn = (typed: string): number | undefined => (typed.trim() && Number(typed) > 0 ? Number(typed) : undefined);

/** Who a cast is for until someone is chosen: an enemy when there is one. */
const aimedFirst = (people: readonly KotOR.CombatSimPerson[]): number | undefined => (people.find((person) => person.hostile) ?? people[1] ?? people[0])?.id;

export interface CombatSimMessage {
  id: number;
  kind: 'info' | 'warning' | 'problem';
  text: string;
}

/** A line of a script, and the source it is in. */
export interface CastSite extends NssSite {
  file: string;
  source: string[];
  sites: NssSites;
}

/** A line that a command came from, with what can be changed there. */
export interface TunedLine {
  site: CastSite;
  values: TunedValue[];
  /** The file is another one by now, so its values can't be told from the cast. */
  moved: boolean;
}

/** The most of one kind in a report. */
const MAX_FIGHTS = 500;

/** What a report covers. */
export interface ReportForm {
  /** Fights of each kind. */
  runs: number;
  seed: number;
  drivers: KotOR.HeroDriverKind[];
  heroes: 'one' | 'two' | 'both';
}

/** Changed values are compiled together once they have been still for this long. */
const EDIT_SETTLE_MS = 250;

/** Plays a scenario file's fight, and puts scripts into it as they are saved. */
export class TabCombatSimState extends TabState {

  loaded: LoadedScenario = { heroPaths: [], problems: [] };
  #solo = false;
  session?: KotOR.CombatSimSession;
  /** What is being waited for, or undefined. */
  busy?: string;
  /** The scenario or hero was saved since the fight began. */
  outOfDate = false;
  /** Newest first. */
  messages: CombatSimMessage[] = [];
  /** Where the game is drawn. The view sets it. */
  host: HTMLElement | null = null;
  onChange?: () => void;

  reportForm: ReportForm = { runs: 20, seed: 1, drivers: ['fight', 'careful'], heroes: 'both' };
  /** The last one that was run. */
  report?: KotOR.FightReport;
  /** How far the one being run is. */
  reporting?: { done: number; of: number };
  #reportStop?: AbortController;
  /** Something the fight uses was saved while the report ran. */
  #savedMeanwhile = false;

  form: CastForm = { kind: 'power', power: -1, script: '', call: '', apart: '', saves: 'roll', quiet: true };
  /** Casts again each time one ends, from the scripts as saved by then. */
  repeat = false;
  /** Scripts that can be called into, and what they have to call. */
  scriptNames: string[] = [];
  callNames: string[] = [];
  /** The command picked out in the recorded cast. */
  picked?: number;
  /** What the recorded cast is called. */
  castName = '';
  /** Sources of the scripts in the recorded cast. None for the ones whose lines can't be told. */
  readonly sites = new Map<string, NssSites | undefined>();
  #functions?: { source: string; names: string[] };
  /** The script file the cast's own call was made in. */
  #castScript = '';
  #repeating?: ReturnType<typeof setTimeout>;

  readonly workshop = new MoveWorkshop(() => this.#scripts);
  #scripts = new ScenarioScripts([]);
  #scriptFolders = '[]';
  #stopListening: () => void;
  #savedScripts?: ReturnType<typeof setTimeout>;
  #editedScripts?: ReturnType<typeof setTimeout>;
  #gameNames?: GameNames;
  /** How long each command makes something last, as looked up since the last change. */
  readonly #lengths = new Map<number, TunedValue | undefined>();
  /** Compiles run one after another, in the order of the saves. */
  #compiling: Promise<unknown> = Promise.resolve();
  #pausedByHiding = false;
  #messageId = 0;

  constructor(options: BaseTabStateOptions = {}){
    super(options);
    this.setContentView(<TabCombatSim tab={this}></TabCombatSim>);
    this.#stopListening = ProjectFileSystem.onChanged((path) => this.#fileSaved(path));
    this.addEventListener('onTabHide', () => this.#hidden());
    this.addEventListener('onTabShow', () => this.#shown());
    void this.reload();
  }

  /** Not the file's own name, which its text editor has. */
  override editorFileUpdated(): void {
    this.setTabName(this.file ? `Fight: ${this.file.resref}` : 'Fight');
  }

  get scenarioPath(): string | undefined {
    return editorFileProjectRelativePath(this.file);
  }

  /** Whether there is a fight on screen. */
  get running(): boolean {
    return !!this.session && this.session.phase !== 'stopped';
  }

  /** Read the scenario and its heroes again, as saved. */
  async reload(): Promise<void> {
    const path = this.scenarioPath;
    this.loaded = path
      ? await loadScenario(path)
      : { heroPaths: [], problems: ['Scenario files have to be in the open project.'] };
    const folders = JSON.stringify(this.loaded.scenario?.scripts ?? []);
    if (folders !== this.#scriptFolders) {
      this.#scriptFolders = folders;
      if (this.edits.length) this.#say('warning', 'The scenario has other script folders now, so the changed values are gone.');
      this.#scripts = new ScenarioScripts(this.loaded.scenario?.scripts ?? []);
    }
    this.scriptNames = await this.#scripts.sources();
    this.#changed();
  }

  /** Change what the Cast button does. */
  setForm(change: Partial<CastForm>): void {
    const { script } = this.form;
    this.form = { ...this.form, ...change };
    this.#changed();
    if (this.form.script !== script) {
      void this.#scripts.functions(this.form.script).then((names) => {
        this.callNames = names;
        this.#changed();
      });
    }
  }

  /** Play one of the scenario's own casts. */
  async castSaved(cast: KotOR.ScenarioCast): Promise<void> {
    if (!this.session) return;
    const { form, problem } = findCast(cast, this.session.people());
    if (problem) {
      this.#say('problem', problem);
      return;
    }
    this.setForm({ ...form, saves: this.form.saves, quiet: this.form.quiet });
    await this.cast();
  }

  /** The script a new step would go in, when nothing is picked out. */
  get #stepFile(): string {
    if (this.form.kind === 'script') return this.form.script.toLowerCase();
    return String(KotOR.GameState.SWRuleSet.spells[this.form.power]?.impactscript ?? '').toLowerCase();
  }

  /** The functions of that script a step can go in, in the order they are written. */
  stepFunctions(): string[] {
    const source = this.#scripts.drafts.saved(this.#stepFile);
    if (source === undefined) return [];
    if (this.#functions?.source !== source) {
      this.#functions = { source, names: scriptParts(source).filter((part) => part.kind === 'function').map((part) => part.names[0]).filter((name) => name !== NEAR_HELPER.name) };
    }
    return this.#functions.names;
  }

  /** Where a step would go: after what is picked out in the cast, or at the end of a function. */
  stepTarget(name: string | undefined): StepTarget | undefined {
    const record = this.session?.castRecord;
    if (this.picked !== undefined && record?.ended) {
      const site = this.siteOf(record.commands[this.picked]);
      if (!site || !this.#scripts.drafts.isSamePlace(site.file, site.source, site.line)) return undefined;
      return this.workshop.target(site.file, { line: site.line });
    }
    return name === undefined ? undefined : this.workshop.target(this.#stepFile, { function: name });
  }

  /** The game's constants that begin in one of these ways. */
  gameConstants(beginnings: readonly string[]): string[] {
    this.#gameNames ??= readGameNames(decodeGameText(ForgeState.nwscript_nss));
    const { constants } = this.#gameNames;
    return beginnings.flatMap((beginning) => constants.filter((name) => name.startsWith(beginning)).sort());
  }

  /** Do something that can fail for a reason to show. Returns the reason. */
  async #attempt(what: () => Promise<void>): Promise<string | undefined> {
    try {
      await what();
      return undefined;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    } finally {
      this.#changed();
    }
  }

  async #orSay(what: () => Promise<void>): Promise<void> {
    const problem = await this.#attempt(what);
    if (problem) this.#say('problem', problem);
  }

  /** Play one step by itself, as it is filled in. */
  tryStep(step: ScriptStep): Promise<void> {
    return this.#orSay(async () => {
      const { session, form: { by, at, apart, quiet } } = this;
      if (!session || this.busy) return;
      if (by === undefined || at === undefined) throw new Error('Choose who casts it and who it is aimed at.');
      const file = this.#scripts.drafts.saved(this.#stepFile) === undefined ? '' : this.#stepFile;
      const { ncs, sites, problems } = await this.workshop.compileStep(file, step);
      if (!ncs || problems.length) throw new Error(problems.join(' '));
      this.repeat = false;
      this.#play({ by, at, saves: 'fail', quiet, script: { name: `Step: ${STEP_FORMS[step.kind].name}`, ncs }, apart: metresIn(apart) }, sites, file);
    });
  }

  addStep(target: StepTarget, step: ScriptStep): Promise<void> {
    return this.#orSay(async () => {
      const { name } = STEP_FORMS[step.kind];
      await this.workshop.addStep(target, step, name);
      this.picked = undefined;
      await this.#swapScripts(true);
      this.#say('info', `${name} was added to ${target.file}.nss, in ${target.place.function}. Cast again to see it.`);
    });
  }

  undoStep(): Promise<void> {
    return this.#orSay(async () => {
      const { added } = this.workshop;
      if (!added) return;
      await this.workshop.undoStep();
      this.picked = undefined;
      await this.#swapScripts(true);
      this.#say('info', `${added.name} was taken out of ${added.file}.nss again.`);
    });
  }

  /** Make a move and choose it to be cast. Returns why it could not be made. */
  newMove(move: NewMove): Promise<string | undefined> {
    return this.#attempt(async () => {
      if (!this.#scripts.hasFolder) await this.#addScriptFolder();
      const { script, call, power, path } = await this.workshop.create(move);
      await this.#takeTables();
      await this.#swapScripts(true);
      this.scriptNames = await this.#scripts.sources();
      this.setForm(power === undefined ? { kind: 'script', script, call } : { kind: 'power', power });
      this.#say('info', `Made ${path}${power === undefined ? '' : `, and power ${power} in the project’s ${POWERS_FILE}`}. Cast it to see it.`);
    });
  }

  /** Give a scenario without script folders one to put a new script in. */
  async #addScriptFolder(): Promise<void> {
    const path = this.scenarioPath;
    if (!path) throw new Error('Scenario files have to be in the open project.');
    mustBeSaved(path);
    const text = decodeGameText(await ProjectFileSystem.readFile(path));
    const changed = /"scripts"\s*:\s*\[\s*\]/.test(text)
      ? text.replace(/"scripts"\s*:\s*\[\s*\]/, '"scripts": ["scripts"]')
      : text.replace(/("module"\s*:\s*"[^"]*"\s*,)/, '$1\n  "scripts": ["scripts"],');
    if (changed === text) throw new Error('Add a folder to "scripts" in the scenario first. New scripts go there.');
    await write(path, encodeGameText(changed));
    for (const tab of editorsOf(path)) if (tab instanceof TabTextEditorState) tab.showWritten(encodeGameText(changed));
    await this.reload();
  }

  /** Save a power's row. Returns why it could not be saved. */
  savePower(change: PowerChange): Promise<string | undefined> {
    return this.#attempt(async () => {
      const power = await this.workshop.savePower(change);
      await this.#takeTables();
      this.#say('info', `${nameOfPower(power)} was saved in the project’s ${POWERS_FILE}, and the next cast uses it.`);
    });
  }

  buildForGame(): Promise<void> {
    return this.#orSay(async () => {
      if (this.edits.length) throw new Error('Write the changed values to your scripts first, or undo them.');
      const { scripts, problems } = await this.#compile();
      if (problems.length) throw new Error(problems.join(' '));
      this.#say('info', ...await this.workshop.build(scripts, this.form.kind === 'script' ? this.form.script : ''));
    });
  }

  /** Every fight of a report has the same scripts and tables, so what is saved meanwhile waits. */
  #heldForReport(): boolean {
    if (this.#reportStop) this.#savedMeanwhile = true;
    return !!this.#reportStop;
  }

  /** Use the project's tables as they are saved now. */
  async #takeTables(): Promise<void> {
    if (this.#heldForReport()) return;
    if (this.session && this.running) this.session.setTables(await this.workshop.tables.read());
  }

  /** Play the power or script in the form, from the scripts as they are saved now. */
  async cast(): Promise<void> {
    const { session, form } = this;
    if (!session || this.busy) return;
    clearTimeout(this.#repeating);
    const { by, at, kind, power, apart, saves, quiet } = form;
    try {
      if (by === undefined || at === undefined) throw new Error('Choose who casts it and who it is aimed at.');
      let script: KotOR.CastOrder['script'];
      let sites: NssSites | undefined;
      if (kind === 'script') {
        if (!form.script || !form.call.trim()) throw new Error('Choose a script and what to call in it.');
        const compiled = await this.#scripts.compileCall(form.script, form.call);
        if (compiled.problems.length || !compiled.ncs) {
          this.repeat = false;
          this.#say('problem', ...compiled.problems);
          return;
        }
        script = { name: form.call.trim(), ncs: compiled.ncs };
        sites = compiled.sites;
      } else if (power < 0) throw new Error('Choose a power.');
      if (session !== this.session) return;
      this.#play({ by, at, saves, quiet, script, power: kind === 'power' ? power : undefined, apart: metresIn(apart) }, sites, form.script);
    } catch (e) {
      this.repeat = false;
      this.#say('problem', e instanceof Error ? e.message : String(e));
    }
  }

  #play(order: KotOR.CastOrder, sites: NssSites | undefined, file: string): void {
    const { session } = this;
    if (!session) return;
    clearTimeout(this.#repeating);
    this.sites.clear();
    if (order.script) this.sites.set(order.script.name, sites);
    this.#castScript = file;
    this.castName = order.script?.name ?? nameOfPower(order.power ?? -1);
    this.picked = undefined;
    const notes = session.notes.length;
    session.cast(order);
    this.#say('warning', ...session.notes.slice(notes));
  }

  setRepeat(repeat: boolean): void {
    this.repeat = repeat;
    if (!repeat) clearTimeout(this.#repeating);
    this.#changed();
  }

  #castEnded(): void {
    void this.#findSites();
    if (!this.repeat || !this.visible) return;
    clearTimeout(this.#repeating);
    this.#repeating = setTimeout(() => { if (this.repeat && this.visible) void this.cast(); }, REPEAT_MS);
  }

  /** Find the sources of every script in the recorded cast. */
  async #findSites(): Promise<void> {
    const record = this.session?.castRecord;
    if (!record) return;
    for (const name of new Set(record.pieces.map((piece) => piece.script))) {
      if (this.sites.has(name)) continue;
      const sites = this.#scripts.has(name) ? this.#scripts.sitesOf(name) : await gameScriptSites(name);
      if (record !== this.session?.castRecord) return;
      this.sites.set(name, sites);
    }
    this.#changed();
  }

  /** The line a command of the recorded cast is on, and the source it is in. */
  siteOf(command: KotOR.CastCommand): CastSite | undefined {
    return this.#siteAt(command, command.address);
  }

  #siteAt(command: KotOR.CastCommand, address: number): CastSite | undefined {
    const record = this.session?.castRecord;
    const name = record?.pieces[command.piece].script ?? '';
    const sites = this.sites.get(name);
    const site = sites?.calls.get(address);
    if (!sites || !site) return undefined;
    const file = site.include ?? (name === this.castName ? this.#castScript : name);
    return { ...site, file, sites, source: sites.sources.get(site.include ?? '') ?? [] };
  }

  #valuesAt(site: CastSite, name: string): TunedLine {
    const { drafts } = this.#scripts;
    // The game's own scripts are only for reading.
    if (drafts.text(site.file) === undefined) return { site, values: [], moved: false };
    if (!drafts.isSamePlace(site.file, site.source, site.line)) return { site, values: [], moved: true };
    this.#gameNames ??= readGameNames(decodeGameText(ForgeState.nwscript_nss));
    return { site, values: tunedValuesAt(drafts, this.#gameNames, site.file, site.line, name), moved: false };
  }

  /** The line a command is on, then each line that led to it, the nearest first. */
  linesOf(command: KotOR.CastCommand): TunedLine[] {
    const own = this.siteOf(command);
    if (!own) return [];
    const script = this.session?.castRecord?.pieces[command.piece].script;
    const lines = [this.#valuesAt(own, command.name)];
    let { address } = command;
    for (const from of [...command.from].reverse()) {
      const called = functionAt(own.sites, address) ?? '';
      address = from;
      // The call typed into the form is not in a file.
      if (script === this.castName && functionAt(own.sites, from) === 'main') continue;
      const site = this.#siteAt(command, from);
      if (site) lines.push(this.#valuesAt(site, called));
    }
    return lines;
  }

  /** The value for how long a wait or an effect lasts, when it is a plain one. */
  lengthOf(command: KotOR.CastCommand): TunedValue | undefined {
    if (this.#lengths.has(command.id)) return this.#lengths.get(command.id);
    const argument = { DelayCommand: 0, ApplyEffectToObject: 3 }[command.name];
    const site = argument === undefined ? undefined : this.siteOf(command);
    const value = site && this.#valuesAt(site, command.name).values.find((each) =>
      each.call === command.name && each.argument === argument && each.whole && !each.options);
    this.#lengths.set(command.id, value);
    return value;
  }

  /** The numbers the scenario's scripts set at their top, by file. */
  tuning(): { file: string; values: TunedValue[] }[] {
    const { drafts } = this.#scripts;
    return drafts.constants().map(({ file, constants }) => ({
      file, values: constants.map(({ name, token }) => ({ label: name, name, file, token, whole: true })),
    }));
  }

  /** Values changed here and not in the scripts' files. */
  get edits(): readonly ScriptEdit[] {
    return this.#scripts.drafts.edits;
  }

  /** What a value is in the file, when it was changed here. */
  savedValue({ file, token }: TunedValue): string | undefined {
    return this.edits.find((edit) => edit.file === file && edit.line === token.line && edit.index === token.index)?.from;
  }

  setNumber(value: TunedValue, to: number): void {
    // What it is now may be newer than what the field was drawn from.
    if (to !== numberIn(value.token.text)) this.setValue(value, writeNumber(to, value.token.text));
  }

  /** Change a value in the fight, and not in its file. */
  setValue({ file, token }: TunedValue, to: string): void {
    this.#scripts.drafts.set(file, token, to);
    this.#edited();
  }

  undoEdits(edits: readonly ScriptEdit[]): void {
    for (const edit of [...edits]) this.#scripts.drafts.undo(edit);
    this.#edited();
  }

  #edited(): void {
    clearTimeout(this.#editedScripts);
    if (this.running) this.#editedScripts = setTimeout(() => { void this.#swapScripts(true); }, EDIT_SETTLE_MS);
    this.#changed();
  }

  /** Put the changed values into the scripts' files. */
  async writeEdits(): Promise<void> {
    for (const file of new Set(this.edits.map((edit) => edit.file))) {
      const editors = editorsOf(this.#scripts.pathOf(file) ?? '').filter((tab): tab is TabTextEditorState => tab instanceof TabTextEditorState);
      if (editors.some((tab) => tab.file?.unsaved_changes)) {
        this.#say('problem', `${file}.nss was not written: it has unsaved changes in the text editor. Save it there first.`);
        continue;
      }
      try {
        const written = this.#compiling.then(() => this.#scripts.write(file));
        this.#compiling = written.catch((): undefined => undefined);
        const bytes = await written;
        for (const tab of editors) tab.showWritten(bytes);
        this.#say('info', `Written to ${file}.nss.`);
      } catch (e) {
        this.#say('problem', `${file}.nss was not written: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  override async remove(options?: { skipUnsavedConfirm?: boolean }): Promise<boolean> {
    if (!options?.skipUnsavedConfirm && this.edits.length) {
      const answer = await askSaveChanges({
        title: 'Write the changed values to your scripts?',
        message: 'Values you changed in the fight are lost if you don’t.',
        saveLabel: 'Write to Scripts',
        discardLabel: 'Don’t Write',
      });
      if (answer === 'cancel') return false;
      if (answer === 'save') {
        await this.writeEdits();
        if (this.edits.length) return false;
      }
    }
    return super.remove(options);
  }

  /** Keep the fight as it is now, to go back to. */
  async saveCheckpoint(): Promise<void> {
    if (this.busy) return;
    this.#wait('Saving the checkpoint');
    try {
      await this.session?.saveCheckpoint();
    } catch (e) {
      this.#say('problem', e instanceof Error ? e.message : String(e));
    } finally {
      this.#wait(undefined);
    }
  }

  /** Go back to a checkpoint, with the scripts as they are now. */
  async loadCheckpoint(checkpoint: KotOR.FightCheckpoint): Promise<void> {
    const { session } = this;
    if (this.busy || !session) return;
    clearTimeout(this.#repeating);
    this.repeat = false;
    this.picked = undefined;
    // Whoever the cast was set up for is someone new after a load.
    const people = session.people();
    const [by, at] = [this.form.by, this.form.at].map((id) => people.findIndex((person) => person.id === id));
    this.#wait('Going back to the checkpoint');
    try {
      await session.loadCheckpoint(checkpoint);
      const now = session.people();
      // The same one among those that share a name and tag.
      const again = (index: number) => {
        const { tag, name } = people[index] ?? {};
        const alike = (person: { tag: string; name: string }) => person.tag === tag && person.name === name;
        return now.filter(alike)[people.slice(0, index).filter(alike).length]?.id;
      };
      this.setForm({ by: again(by) ?? now[0]?.id, at: again(at) ?? aimedFirst(now) });
    } catch (e) {
      console.error('TabCombatSimState.loadCheckpoint', e);
      this.#say('problem', e instanceof Error ? e.message : String(e));
    } finally {
      this.#wait(undefined);
    }
  }

  pick(command: number | undefined): void {
    this.picked = command;
    this.showReach();
    this.#changed();
  }

  /** Draw the picked command's area, or without one what the cast has asked about: lately while it runs, all of it after. */
  showReach(): void {
    const record = this.session?.castRecord;
    if (!record) return;
    const shown = record.reaches.filter((reach) => {
      if (this.picked !== undefined) return reach.command === this.picked;
      return reach.size !== undefined && !record.pieces[record.commands[reach.command].piece].unrelated
        && (!!record.ended || record.length - reach.at < REACH_SECONDS);
    });
    KotOR.drawReach(shown);
  }

  async openLine(command: KotOR.CastCommand): Promise<void> {
    const site = this.siteOf(command);
    if (site && !(await openScriptLine(site.file, this.#scripts.pathOf(site.file), site.line))) {
      this.#say('problem', `${site.file}.nss could not be opened.`);
    }
  }

  setReportForm(change: Partial<ReportForm>): void {
    const form = { ...this.reportForm, ...change };
    const whole = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value)));
    this.reportForm = { ...form, runs: whole(form.runs, 1, MAX_FIGHTS), seed: whole(form.seed, 0, 2 ** 31) };
    this.#changed();
  }

  /** How many heroes the fights of a report have, for each kind. */
  get reportHeroes(): number[] {
    if ((this.loaded.scenario?.heroes.length ?? 1) < 2 || this.lacksSecondHero) return [1];
    return { one: [1], two: [2], both: [1, 2] }[this.reportForm.heroes];
  }

  /** Fight it many times over without showing it, from the files as they are saved now. */
  async runReport(onProgress?: (done: number, of: number) => void): Promise<KotOR.FightReport | undefined> {
    const { runs, seed, drivers } = this.reportForm;
    const fight = await this.startFight(false);
    const { session } = this;
    if (!fight || !session) return undefined;
    if (this.lacksSecondHero) {
      this.#say(this.reportForm.heroes === 'two' ? 'problem' : 'warning', 'The second hero needs multiplayer, so only fights with one hero can be played.');
      if (this.reportForm.heroes === 'two') return undefined;
    }
    const stop = new AbortController();
    this.#reportStop = stop;
    this.report = undefined;
    this.#wait('Fighting');
    try {
      this.report = await KotOR.runReport(session, fight, {
        runs, seed, drivers, heroes: this.reportHeroes, signal: stop.signal,
        onProgress: (done, of) => {
          this.reporting = { done, of };
          onProgress?.(done, of);
          this.#changed();
        },
      });
      return this.report;
    } catch (e) {
      console.error('TabCombatSimState.runReport', e);
      this.#say('problem', `The report was stopped: ${e instanceof Error ? e.message : String(e)}`);
      return undefined;
    } finally {
      this.#reportStop = undefined;
      this.reporting = undefined;
      // Everyone in the last fight is someone new.
      if (this.running) this.#chooseCast(fight.scenario);
      this.#wait(undefined);
      if (this.#savedMeanwhile) {
        this.#savedMeanwhile = false;
        void this.#orSay(() => this.#takeTables());
        void this.#swapScripts();
      }
    }
  }

  /** What is done so far is still reported. */
  stopReport(): void {
    this.#reportStop?.abort();
  }

  closeReport(): void {
    this.report = undefined;
    this.#changed();
  }

  copyReport(): void {
    const { report } = this;
    if (!report) return;
    void this.#orSay(async () => {
      await navigator.clipboard.writeText(KotOR.reportText(report));
      this.#say('info', 'The report was copied as text.');
    });
  }

  /** Begin the fight, or begin it again, from the files as they are saved now. Returns what it was made from, unless it could not begin. */
  async startFight(solo = this.solo): Promise<Omit<KotOR.CombatSimOptions, 'tables'> | undefined> {
    if (this.busy || !this.host) return undefined;
    this.messages = [];
    this.#wait('Reading the scenario');
    try {
      await this.reload();
      const isAlone = solo || this.lacksSecondHero;
      const { problems } = this.loaded;
      if (!this.loaded.scenario || !this.loaded.builds || problems.length) return undefined;
      const scenario = isAlone ? { ...this.loaded.scenario, heroes: this.loaded.scenario.heroes.slice(0, 1) } : this.loaded.scenario;
      const builds = this.loaded.builds.slice(0, scenario.heroes.length);
      const refusal = this.#refusal();
      if (refusal) {
        this.#say('problem', refusal);
        return undefined;
      }

      this.#wait('Compiling scripts');
      const compiled = await this.#compile();
      if (compiled.problems.length) {
        this.#say('problem', ...compiled.problems);
        return undefined;
      }

      this.#wait('Loading the fight');
      // Only the module and the scenario's scripts count, as in the game.
      projectAssets.paused = true;
      const { scripts } = compiled;
      const tables = await this.workshop.tables.read();
      if (this.session && this.running) {
        await this.session.restart({ scenario, builds, scripts, tables });
      } else {
        this.session = await KotOR.CombatSimSession.start(this.host, { scenario, builds, scripts, tables });
      }
      if (this.isDestroyed) {
        this.stopFight();
        return undefined;
      }
      this.session.onChange = () => this.#changed();
      this.session.onCastEnd = () => this.#castEnded();
      this.#chooseCast(scenario);
      this.outOfDate = false;
      this.#say('warning', ...this.session.notes);
      const hidden = this.#scripts.hiddenByOverride();
      if (hidden.length) {
        this.#say('warning', `The game's Override folder has its own ${hidden.join(', ')}, which the game plays instead of yours.`);
      }
      if (!this.visible) this.#hidden();
      return { scenario, builds, scripts };
    } catch (e) {
      console.error('TabCombatSimState.startFight', e);
      if (!this.running) projectAssets.paused = false;
      this.#say('problem', e instanceof Error ? e.message : String(e));
      return undefined;
    } finally {
      this.#wait(undefined);
    }
  }

  /** Fill the form in for the people there are now. */
  #chooseCast({ casts }: KotOR.CombatScenario): void {
    const people = this.session?.people() ?? [];
    const [hero] = people;
    const { form } = casts.length ? findCast(casts[0], people) : { form: undefined };
    // What was chosen before stays; the people in it are new ones.
    if (form && !this.castName) this.setForm(form);
    else this.setForm({ by: hero?.id, at: aimedFirst(people) });
  }

  /** Why a fight can't start here now. */
  #refusal(): string | undefined {
    if (!ForgeState.hasGameData) return 'The game’s files are needed: use File, Load Game Directory first.';
    if (ModulePreviewSession.active) return 'A module preview is running. Exit it first.';
    const { current } = KotOR.CombatSimSession;
    if (current && current !== this.session) return 'Another fight is running in another tab. Stop it first.';
    return undefined;
  }

  stopFight(): void {
    this.stopReport();
    if (!this.session) return;
    clearTimeout(this.#repeating);
    this.repeat = false;
    this.picked = undefined;
    this.session.onChange = null;
    this.session.onCastEnd = null;
    this.session.stop();
    this.session = undefined;
    projectAssets.paused = false;
    this.outOfDate = false;
    this.#pausedByHiding = false;
    this.#changed();
  }

  togglePause(): void {
    this.session?.setPaused(!this.session.paused);
  }

  /** Whether the scenario has a second hero who can't play, as that needs multiplayer. */
  get lacksSecondHero(): boolean {
    return (this.loaded.scenario?.heroes.length ?? 1) > 1 && !KotOR.hasSecondHeroSeat();
  }

  /** Whether the next start leaves out the second hero, if the scenario has one. */
  get solo(): boolean {
    return this.#solo || !KotOR.hasSecondHeroSeat();
  }

  /** Leave out the second hero, or have them back, from the next start on. */
  setSolo(solo: boolean): void {
    this.#solo = solo;
    this.#changed();
  }

  /** Whether the running fight has as many heroes as were chosen for the next. */
  get hasHeroesChosen(): boolean {
    if (!this.running || (this.loaded.scenario?.heroes.length ?? 1) < 2) return true;
    return this.session!.hasSecondHero !== this.solo;
  }

  orderSecondHero(order: KotOR.HeroOrder): void {
    void this.#orSay(async () => this.session?.orderSecondHero(order));
  }

  /** The scenario's text, in the text editor. */
  editScenario(): void {
    ForgeState.tabManager.addTab(new TabTextEditorState({ editorFile: new EditorFile({ path: this.file.path, useProjectFileSystem: true }) }));
  }

  async #compile() {
    const next = this.#compiling.then(() => this.#scripts.compile());
    this.#compiling = next.catch((): undefined => undefined);
    const compiled = await next;
    for (const { file, line, name, to } of compiled.lost) {
      this.#say('warning', `${name ?? `A value on line ${line}`} of ${file}.nss is no longer ${to} here: that line was changed in the file.`);
    }
    return compiled;
  }

  #fileSaved(saved: string): void {
    const path = normalizeProjectRel(saved).toLowerCase();
    if ([this.scenarioPath, ...this.loaded.heroPaths].some((own) => own?.toLowerCase() === path)) {
      this.outOfDate = this.running;
      void this.reload();
      return;
    }
    if (this.running && [POWERS_FILE, TEXT_FILE].some((name) => path === name || path.endsWith(`/${name}`))) {
      void this.#orSay(() => this.#takeTables());
      return;
    }
    if (!this.running || !this.#scripts.covers(path)) return;
    clearTimeout(this.#savedScripts);
    this.#savedScripts = setTimeout(() => { void this.#swapScripts(); }, SAVE_SETTLE_MS);
  }

  /** Put the scripts that changed into the fight. */
  async #swapScripts(quietly = false): Promise<void> {
    if (this.#heldForReport()) return;
    const { session } = this;
    try {
      const { changed, problems } = await this.#compile();
      if (!session || session !== this.session) return;
      if (problems.length) {
        this.#say('problem', 'The fight keeps the scripts it has, because these don’t compile:', ...problems);
        return;
      }
      if (!changed.size) return;
      session.swapScripts(changed);
      if (!quietly) this.#say('info', `At ${session.status().elapsed.toFixed(1)} s: now using the saved ${[...changed.keys()].join(', ')}.`);
    } catch (e) {
      console.error('TabCombatSimState.swapScripts', e);
      this.#say('problem', e instanceof Error ? e.message : String(e));
    }
  }

  #hidden(): void {
    this.session?.setShown(false);
    if (!this.running || !this.session || this.session.paused) return;
    this.session.setPaused(true);
    this.#pausedByHiding = true;
  }

  #shown(): void {
    this.session?.setShown(true);
    if (!this.#pausedByHiding) return;
    this.#pausedByHiding = false;
    this.session?.setPaused(false);
  }

  #wait(busy: string | undefined): void {
    this.busy = busy;
    this.#changed();
  }

  #say(kind: CombatSimMessage['kind'], ...texts: string[]): void {
    const added = texts.map((text) => ({ id: this.#messageId++, kind, text }));
    this.messages = [...added, ...this.messages].slice(0, MAX_MESSAGES);
    this.#changed();
  }

  #changed(): void {
    this.#lengths.clear();
    this.onChange?.();
  }

  protected override onRemoved(): void {
    this.#stopListening();
    clearTimeout(this.#savedScripts);
    clearTimeout(this.#editedScripts);
    this.stopFight();
  }
}
