import React from "react";
import * as KotOR from "@apps/forge/KotOR";
import { mustBeSaved } from "@apps/forge/combat-sim/editorsOf";
import { ProjectTables } from "@apps/forge/combat-sim/ProjectTables";
import { TabSpellDesigner } from "@apps/forge/components/tabs/tab-spell-designer/TabSpellDesigner";
import { EditorFile } from "@apps/forge/EditorFile";
import { FileLocationType } from "@apps/forge/enum/FileLocationType";
import { listFiles, promptForDirectory, readFile, writeFile } from "@apps/forge/helpers/AssetExtraction";
import { compileNssSource } from "@apps/forge/helpers/ForgeNWScriptCompile";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { copyModel, filesOfModel, filesOfPictures, loadEffectModels } from "@apps/forge/spell-builder/copyModel";
import { loadEffects, namesByNumber } from "@apps/forge/spell-builder/loadLists";
import { SpellIncludes } from "@apps/forge/spell-builder/OwnCode";
import { addLook, EMPTY_LOOK, type ModelPlace } from "@apps/forge/spell-builder/ownEffects";
import { onEditKey, type EditKeys } from "@apps/forge/spell-builder/editKeys";
import { leaveStage, openStage } from "@apps/forge/spell-builder/shareStage";
import { layerFrom } from "@apps/forge/spell-builder/spell";
import { writeSpellScript } from "@apps/forge/spell-builder/writeSpellScript";
import { checkEffect, chunkOf, type EffectProblem } from "@apps/forge/spell-designer/checkEffect";
import { copyKeys, momentOf, secondsAt } from "@apps/forge/spell-designer/curves";
import { effectWith, giveEffect, planExport, writeExport, type ExportFolder, type ExportPlan } from "@apps/forge/spell-designer/exportEffect";
import { listStartingPoints, type StartingPoint } from "@apps/forge/spell-designer/listStartingPoints";
import { lookUpPictures } from "@apps/forge/spell-designer/loadPictures";
import { addPart, BEGINS, isLasting, partsOf, picturesOf, withSilent, type EffectPart, type NewPartKind } from "@apps/forge/spell-designer/parts";
import { repeatAround, type Ring } from "@apps/forge/spell-designer/paths";
import type { Preset } from "@apps/forge/spell-designer/presets";
import { onPictureSaved, shapeNames } from "@apps/forge/spell-designer/shapes";
import { effectNameProblem, startEmpty, startFromEclipse, putPicture } from "@apps/forge/spell-designer/startEffect";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { ModelFileTabState, type ModelRedraw, type ModelView } from "@apps/forge/states/tabs/ModelFileTabState";

/** Between one play and the next, while they repeat. */
const REPEAT_MS = 500;
/** A slider or a color being dragged is shown once it rests this long. */
const SETTLE_MS = 120;
const TITLE = "Spell Designer";

function untitledFile(): EditorFile {
  const file = new EditorFile({ resref: "untitled", ext: "mdl", location: FileLocationType.OTHER, trackRecent: false });
  file.unsaved_changes = false;
  return file;
}

/** An export that can still be called off. */
export interface EffectExport { folder: ExportFolder; plan: ExportPlan }

const fileName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Makes the models that spells show: particles, lights and shapes, played by the real engine as they are changed. */
export class TabSpellDesignerState extends ModelFileTabState implements EditKeys {

  readonly stageName = TITLE;

  onChange?: () => void;
  /** What there is to begin with. */
  starts: StartingPoint[] = [];
  isListing = false;
  /** On its way into the Spell Builder. */
  isLeaving = false;
  /** Something is being put into the project to work on. */
  isStarting = false;
  /** Why the last thing asked for did not happen. */
  problem?: string;
  /** The part looked at. Without one it is the effect as a whole. */
  selected?: string;
  /** Where on someone it is shown. */
  place: ModelPlace = "feet";
  /** How long an effect that lasts is shown, in seconds. */
  seconds = 4;
  repeat = true;
  speed = 1;
  /** Whether the stage has handles to move, aim and widen the selected part. */
  hasHandles = true;
  /** Seconds in, where the playhead was put or the effect was paused. A change shows there. */
  held?: number;
  stage?: KotOR.SpellStage;
  isOpening = false;

  /** The part that was copied, by name. */
  #copied?: string;
  /** Parts that are not shown here, by name. The model keeps them. */
  readonly #muted = new Set<string>();
  readonly #soloed = new Set<string>();
  #host: HTMLElement | null = null;
  /** To play as soon as there is somewhere to. */
  #isWanted = false;
  /** What the stage has been given of the model, under this name. Undefined when there is something newer. */
  #sentAs?: string;
  #lastSent?: string;
  #settling?: ReturnType<typeof setTimeout>;
  #repeating?: ReturnType<typeof setTimeout>;
  #pausedByHiding = false;
  /** Counts plays, so one that took long to get ready is dropped for a newer one. */
  #asked = 0;
  #listed = 0;
  #treeEdits = 0;
  #drags = 0;
  /** The animation in the timeline, when it is not the first. */
  #animation?: string;
  #isSeeking = false;
  /** The playhead or the effect changed while it was being shown. */
  #seekAgain = false;
  /** Resume was pressed on the way to the playhead. */
  #goesOn = false;
  readonly #tables = new ProjectTables();
  readonly #stopHearing: () => void;
  readonly #onGameData = (): void => {
    this.closeStage();
    void this.loadStarts();
  };

  constructor(options: BaseTabStateOptions = {}){
    super({ ...options, editorFile: options.editorFile ?? untitledFile() });
    this.setContentView(<TabSpellDesigner tab={this}></TabSpellDesigner>);
    this.addEventListener("onTabHide", () => this.#hidden());
    this.addEventListener("onTabShow", () => this.#shown());
    this.addEventListener("onKeyDown", (e: KeyboardEvent) => {
      if(this.odysseyModel) onEditKey(e, this);
    });
    ForgeState.addEventListener("onGameDataChanged", this.#onGameData);
    ForgeState.addEventListener("onScriptNamesReady", this.#onGameData);
    this.#stopHearing = onPictureSaved((name) => this.#pictureSaved(name));
    void this.#openFile();
    void this.loadStarts();
    void this.#listShapes();
  }

  static Open(): void {
    const open = ForgeState.tabManager.tabs.find((tab) => tab instanceof TabSpellDesignerState);
    if(open) open.show();
    else TabSpellDesignerState.OpenNew();
  }

  static OpenNew(): void {
    ForgeState.tabManager.addTab(new TabSpellDesignerState());
  }

  /** Open a model of the project, and play it. */
  static OpenFile(editorFile: EditorFile, place: ModelPlace = "feet"): void {
    const tab = new TabSpellDesignerState({ editorFile });
    tab.place = place;
    tab.#isWanted = true;
    ForgeState.tabManager.addTab(tab);
  }

  /** One that has nothing open yet is called after the tool. */
  override editorFileUpdated(): void {
    if(this.file?.hasPlace()) super.editorFileUpdated();
    else this.setTabName(TITLE);
  }

  async #openFile(): Promise<void> {
    if(!this.file.canReread() && !this.file.buffer?.length) return;
    await this.loadEditorFile(this.file, undefined, async (response) => {
      this.clearUndoHistory();
      await this.showModel(this.readModelFiles(this.file, response));
    });
  }

  /** The element the stage is shown in. */
  setHost(host: HTMLElement | null): void {
    this.#host = host;
    if(host && this.#isWanted) void this.play();
  }

  async loadStarts(): Promise<void> {
    const listing = ++this.#listed;
    this.starts = [];
    this.isListing = ForgeState.hasGameData;
    this.#changed();
    if(!this.isListing) return;
    try{
      await KotOR.ResourceLoader.ProjectFiles?.refresh();
      const starts = listStartingPoints(await this.#tables.effects(), await loadEffectModels());
      if(listing !== this.#listed) return;
      this.starts = starts;
    }catch(e){
      if(listing !== this.#listed) return;
      console.error("TabSpellDesignerState.loadStarts", e);
      this.problem = `The effects could not be listed. ${messageOf(e)}`;
    }
    this.isListing = false;
    this.#changed();
  }

  get #taken(): string[] { return this.starts.map(({ model }) => model); }

  nameProblem(name: string): string | undefined { return effectNameProblem(name, this.#taken); }

  startWithEclipse(): Promise<void> {
    return this.#start("Eclipse", () => startFromEclipse(this.#taken));
  }

  startWithNothing(name: string): Promise<void> {
    return this.#start(name, () => startEmpty(name));
  }

  /** Work on a copy of a game's effect, or on the project's own. */
  startWith({ model, place, isOwn }: StartingPoint): Promise<void> {
    this.place = place;
    return this.#start(model, async () => {
      const own = isOwn ? await ProjectFileSystem.locate(`${model}.mdl`) : undefined;
      return own ?? (await copyModel(model, model.replace(/^v_/i, ""), this.#taken)).path;
    });
  }

  async #start(what: string, make: () => Promise<string>): Promise<void> {
    if(this.isStarting || this.odysseyModel) return;
    this.isStarting = true;
    this.problem = undefined;
    this.#changed();
    try{
      if(!ProjectFileSystem.hasRoot()) throw new Error("Effects are kept in a project. Open one first.");
      const path = await make();
      await KotOR.ResourceLoader.ProjectFiles?.refresh();
      const file = await ProjectFileSystem.openEditorFile(path);
      const reference = file.toReferenceURI();
      const open = ForgeState.tabManager.tabs.find((tab) => tab !== this && tab instanceof TabSpellDesignerState && tab.getFile()?.toReferenceURI() === reference);
      if(open){
        open.show();
        this.remove({ skipUnsavedConfirm: true });
        return;
      }
      this.#isWanted = true;
      this.setEditorFile(file);
      await this.#openFile();
    }catch(e){
      console.error("TabSpellDesignerState.start", e);
      this.problem = `${what} could not be opened. ${messageOf(e)}`;
    }finally{
      this.isStarting = false;
      this.#changed();
    }
  }

  get parts(): EffectPart[] { return this.odysseyModel ? partsOf(this.odysseyModel) : []; }

  get part(): EffectPart | undefined { return this.parts.find(({ node }) => node.name === this.selected); }

  select(name: string | undefined): void {
    this.selected = name;
    this.#changed();
  }

  isMuted(name: string): boolean { return this.#muted.has(name); }
  isSoloed(name: string): boolean { return this.#soloed.has(name); }
  /** Whether a part is not shown here just now. */
  isSilent(name: string): boolean { return this.#muted.has(name) || (this.#soloed.size > 0 && !this.#soloed.has(name)); }

  toggleMuted(name: string): void { this.#toggle(this.#muted, name); }
  toggleSoloed(name: string): void { this.#toggle(this.#soloed, name); }

  /** Show every part again. */
  showAll(): void {
    this.#muted.clear();
    this.#soloed.clear();
    this.#lookChanged();
  }

  #toggle(names: Set<string>, name: string): void {
    if(!names.delete(name)) names.add(name);
    this.#lookChanged();
  }

  /** Add a part under the point that is selected, or to the effect itself. */
  addPart(kind: NewPartKind): void {
    const { part } = this;
    const parent = part?.kind === "point" ? part.node : this.odysseyModel.rootNode;
    this.#editTree("Add part", () => addPart(this.odysseyModel, parent, kind));
  }

  /** Add something ready-made where a part would go, once its pictures are in the project. */
  async addPreset(preset: Preset): Promise<void> {
    if(!(await this.putPictures(preset.pictures ?? []))) return;
    const { part } = this;
    const parent = part?.kind === "point" ? part.node : this.odysseyModel.rootNode;
    this.#editTree(`Add ${preset.name}`, () => preset.add(this.odysseyModel, parent));
  }

  /** Copy pictures that come with Forge into the project. */
  async putPictures(names: readonly string[]): Promise<boolean> {
    try{
      for(const name of names) await putPicture(name);
      return !this.isDestroyed;
    }catch(e){
      console.error("TabSpellDesignerState.putPictures", e);
      this.problem = messageOf(e);
      this.#changed();
      return false;
    }
  }

  /** The pictures of the project that can be changed, since their shapes were kept. */
  shapes: ReadonlySet<string> = new Set();
  /** Goes up when a picture's file changes, so that what shows it looks again. */
  pictureEdits = 0;

  async #listShapes(): Promise<void> {
    this.shapes = await shapeNames();
    if(!this.isDestroyed) this.#changed();
  }

  #pictureSaved(name: string): void {
    void this.#listShapes();
    this.pictureEdits++;
    // In a tab that is hidden, it is there from the next play on.
    if(this.visible && this.odysseyModel && picturesOf(this.odysseyModel).includes(name)) this.#lookChanged();
    else this.#sentAs = undefined;
    this.#changed();
  }

  /** Copy a part evenly around what it hangs on. */
  repeatPart({ node }: EffectPart, ring: Ring): void {
    const { animation } = this;
    if(animation) this.#editTree(`Repeat ${node.name}`, () => repeatAround(this.odysseyModel, animation, node, ring));
  }

  duplicatePart({ node }: EffectPart): void {
    this.#editTree(`Duplicate ${node.name}`, () => {
      const copy = KotOR.duplicateNode(this.odysseyModel, node);
      copyKeys(this.odysseyModel, node, copy);
      return copy;
    });
  }

  removeSelected(): boolean {
    const { part } = this;
    if(part) this.deletePart(part);
    return !!part;
  }

  duplicateSelected(): boolean {
    const { part } = this;
    if(part) this.duplicatePart(part);
    return !!part;
  }

  copySelected(): boolean {
    if(!this.part) return false;
    this.#copied = this.selected;
    return true;
  }

  /** Another of the part that was copied, beside it. */
  paste(): boolean {
    if(this.#copied === undefined) return false;
    const part = this.parts.find(({ node }) => node.name === this.#copied);
    if(part) this.duplicatePart(part);
    else {
      this.problem = `${this.#copied} is not in the effect any more, so it can't be pasted.`;
      this.#changed();
    }
    return true;
  }

  deselect(): boolean {
    if(this.selected === undefined) return false;
    this.select(undefined);
    return true;
  }

  playOrPause(): boolean {
    if(this.stage?.isPlaying) this.togglePause();
    else void this.play();
    return true;
  }

  deletePart({ node }: EffectPart): void {
    const { parent } = node;
    this.#editTree(`Delete ${node.name}`, () => {
      KotOR.deleteNode(this.odysseyModel, node);
      return parent === this.odysseyModel.rootNode ? undefined : parent;
    });
  }

  renameNode(node: KotOR.OdysseyModelNode, name: string): string | undefined {
    const was = node.name;
    const refused = this.editModel(`rename:${node.uuid}`, "Rename part", () => KotOR.renameNode(this.odysseyModel, node, name), "none");
    if(refused) return refused;
    for(const names of [this.#muted, this.#soloed]) if(names.delete(was)) names.add(node.name);
    if(this.selected === was) this.selected = node.name;
    if(this.#copied === was) this.#copied = node.name;
    this.#lookChanged();
    return undefined;
  }

  /** Change which parts there are, and select what `edit` returns. */
  #editTree(label: string, edit: () => KotOR.OdysseyModelNode | undefined): void {
    let after: KotOR.OdysseyModelNode | undefined;
    this.problem = this.editModel(`tree:${++this.#treeEdits}`, label, () => { after = edit(); }, "none");
    if(!this.problem) this.selected = after?.name;
    this.#forgetGone();
    this.#changed();
  }

  #forgetGone(): void {
    const names = new Set(this.parts.map(({ node }) => node.name));
    for(const silent of [this.#muted, this.#soloed]) for(const name of silent) if(!names.has(name)) silent.delete(name);
    if(this.selected !== undefined && !names.has(this.selected)) this.selected = undefined;
  }

  /** The animation whose timing is shown. */
  get animation(): KotOR.OdysseyModelAnimation | undefined {
    const { animations = [] } = this.odysseyModel ?? {};
    return animations.find(({ name }) => name === this.#animation) ?? animations.find(({ name }) => name.toLowerCase() === BEGINS) ?? animations[0];
  }

  setAnimation(name: string): void {
    this.#animation = name;
    this.#changed();
  }

  /** What was dragged, let go. Each time is a step of its own to undo. */
  drop(label: string, edit: () => void, node?: KotOR.OdysseyModelNode): void {
    this.problem = this.editModel(`drag:${++this.#drags}`, label, edit, "look", node);
    this.#changed();
  }

  setHandles(hasHandles: boolean): void {
    this.hasHandles = hasHandles;
    this.#changed();
  }

  /** The panels ask for the animation a node is shown in, which is none here. */
  readonly currentAnimation: undefined = undefined;

  protected override viewState(): ModelView { return { nodeName: this.selected }; }

  protected override async showModel(model: KotOR.OdysseyModel, view?: ModelView): Promise<void> {
    this.odysseyModel = model;
    this.selected = view?.nodeName;
    this.#forgetGone();
    this.#lookChanged();
  }

  protected override modelEdited(_key: string, _redraw: ModelRedraw): void {
    this.#lookChanged();
  }

  /** Whether the effect stays for as long as a script says. */
  get lasts(): boolean { return !!this.odysseyModel && isLasting(this.odysseyModel); }

  setPlace(place: ModelPlace): void {
    this.place = place;
    this.#restart();
  }

  setSeconds(seconds: number): void {
    this.seconds = Math.min(20, Math.max(0.5, seconds));
    this.#restart();
  }

  setRepeat(repeat: boolean): void {
    this.repeat = repeat;
    if(!repeat) clearTimeout(this.#repeating);
    else if(this.stage && !this.stage.isPlaying && this.held === undefined) void this.play();
    this.#changed();
  }

  setSpeed(speed: number): void {
    this.speed = speed;
    this.stage?.setSpeed(speed);
    this.#changed();
  }

  togglePause(): void {
    if(this.#isSeeking){
      this.#goesOn = true;
      return;
    }
    if(!this.stage?.isPlaying) return;
    const { paused, seconds } = this.stage;
    // It stays at this moment through whatever is changed meanwhile.
    this.held = paused ? undefined : seconds;
    this.stage.setPaused(!paused);
  }

  step(): void {
    if(!this.stage?.isPlaying || this.#isSeeking) return;
    this.stage.step();
    this.held = this.stage.seconds;
    this.#changed();
  }

  /** Where the effect is, in seconds since it began. */
  get playhead(): number { return this.held ?? (this.stage?.isPlaying ? this.stage.seconds : 0); }

  /** Where it is in the animation in the timeline, while it is in that one. */
  get playheadHere(): number | undefined {
    const { animation } = this;
    const moment = animation && momentOf(this.odysseyModel, this.playhead, this.seconds);
    return moment?.animation === animation ? moment?.time : undefined;
  }

  /** Show the effect as it is at a moment of the animation in the timeline, and wait there. */
  seek(time: number): void {
    const { animation } = this;
    if(!animation) return;
    this.held = secondsAt(this.odysseyModel, animation, Math.min(animation.length, Math.max(0, time)), this.seconds);
    this.#goesOn = false;
    this.#changed();
    void this.#seek();
  }

  /** One at a time, each to where the playhead is by then: called off halfway, a long drag would never show anything. */
  async #seek(): Promise<void> {
    this.#seekAgain = true;
    if(this.#isSeeking) return;
    this.#isSeeking = true;
    try{
      while(this.#seekAgain && this.held !== undefined && !this.isDestroyed){
        this.#seekAgain = false;
        await this.#show();
      }
    }finally{
      this.#isSeeking = false;
      if(this.#goesOn && this.stage?.paused) this.togglePause();
      this.#goesOn = false;
    }
  }

  /** Show it from the start with what was asked for just now. */
  #restart(): void {
    if(this.stage) this.#showAgain();
    this.#changed();
  }

  #showAgain(): void {
    if(this.held === undefined) void this.#show();
    else void this.#seek();
  }

  get modelName(): string { return KotOR.modelName(this.odysseyModel); }

  /** Have the project's table show this model by an effect of its own. Returns the table and the effect's number. */
  async #giveEffect(isKept: boolean): Promise<{ table: KotOR.TwoDAObject; id: number }> {
    const { effects: path } = await this.#tables.paths();
    const table = await this.#tables.effects();
    const give = (into: KotOR.TwoDAObject) => giveEffect(into, this.modelName, this.place, this.lasts, [...namesByNumber(/^VFX_/).values()]);
    const { id, isChanged } = give(table);
    if(!isKept || !isChanged) return { table, id };
    mustBeSaved(path);
    await this.#tables.changeEffects(give);
    return { table, id };
  }

  /** Save it, give it an effect, and pick that in the Spell Builder. */
  async useInSpell(): Promise<void> {
    if(this.isLeaving) return;
    this.isLeaving = true;
    this.problem = undefined;
    this.#changed();
    try{
      if(!ProjectFileSystem.hasRoot()) throw new Error("Effects are kept in a project. Open one first.");
      if(this.file.unsaved_changes && !(await this.save())) return;
      if(!(await ProjectFileSystem.locate(`${this.modelName}.mdl`))) throw new Error("It is not in the project. Save it there with Save As first.");
      await KotOR.ResourceLoader.ProjectFiles?.refresh();
      const { id } = await this.#giveEffect(true);
      const { TabSpellBuilderState } = await import("@apps/forge/states/tabs/TabSpellBuilderState");
      await TabSpellBuilderState.ShowEffect(id);
    }catch(e){
      console.error("TabSpellDesignerState.useInSpell", e);
      this.problem = `It could not be used in a spell. ${messageOf(e)}`;
    }finally{
      this.isLeaving = false;
      this.#changed();
    }
  }

  /** Every file the effect needs in the game, but for the table: this model as it is now, and what else its effect shows. */
  async #exported(): Promise<{ name: string; bytes: Uint8Array }[]> {
    const { modelName } = this;
    const { mdl, mdx } = KotOR.OdysseyModelBinaryWriter.write(this.odysseyModel, { preferSourceMdl: false, game: this.binaryGame });
    const look = effectWith(await this.#tables.effects(), modelName)?.look;
    const others = [...(look ? [look.head, look.chest, look.feet] : []), ...this.parts.map(({ node }) => chunkOf(node))]
      .map((name) => name.toLowerCase()).filter((name) => name && name !== modelName.toLowerCase());
    const inProject = [];
    for(const name of new Set(others)) if(await ProjectFileSystem.locate(`${name}.mdl`)) inProject.push(...await filesOfModel(name));
    const paths = new Set([...await filesOfPictures(picturesOf(this.odysseyModel)), ...inProject]);
    const rest = await Promise.all([...paths].map(async (path) => ({ name: fileName(path), bytes: await ProjectFileSystem.readFile(path) })));
    // The model comes after what it draws with.
    return [...rest, { name: `${modelName}.mdx`, bytes: mdx }, { name: `${modelName}.mdl`, bytes: mdl }];
  }

  /** What to look at before it is exported, and the files that would go. */
  async checkExport(): Promise<{ problems: EffectProblem[]; files: string[] }> {
    if(!ProjectFileSystem.hasRoot()) throw new Error("Effects are kept in a project. Open one first.");
    const [pictures, files] = await Promise.all([lookUpPictures(picturesOf(this.odysseyModel)), this.#exported()]);
    return { problems: checkEffect(this.odysseyModel, this.modelName, (name) => pictures.get(name) ?? {}), files: [...files.map(({ name }) => name), "visualeffects.2da"] };
  }

  /** Ask for a folder, and see what an export would do there. Nothing when none was picked. */
  async planExport(): Promise<EffectExport | undefined> {
    const target = await promptForDirectory("Override");
    if(!target) return undefined;
    const folder: ExportFolder = {
      name: target.type === "electron" ? target.path : target.handle.name,
      list: () => listFiles(target),
      read: (name) => readFile(name, target),
      write: (name, bytes) => writeFile(name, bytes, target),
    };
    const { table, id } = await this.#giveEffect(false);
    return { folder, plan: await planExport(folder, await this.#exported(), table, id, this.modelName) };
  }

  /** Do what was planned. Returns how many files were written. */
  async writeExport({ folder, plan }: EffectExport): Promise<number> {
    // The project keeps the number, so that it is the same next time.
    await this.#giveEffect(true);
    return writeExport(folder, plan);
  }

  /** From the start. */
  play(): Promise<void> {
    this.held = undefined;
    return this.#show();
  }

  async #show(): Promise<void> {
    const asked = ++this.#asked;
    clearTimeout(this.#repeating);
    this.problem = undefined;
    this.#isWanted = true;
    this.#changed();
    // What was asked for meanwhile plays once the stage is there.
    if(!this.odysseyModel || !this.#host || this.isOpening) return;
    try{
      if(!this.stage && !(await this.#openStage())) return;
      if(asked !== this.#asked) return void this.#showAgain();
      this.#isWanted = false;
      const { table, id } = await this.#makeTable();
      const effect = loadEffects(table).find((each) => each.id === id);
      const shown = { name: "Preview", layers: [{ id: 0, ...layerFrom({ effect }, { on: "target", at: 0, seconds: this.seconds }) }] };
      const { ok, ncs, problems } = await compileNssSource(writeSpellScript(shown), { includes: new SpellIncludes(shown) });
      if(!ok || !ncs) throw new Error(problems.map(({ message }) => message).join(" "));
      if(asked !== this.#asked || !this.stage) return;
      this.#send();
      this.stage.setTables({ effects: table.toExportBuffer() });
      this.#pausedByHiding = false;
      if(this.held === undefined) this.stage.play(ncs);
      else await this.stage.playTo(ncs, this.held);
      if(!this.visible) this.#hidden();
    }catch(e){
      if(asked !== this.#asked) return;
      console.error("TabSpellDesignerState.play", e);
      this.#isWanted = false;
      this.problem = messageOf(e);
    }
    this.#changed();
  }

  /** The table of effects with this one in it. No file has it. */
  async #makeTable(): Promise<{ table: KotOR.TwoDAObject; id: number }> {
    const table = await this.#tables.effects();
    const id = addLook(table, { ...EMPTY_LOOK, name: "Designer Preview", lasts: this.lasts, [this.place]: KotOR.modelName(this.odysseyModel) });
    return { table, id };
  }

  /** Give the stage the model as it is now, unless it has it. It shows from the next play on. */
  #send(): void {
    clearTimeout(this.#settling);
    const name = KotOR.modelName(this.odysseyModel);
    if(!this.stage || this.#sentAs === name) return;
    if(this.#lastSent && this.#lastSent !== name) this.stage.setModel(this.#lastSent);
    this.stage.setModel(name, withSilent(this.odysseyModel, (part) => this.isSilent(part)));
    this.#sentAs = this.#lastSent = name;
  }

  /** What there is to see is another. One that loops shows it the next time round, one that is over plays again. */
  #lookChanged(): void {
    this.#sentAs = undefined;
    clearTimeout(this.#settling);
    if(this.stage) this.#settling = setTimeout(() => this.#showChange(), SETTLE_MS);
    this.#changed();
  }

  #showChange(): void {
    if(!this.stage) return;
    const { isPlaying } = this.stage;
    // Its name or how it plays may be new too, so that needs more than the model.
    if(!isPlaying || this.held !== undefined || KotOR.modelName(this.odysseyModel) !== this.#lastSent){
      this.#showAgain();
      return;
    }
    try{
      this.#send();
      this.problem = undefined;
    }catch(e){
      console.error("TabSpellDesignerState.showChange", e);
      this.problem = `This can't be shown. ${messageOf(e)}`;
    }
    this.#changed();
  }

  async #openStage(): Promise<boolean> {
    this.isOpening = true;
    this.#changed();
    // Loading a module gives the game the keyboard; whoever had it goes on with it.
    const focused = document.activeElement;
    try{
      const stage = await openStage(this, this.#host!, {});
      if(this.isDestroyed || !this.#host){
        stage.close();
        leaveStage(this);
        return false;
      }
      this.stage = stage;
      this.#sentAs = this.#lastSent = undefined;
      stage.watchTarget();
      stage.setSpeed(this.speed);
      stage.onChange = () => this.#changed();
      stage.onEnd = () => this.#again();
      return true;
    }finally{
      this.isOpening = false;
      if(focused instanceof HTMLElement && focused.isConnected && this.visible) focused.focus({ preventScroll: true });
      this.#changed();
    }
  }

  #again(): void {
    if(!this.repeat || !this.visible || this.held !== undefined) return;
    clearTimeout(this.#repeating);
    this.#repeating = setTimeout(() => void this.play(), REPEAT_MS);
  }

  /** Lets the game go, for something else that needs it. */
  closeStage(): void {
    this.#asked++;
    clearTimeout(this.#settling);
    clearTimeout(this.#repeating);
    this.#pausedByHiding = false;
    this.#isWanted = false;
    this.held = undefined;
    this.stage?.close();
    this.stage = undefined;
    this.#sentAs = this.#lastSent = undefined;
    leaveStage(this);
    this.#changed();
  }

  #hidden(): void {
    clearTimeout(this.#repeating);
    if(!this.stage) return;
    if(this.stage.isPlaying && !this.stage.paused){
      this.stage.setPaused(true);
      this.#pausedByHiding = true;
    }
    this.stage.setShown(false);
  }

  #shown(): void {
    this.stage?.setShown(true);
    if(this.#pausedByHiding) this.stage?.setPaused(false);
    else if(this.stage && !this.stage.isPlaying) this.#again();
    this.#pausedByHiding = false;
    // A project may have been opened, or an effect made, since.
    if(!this.odysseyModel) void this.loadStarts();
    void this.#listShapes();
  }

  #changed(): void {
    this.onChange?.();
  }

  protected override onRemoved(): void {
    ForgeState.removeEventListener("onGameDataChanged", this.#onGameData);
    ForgeState.removeEventListener("onScriptNamesReady", this.#onGameData);
    this.#stopHearing();
    this.closeStage();
  }
}
