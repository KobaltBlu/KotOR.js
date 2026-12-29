import React from "react";
import * as KotOR from "@apps/forge/KotOR";
import { EditorFile } from "@apps/forge/EditorFile";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { findCast, nameOfPower, type CastForm } from "@apps/forge/combat-sim/castForm";
import { gameScriptSites } from "@apps/forge/combat-sim/gameScriptSites";
import { openScriptLine } from "@apps/forge/combat-sim/openScriptLine";
import { loadScenario, type LoadedScenario } from "@apps/forge/combat-sim/loadScenario";
import { ScenarioScripts } from "@apps/forge/combat-sim/ScenarioScripts";
import { TabCombatSim } from "@apps/forge/components/tabs/tab-combat-sim/TabCombatSim";
import { editorFileProjectRelativePath, normalizeProjectRel } from "@apps/forge/helpers/editorFileProjectPath";
import type { NssSite, NssSites } from "@apps/forge/helpers/nssSource";
import { projectAssets } from "@apps/forge/helpers/projectAssets";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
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

export interface CombatSimMessage {
  id: number;
  kind: 'info' | 'warning' | 'problem';
  text: string;
}

/** Plays a scenario file's fight, and puts scripts into it as they are saved. */
export class TabCombatSimState extends TabState {

  loaded: LoadedScenario = { problems: [] };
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
  /** The script file the cast's own call was made in. */
  #castScript = '';
  #repeating?: ReturnType<typeof setTimeout>;

  #scripts = new ScenarioScripts([]);
  #scriptFolders = '[]';
  #stopListening: () => void;
  #savedScripts?: ReturnType<typeof setTimeout>;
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

  /** Read the scenario and its hero again, as saved. */
  async reload(): Promise<void> {
    const path = this.scenarioPath;
    this.loaded = path
      ? await loadScenario(path)
      : { problems: ['Scenario files have to be in the open project.'] };
    const folders = JSON.stringify(this.loaded.scenario?.scripts ?? []);
    if (folders !== this.#scriptFolders) {
      this.#scriptFolders = folders;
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
      this.sites.clear();
      if (script) this.sites.set(script.name, sites);
      this.#castScript = form.script;
      this.castName = script?.name ?? nameOfPower(power);
      this.picked = undefined;
      const metres = Number(apart);
      const notes = session.notes.length;
      session.cast({
        by, at, saves, quiet, script,
        power: kind === 'power' ? power : undefined,
        apart: apart.trim() && metres > 0 ? metres : undefined,
      });
      this.#say('warning', ...session.notes.slice(notes));
    } catch (e) {
      this.repeat = false;
      this.#say('problem', e instanceof Error ? e.message : String(e));
    }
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
  siteOf(command: KotOR.CastCommand): (NssSite & { file: string; source: string[]; sites: NssSites }) | undefined {
    const record = this.session?.castRecord;
    const name = record?.pieces[command.piece].script ?? '';
    const sites = this.sites.get(name);
    const site = sites?.calls.get(command.address);
    if (!sites || !site) return undefined;
    const file = site.include ?? (name === this.castName ? this.#castScript : name);
    return { ...site, file, sites, source: sites.sources.get(site.include ?? '') ?? [] };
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

  /** Begin the fight, or begin it again, from the files as they are saved now. */
  async startFight(): Promise<void> {
    if (this.busy || !this.host) return;
    this.messages = [];
    this.#wait('Reading the scenario');
    try {
      await this.reload();
      const { scenario, build, problems } = this.loaded;
      if (!scenario || !build || problems.length) return;
      const refusal = this.#refusal();
      if (refusal) {
        this.#say('problem', refusal);
        return;
      }

      this.#wait('Compiling scripts');
      const compiled = await this.#compile();
      if (compiled.problems.length) {
        this.#say('problem', ...compiled.problems);
        return;
      }

      this.#wait('Loading the fight');
      // Only the module and the scenario's scripts count, as in the game.
      projectAssets.paused = true;
      const { scripts } = compiled;
      if (this.session && this.running) {
        await this.session.restart({ scenario, build, scripts });
      } else {
        this.session = await KotOR.CombatSimSession.start(this.host, { scenario, build, scripts });
      }
      if (this.isDestroyed) {
        this.stopFight();
        return;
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
    } catch (e) {
      console.error('TabCombatSimState.startFight', e);
      if (!this.running) projectAssets.paused = false;
      this.#say('problem', e instanceof Error ? e.message : String(e));
    } finally {
      this.#wait(undefined);
    }
  }

  /** Fill the form in for the people there are now. */
  #chooseCast({ casts }: KotOR.CombatScenario): void {
    const people = this.session?.people() ?? [];
    const [hero, other] = people;
    const { form } = casts.length ? findCast(casts[0], people) : { form: undefined };
    // What was chosen before stays; the people in it are new ones.
    if (form && !this.castName) this.setForm(form);
    else this.setForm({ by: hero?.id, at: (other ?? hero)?.id });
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

  /** The scenario's text, in the text editor. */
  editScenario(): void {
    ForgeState.tabManager.addTab(new TabTextEditorState({ editorFile: new EditorFile({ path: this.file.path, useProjectFileSystem: true }) }));
  }

  #compile() {
    const next = this.#compiling.then(() => this.#scripts.compile());
    this.#compiling = next.catch((): undefined => undefined);
    return next;
  }

  #fileSaved(saved: string): void {
    const path = normalizeProjectRel(saved).toLowerCase();
    if ([this.scenarioPath, this.loaded.heroPath].some((own) => own?.toLowerCase() === path)) {
      this.outOfDate = this.running;
      void this.reload();
      return;
    }
    if (!this.running || !this.#scripts.covers(path)) return;
    clearTimeout(this.#savedScripts);
    this.#savedScripts = setTimeout(() => { void this.#swapScripts(); }, SAVE_SETTLE_MS);
  }

  async #swapScripts(): Promise<void> {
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
      this.#say('info', `At ${session.status().elapsed.toFixed(1)} s: now using the saved ${[...changed.keys()].join(', ')}.`);
    } catch (e) {
      console.error('TabCombatSimState.swapScripts', e);
      this.#say('problem', e instanceof Error ? e.message : String(e));
    }
  }

  #hidden(): void {
    if (!this.running || !this.session || this.session.paused) return;
    this.session.setPaused(true);
    this.#pausedByHiding = true;
  }

  #shown(): void {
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
    this.onChange?.();
  }

  protected override onRemoved(): void {
    this.#stopListening();
    clearTimeout(this.#savedScripts);
    this.stopFight();
  }
}
