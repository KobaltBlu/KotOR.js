import * as KotOR from "@apps/forge/KotOR";
import { copyPowerScript } from "@apps/forge/combat-sim/copyMove";
import { editorsOf, mustBeSaved } from "@apps/forge/combat-sim/editorsOf";
import { MOVE_SHAPES, moveFromFunction, moveFromTemplate, namesFor, type MoveKind, type MoveShape } from "@apps/forge/combat-sim/moveTemplates";
import { cellOf, rowOfLabel } from "@apps/forge/combat-sim/powerTable";
import { ProjectTables, write, type PowerChange } from "@apps/forge/combat-sim/ProjectTables";
import type { ScenarioScripts } from "@apps/forge/combat-sim/ScenarioScripts";
import { insertStep, placeForStep, type StepPlace } from "@apps/forge/combat-sim/scriptParts";
import { stepProblem, writeStep, type ScriptStep } from "@apps/forge/combat-sim/scriptSteps";
import { constantsOf, numberIn, readTokens } from "@apps/forge/combat-sim/sourceValues";
import { compileNssSource, loadGameNssSource } from "@apps/forge/helpers/ForgeNWScriptCompile";
import { GAME_OVERRIDE_DIR } from "@apps/forge/helpers/forgeNcsCompilePaths";
import { decodeGameText } from "@apps/forge/helpers/gameText";
import { describeNssProblem } from "@apps/forge/helpers/nssSource";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { TabTextEditorState } from "@apps/forge/states/tabs/TabTextEditorState";

export interface NewMove {
  title: string;
  kind: MoveKind;
  from: { shape: MoveShape } | { power: number } | { script: string; function: string };
}

/** Where the next step goes. */
export interface StepTarget {
  file: string;
  place: StepPlace;
  label: string;
}

interface AddedStep {
  file: string;
  name: string;
  before: Uint8Array;
  after: Uint8Array;
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);

const listed = (names: readonly string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** Makes moves and powers, and adds steps to them, in the project's own files. */
export class MoveWorkshop {
  readonly tables = new ProjectTables();
  /** The last step that was added, while it can be taken out again. */
  added?: AddedStep;
  #placed?: { source: string; key: string; place: StepPlace | undefined };

  constructor(private readonly scripts: () => ScenarioScripts){}

  /** The place after a line, or at the end of a function when there is no line to go by. */
  target(file: string, where: { line: number } | { function: string }): StepTarget | undefined {
    const source = this.scripts().drafts.saved(file);
    if (source === undefined) return undefined;
    const key = `${file} ${JSON.stringify(where)}`;
    if (this.#placed?.source !== source || this.#placed.key !== key) this.#placed = { source, key, place: placeForStep(source, where) };
    const { place } = this.#placed;
    if (!place) return undefined;
    return { file, place, label: 'line' in where ? `After line ${where.line} of ${file}.nss, in ${place.function}` : `At the end of ${place.function} in ${file}.nss` };
  }

  /** A step on its own, compiled to be played straight away. */
  async compileStep(file: string, step: ScriptStep) {
    const problem = stepProblem(step);
    if (problem) throw new Error(problem);
    // Only who it is aimed at is known outside the script.
    const { line, helper } = writeStep({ ...step, after: 0, on: step.on === 'OBJECT_SELF' ? step.on : 'oTarget' });
    return this.scripts().compileCall(file, line, helper);
  }

  async addStep({ file, place }: StepTarget, step: ScriptStep, name: string): Promise<void> {
    const problem = stepProblem(step);
    if (problem) throw new Error(problem);
    const { line, helper } = writeStep(step);
    const needed = helper && !(await this.scripts().defines(file, helper.name)) ? helper : undefined;
    const { before, after } = await this.#change(file, (source) => insertStep(source, place, [line], needed));
    this.added = { file, name, before, after };
  }

  async undoStep(): Promise<void> {
    const { added } = this;
    if (!added) return;
    const path = this.#pathOf(added.file);
    mustBeSaved(path);
    if (!sameBytes(new Uint8Array(await ProjectFileSystem.readFile(path)), added.after)) {
      this.added = undefined;
      throw new Error(`${added.file}.nss was changed after the step was added. Take the step out there.`);
    }
    await write(path, added.before);
    this.#show(path, added.before);
    this.added = undefined;
  }

  #pathOf(file: string): string {
    const path = this.scripts().pathOf(file);
    if (!path) throw new Error(`${file}.nss is not in the scenario’s script folders any more.`);
    return path;
  }

  async #change(file: string, change: (source: string) => string) {
    const path = this.#pathOf(file);
    mustBeSaved(path);
    const changed = await this.scripts().change(file, change);
    this.#show(path, changed.after);
    return changed;
  }

  #show(path: string, bytes: Uint8Array): void {
    for (const tab of editorsOf(path)) if (tab instanceof TabTextEditorState) tab.showWritten(bytes);
  }

  /** Make a move in a script of its own. Returns what to cast. */
  async create({ title, kind, from }: NewMove): Promise<{ script: string; call: string; power?: number; path: string }> {
    const names = namesFor(title);
    if (!names.script) throw new Error('Give it a name with letters in it.');
    if ((await ProjectFileSystem.places()).has(`${names.script}.nss`) || await loadGameNssSource(names.script)
      || await KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes.ncs, names.script).catch((): undefined => undefined)) {
      throw new Error(`There is a script called ${names.script} already. Give the move another name.`);
    }
    const table = KotOR.TwoDAManager.datatables.get('spells')!;
    if (kind === 'power') mustBeSaved((await this.tables.paths()).powers);

    let text: string | undefined;
    let like = 0;
    if ('shape' in from) {
      text = moveFromTemplate(kind, from.shape, names);
      like = Math.max(0, rowOfLabel(table, MOVE_SHAPES[from.shape].likePower));
    } else if ('power' in from) {
      like = from.power;
      text = `// ${names.title}: copied from the power in row ${like}, ${cellOf(table, like, 'label')}.\n\n${await this.#powerScript(cellOf(table, like, 'impactscript').toLowerCase(), like)}`;
    } else {
      const source = this.scripts().drafts.text(from.script);
      text = source && moveFromFunction(kind, source, from.function, names);
    }
    if (!text) throw new Error('There is no source to copy that from.');
    const { problems } = await compileNssSource(text, { includes: this.scripts().includes() });
    if (problems.length) throw new Error(`It would not compile. ${problems.slice(0, 3).map(describeNssProblem).join(' ')}`);

    const path = await this.scripts().create(names.script, text);
    const power = kind !== 'power' ? undefined : await this.tables.save({
      like,
      cells: { label: `FORCE_POWER_${names.prefix}`, impactscript: names.script },
      name: names.title,
      ...('shape' in from ? { description: MOVE_SHAPES[from.shape].about } : {}),
    });
    const takesTarget = new RegExp(`\\b${names.start}\\s*\\(\\s*object\\b`).test(text);
    return { script: names.script, call: text.includes(`${names.start}(`) ? `${names.start}(${takesTarget ? 'oTarget' : ''})` : '', power, path };
  }

  async #powerScript(name: string, power: number): Promise<string> {
    const includes = this.scripts().includes();
    const script = name && await includes.read(name);
    if (!script) throw new Error('There is no source for that power’s script, so it can’t be copied.');
    const found = await this.scripts().includesOf(script);
    const numbers = new Map<string, number>();
    for (const source of [decodeGameText(ForgeState.nwscript_nss), ...found.values()]) {
      for (const constant of constantsOf(readTokens(source))) numbers.set(constant.name, numberIn(constant.token.text));
    }
    return copyPowerScript({ script, includes: found, power, valueOf: (each) => numbers.get(each) });
  }

  async savePower(change: PowerChange): Promise<number> {
    const paths = await this.tables.paths();
    mustBeSaved(paths.powers);
    mustBeSaved(paths.text);
    return this.tables.save(change);
  }

  /** Put the compiled scripts of the project's powers, and `also`, where the project keeps what goes in the game's Override folder. */
  async build(scripts: ReadonlyMap<string, Uint8Array>, also: string): Promise<string[]> {
    const table = KotOR.TwoDAManager.datatables.get('spells')!;
    const files = await this.tables.read();
    const wanted = new Set(files.powers ? Object.keys(table.rows).map((row) => cellOf(table, Number(row), 'impactscript').toLowerCase()) : []);
    if (also) wanted.add(also.toLowerCase());
    const built = [...wanted].filter((name) => scripts.has(name));
    if (!built.length) throw new Error('No power or chosen script of this project can run by itself yet.');
    for (const name of built) await write(`${GAME_OVERRIDE_DIR}/${name}.ncs`, scripts.get(name)!);
    const paths = await this.tables.paths();
    const toOverride = [...built.map((name) => `${GAME_OVERRIDE_DIR}/${name}.ncs`), ...(files.powers ? [paths.powers] : [])];
    return [
      `Built. For the normal game, copy ${listed(toOverride)} from the project into the game’s Override folder.`,
      ...(files.text ? [`The new names are in the project’s ${paths.text}. It takes the place of the one in the game’s own folder, so keep a copy of that.`] : []),
    ];
  }
}
