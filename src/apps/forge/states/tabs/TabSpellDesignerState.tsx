import React from "react";
import * as KotOR from "@apps/forge/KotOR";
import { mustBeSaved } from "@apps/forge/combat-sim/editorsOf";
import { ProjectTables } from "@apps/forge/combat-sim/ProjectTables";
import { TabSpellDesigner } from "@apps/forge/components/tabs/tab-spell-designer/TabSpellDesigner";
import { EditorFile } from "@apps/forge/EditorFile";
import { FileLocationType } from "@apps/forge/enum/FileLocationType";
import { promptForDirectory } from "@apps/forge/helpers/AssetExtraction";
import { exportFolder, type ExportFolder } from "@apps/forge/helpers/exportFolder";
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
import { goesToSomeone } from "@apps/forge/spell-designer/reach";
import { checkEffect, chunkOf, type EffectProblem } from "@apps/forge/spell-designer/checkEffect";
import { copyKeys, momentOf, secondsAt } from "@apps/forge/spell-designer/curves";
import { loadEffectFile, saveEffectFile } from "@apps/forge/spell-designer/effectFile";
import { copyLayer } from "@apps/forge/spell-designer/copyLayer";
import { cloneModel, deleteLayer, duplicateLayer, findLayer, moveLayer, placeLayer, placeOf, renameLayer, swapLayer, type Place } from "@apps/forge/spell-designer/editLayers";
import { effectWith, giveEffect, planExport, writeExport, type ExportPlan } from "@apps/forge/spell-designer/exportEffect";
import { beginLayers, findLayers, matchLayers, partsIn, pointOf, renameInLayers, type Layer, type LayerCame, type LayeredEffect, type LayerSettings } from "@apps/forge/spell-designer/layers";
import { changeLength, changeSettings, layerAsCame, particlePictures, takeUpChanges, tintsOf, type PictureTint } from "@apps/forge/spell-designer/layerSettings";
import { listStartingPoints, type StartingPoint } from "@apps/forge/spell-designer/listStartingPoints";
import { lookUpModels, lookUpPictures } from "@apps/forge/spell-designer/loadPictures";
import { addPart, BEGINS, isLasting, partsOf, picturesOf, withSilent, type EffectPart, type NewPartKind } from "@apps/forge/spell-designer/parts";
import { repeatAround, type Ring } from "@apps/forge/spell-designer/paths";
import { filmPiece } from "@apps/forge/spell-designer/filmPiece";
import type { Piece } from "@apps/forge/spell-designer/pieces";
import type { Preset } from "@apps/forge/spell-designer/presets";
import { coloredOf, putTints, removeTints, unusedInProject } from "@apps/forge/spell-designer/putTints";
import { onPictureSaved, shapeNames } from "@apps/forge/spell-designer/shapes";
import { startFromStarter } from "@apps/forge/spell-designer/startFromStarter";
import type { Starter } from "@apps/forge/spell-designer/starters";
import { effectNameProblem, freeEffectName, startEmpty, startFromEclipse, putPicture } from "@apps/forge/spell-designer/startEffect";
import type { Template } from "@apps/forge/spell-designer/templates";
import { onlyLayer, putTemplate, takeBack, takeTemplate, type PutFile, type ReadyTemplate } from "@apps/forge/spell-designer/useTemplate";
import { tintedName } from "@apps/forge/spell-designer/tints";
import { notifyError } from "@apps/forge/messages/ForgeMessages";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { ModelFileTabState, type ModelRedraw, type ModelView } from "@apps/forge/states/tabs/ModelFileTabState";

/** Between one play and the next, while they repeat. */
const REPEAT_MS = 500;
/** A slider or a color being dragged is shown once it rests this long. */
const SETTLE_MS = 120;
/** How long nothing has to change before it is looked over. */
const CHECK_MS = 500;
/** Meters that two people on the stage can be from one another. */
export const APART_LIMITS = [2, 10] as const;
/** Going through a list with the arrow keys shows what one rests on. */
const TRY_MS = 150;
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

/** The layers go along with the model through undo. */
interface DesignerView extends ModelView { effect?: LayeredEffect; layer?: string }

/** Puts something into an effect, the one that is open or a copy of it to look at. Returns the name of the layer to select. */
type LayerEdit = (model: KotOR.OdysseyModel, effect: LayeredEffect) => string | undefined;

/** What it takes to put a piece into an effect. */
type ToAdd = Pick<Piece, "from" | "layer" | "pictures" | "template">;

/** A piece being looked for, to add or to put in place of a layer. */
export interface Picking {
  instead?: string;
  /** Seconds in, where the playhead was. What is added begins there. */
  at: number;
}

/** Makes the models that spells show: particles, lights and shapes, played by the real engine as they are changed. */
export class TabSpellDesignerState extends ModelFileTabState<DesignerView> implements EditKeys {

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
  /** The layer looked at. Without one it is the effect as a whole. */
  selectedLayer?: string;
  /** Its parts are shown, or all there are without a layer, and not the layers. */
  isInParts = false;
  /** The part looked at. */
  selected?: string;
  /** There while the gallery is open. */
  picking?: Picking;
  /** The piece that is shown on the stage as if it were in the effect, by its key. */
  tried?: string;
  /** Where on someone it is shown. */
  place: ModelPlace = "feet";
  /** How long an effect that lasts is shown, in seconds. */
  seconds = 4;
  repeat = true;
  /** Meters to the second person, while there is one to be seen. */
  apart = 5;
  /** What will not be in the game as it was meant, as of a moment ago. */
  problems: EffectProblem[] = [];
  speed = 1;
  /** Whether the stage has handles to move, aim and widen the selected part. */
  hasHandles = true;
  /** Seconds in, where the playhead was put or the effect was paused. A change shows there. */
  held?: number;
  stage?: KotOR.SpellStage;
  isOpening = false;

  /** The layers, once one was changed or the effect's file told of them. Until then they are found in the model. */
  #effect?: LayeredEffect;
  /** One at a time, as each color has its own pictures to draw first. */
  #coloring: Promise<void> = Promise.resolve();
  /** Pictures drawn for a color that no saved effect has yet. */
  readonly #drawn = new Set<string>();
  /** Those the saved effect has. */
  #savedTints: string[] = [];

  /** Whether someone it goes to is shown, once that was chosen. */
  #isToSomeone?: boolean;
  /** How far apart the two are that the camera looks at. It looks at one alone without it. */
  #framed?: number;
  #checking?: ReturnType<typeof setTimeout>;
  /** Counts the checks, so that an older one does not come after a newer. */
  #checks = 0;

  /** The effect with the piece that is tried in it. */
  #trial?: KotOR.OdysseyModel;
  /** Files that are in the project for a template that is only looked at. */
  readonly #put = new Map<string, PutFile>();
  /** Names of files that an effect has from a template, in any tab. Another tab that only looks at the same leaves them there. */
  static readonly #added = new Set<string>();
  #putting: Promise<unknown> = Promise.resolve();
  #trying?: ReturnType<typeof setTimeout>;
  #tries = 0;

  /** The part that was copied, by name. */
  #copied?: string;
  /** The layer that was copied last, in any effect, and that effect as it was then. */
  static #copiedLayer?: { from: KotOR.OdysseyModel; layer: Layer; tab: TabSpellDesignerState };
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
      const model = await this.readModelFiles(this.file, response);
      await this.showModel(model, { effect: await this.#readLayers(model) });
    });
  }

  /** Where the effect is in the project, when it is in it. */
  get #projectPath(): string | undefined {
    const path = this.file.getPath();
    if(!path || this.file.archive_path) return undefined;
    if(this.file.useProjectFileSystem) return EditorFile.normalizeReferenceSegment(path);
    const root = EditorFile.normalizeReferenceSegment(ProjectFileSystem.rootDirectoryPath);
    const place = EditorFile.normalizeReferenceSegment(path);
    return root && place.toLowerCase().startsWith(`${root.toLowerCase()}/`) ? place.slice(root.length + 1) : undefined;
  }

  /** The layers the effect's file tells of, as far as they still fit the model. */
  async #readLayers(model: KotOR.OdysseyModel): Promise<LayeredEffect | undefined> {
    this.#savedTints = [];
    const path = this.#projectPath;
    if(!path) return undefined;
    try{
      const file = await loadEffectFile(path);
      if(!file) return undefined;
      const { tints, ...effect } = file;
      this.#savedTints = tints;
      matchLayers(model, effect);
      takeUpChanges(model, effect);
      return effect;
    }catch(e){
      console.error("TabSpellDesignerState.readLayers", e);
      notifyError(`The layers of ${this.tabName} could not be read, so they were found anew. Saving a change to one replaces them. ${messageOf(e)}`);
      return undefined;
    }
  }

  /** What the effect is made of, each to be changed as one. */
  get layers(): readonly Layer[] { return this.#effect?.layers ?? (this.odysseyModel ? findLayers(this.odysseyModel) : []); }

  layerWith(part: string): Layer | undefined {
    return this.layers.find((layer) => partsIn(this.odysseyModel, layer).some(({ name }) => name === part));
  }
  get layer(): Layer | undefined { return this.selectedLayer === undefined ? undefined : this.layers.find(({ name }) => name === this.selectedLayer); }

  selectLayer(name: string | undefined): void {
    this.selectedLayer = name;
    this.selected = undefined;
    this.#changed();
  }

  /** Look at the parts of a layer, or at all there are. */
  openParts(layer?: string): void {
    this.selectedLayer = layer;
    this.selected = undefined;
    this.isInParts = true;
    this.#changed();
  }

  closeParts(): void {
    this.selected = undefined;
    this.isInParts = false;
    this.#changed();
  }

  /** The parts that are looked at: those of a layer, or all. */
  get shownParts(): EffectPart[] {
    const { layer } = this;
    if(!layer) return this.parts;
    const own = new Set(partsIn(this.odysseyModel, layer));
    return this.parts.filter(({ node }) => own.has(node));
  }

  /**
   * Do something to the layers, as a step to undo. Steps with the same `key` right after one another are one.
   * Until now they may only have been found, so it makes them.
   */
  #editLayers(label: string, edit: LayerEdit, key = `layers:${++this.#treeEdits}`): boolean {
    let after: string | undefined;
    this.problem = super.editModel(key, label, () => {
      const effect = this.#effect ? structuredClone(this.#effect) : { layers: beginLayers(this.odysseyModel) };
      after = edit(this.odysseyModel, effect);
      this.#effect = effect;
    }, "none");
    if(!this.problem) this.selectedLayer = after;
    this.#forgetGone();
    this.#changed();
    return !this.problem;
  }

  /** Draw the copies of pictures that these settings need, and tell which of them have a color of their own. */
  async #draw(came: LayerCame, settings: LayerSettings): Promise<string[] | undefined> {
    if(!settings.color && !settings.endColor) return undefined;
    const colored = await coloredOf(particlePictures(came));
    for(const made of await putTints(tintsOf(came, { ...settings, colored }))) this.#drawn.add(made);
    return colored;
  }

  /** Change settings of a layer, by its name. One that is undefined is as the layer came again. With `isStep` it is undone by itself. */
  async changeLayer(name: string, settings: Partial<LayerSettings>, isStep = false): Promise<void> {
    if(!("color" in settings) && !("endColor" in settings)) return this.#changeLayer(name, settings, isStep);
    const change = this.#coloring.then(async () => {
      const layer = this.layers.find((each) => each.name === name);
      if(!layer || this.isDestroyed) return;
      try{
        const came = layer.came ?? layerAsCame(this.odysseyModel, layer);
        const colored = await this.#draw(came, { ...layer.settings, ...settings });
        if(!this.isDestroyed) this.#changeLayer(name, { ...settings, colored }, isStep);
      }catch(e){
        console.error("TabSpellDesignerState.changeLayer", e);
        this.problem = `The color could not be changed. ${messageOf(e)}`;
        this.#changed();
      }
    });
    this.#coloring = change;
    return change;
  }

  #changeLayer(name: string, settings: Partial<LayerSettings>, isStep: boolean): void {
    const { selectedLayer } = this;
    this.#editLayers(`Change ${name}`, (model, effect) => {
      changeSettings(model, effect, findLayer(effect, name), settings);
      return selectedLayer;
    }, isStep ? undefined : `layer:${name}:${Object.keys(settings).join()}`);
  }

  renameLayer(name: string, to: string): string | undefined {
    if(name === to.trim()) return undefined;
    if(!this.#editLayers(`Rename ${name}`, (_, effect) => {
      renameLayer(effect, name, to);
      return to.trim();
    })){
      const refused = this.problem;
      this.problem = undefined;
      return refused;
    }
    return undefined;
  }

  deleteLayer(name: string): void {
    this.#editLayers(`Delete ${name}`, (model, effect) => {
      const at = effect.layers.findIndex((each) => each.name === name);
      deleteLayer(model, effect, name);
      // The next one, so that a few can go one after the other.
      return effect.layers[Math.min(at, effect.layers.length - 1)]?.name;
    });
  }

  duplicateLayer(name: string): void {
    this.#editLayers(`Duplicate ${name}`, (model, effect) => duplicateLayer(model, effect, name).name);
  }

  /** Put a layer elsewhere in the order. */
  moveLayer(name: string, to: number): void {
    const at = this.layers.findIndex((each) => each.name === name);
    if(at < 0 || to < 0 || to >= this.layers.length || to === at) return;
    this.#editLayers(`Move ${name}`, (model, effect) => {
      moveLayer(model, effect, name, to);
      return name;
    });
  }

  placeOfLayer(layer: Layer): Place { return placeOf(this.odysseyModel, layer); }

  /** Put a layer somewhere else. Places are from where it came, in meters. */
  placeLayer(name: string, place: Place, isStep = false): void {
    this.#editLayers(`Move ${name}`, (model, effect) => {
      placeLayer(model, effect, name, place);
      return name;
    }, isStep ? undefined : `place:${name}`);
  }

  /** Whether the length of an animation is that of the layers, which stay as they are when it changes. */
  #isLayered(animation: KotOR.OdysseyModelAnimation): boolean { return !this.isInParts && !this.lasts && animation.name.toLowerCase() === BEGINS; }

  /** Have an animation be this long. In layers it stays long enough for them, and elsewhere what comes after the end goes. */
  setLength(animation: KotOR.OdysseyModelAnimation, seconds: number, isStep = false): void {
    const label = `Length of ${animation.name}`;
    const key = `length:${animation.name}`;
    const { selectedLayer } = this;
    if(this.#isLayered(animation)) this.#editLayers(label, (model, effect) => {
      changeLength(model, effect, seconds);
      return selectedLayer;
    }, isStep ? undefined : key);
    else if(isStep) this.drop(label, () => KotOR.setAnimationTiming(animation, { length: seconds }));
    else this.problem = this.editModel(key, label, () => KotOR.setAnimationTiming(animation, { length: seconds }), "none");
  }

  /** The parts of a layer that can be seen, by name. */
  #seenIn(layer: Layer): string[] {
    const own = new Set(partsIn(this.odysseyModel, layer));
    return this.parts.filter(({ node, kind }) => own.has(node) && kind !== "point" && kind !== "end" && kind !== "other").map(({ node }) => node.name);
  }

  isLayerIn(which: "muted" | "soloed" | "silent", layer: Layer): boolean {
    const names = this.#seenIn(layer);
    const test = { muted: (name: string) => this.isMuted(name), soloed: (name: string) => this.isSoloed(name), silent: (name: string) => this.isSilent(name) }[which];
    return names.length > 0 && names.every(test);
  }

  toggleLayer(which: "muted" | "soloed", layer: Layer): void {
    const names = which === "muted" ? this.#muted : this.#soloed;
    const isOn = this.isLayerIn(which, layer);
    for(const name of this.#seenIn(layer)) if(isOn) names.delete(name);
      else names.add(name);
    this.#lookChanged();
  }

  /** Look for a piece to add, or for one to have in place of a layer. */
  openGallery(instead?: string): void {
    const { held } = this;
    this.picking = { instead, at: held === undefined ? 0 : this.playheadHere ?? 0 };
    this.#changed();
  }

  closeGallery(): void {
    if(!this.picking) return;
    const { at } = this.picking;
    const wasTrying = this.#trial;
    this.#endTrial();
    this.picking = undefined;
    if(wasTrying && at > 0) this.seek(at);
    else if(wasTrying && this.stage) void this.play();
    this.#changed();
  }

  /** Have the effect on the stage without the piece that was looked at. The gallery stays open. */
  stopTrying(): void {
    if(!this.tried) return;
    const wasTrying = this.#trial;
    this.#endTrial();
    if(wasTrying && this.stage) void this.play();
    this.#changed();
  }

  #endTrial(adding?: string): void {
    if(!adding || adding !== this.tried) this.#takeBack();
    this.#tries++;
    clearTimeout(this.#trying);
    this.tried = undefined;
    if(this.#trial) this.#sentAs = undefined;
    this.#trial = undefined;
  }

  /** Get a piece ready to go into the effect: its pictures are put into the project. */
  async #prepare({ pictures, template, ...piece }: ToAdd, { instead, at }: Picking, isKept = false): Promise<LayerEdit> {
    for(const picture of pictures ?? []) await putPicture(picture);
    const { from, layer } = template ? await this.#putTemplate(template, isKept) : piece;
    const was = this.layers.find(({ name }) => name === instead);
    if(was){
      const colored = await this.#draw(layerAsCame(from, layer), was.settings);
      return (model, effect) => swapLayer(model, effect, was.name, from, layer, colored).name;
    }
    // A script says when one that lasts is over, so nothing in it has a time.
    return (model, effect) => copyLayer(from, layer, model, effect, isLasting(model) ? {} : { starts: at }).name;
  }

  /** Put a template's files into the project, one template at a time. */
  #putTemplate(template: Template, isKept: boolean): Promise<ReadyTemplate> {
    const putting = this.#putting.then(async () => {
      const ready = await putTemplate(template);
      if(isKept) for(const name of ready.uses) TabSpellDesignerState.#added.add(name);
      for(const file of ready.put) this.#put.set(file.path, file);
      return ready;
    });
    this.#putting = putting.catch((): undefined => undefined);
    return putting;
  }

  /** Take the files of templates that were only looked at out of the project again. */
  #takeBack(): void {
    this.#putting = this.#putting.then(async () => {
      if(!this.#put.size) return;
      const put = [...this.#put.values()];
      this.#put.clear();
      try{
        await takeBack(put, (name) => TabSpellDesignerState.#added.has(name));
      }catch(e){
        console.error("TabSpellDesignerState.takeBack", e);
      }
    });
  }

  /** What a layer is now, to keep as a template. `name` is what it will be called. */
  async takeTemplate(layer: string, name: string): Promise<Template> {
    await this.#coloring;
    const { model, layer: alone } = onlyLayer(this.odysseyModel, this.layers, layer);
    const template = await takeTemplate(model, alone, name);
    try{
      const still = await filmPiece({ key: "template", name, about: "", type: alone.type, source: "project", others: 0, from: model, layer: alone });
      if(still) template.still = new Uint8Array(await still.arrayBuffer());
    }catch(e){
      // It is as good without a picture.
      console.warn("TabSpellDesignerState.takeTemplate", e);
    }
    return template;
  }

  /** Show a piece as if it were in the effect, which stays as it is. */
  tryPiece(piece: Piece): void {
    const { picking } = this;
    if(!picking || this.tried === piece.key) return;
    this.#endTrial();
    this.tried = piece.key;
    const tries = this.#tries;
    this.#changed();
    this.#trying = setTimeout(async () => {
      try{
        const put = await this.#prepare(piece, picking);
        if(tries !== this.#tries || this.isDestroyed) return;
        const trial = cloneModel(this.odysseyModel);
        const effect = this.#effect ? structuredClone(this.#effect) : { layers: beginLayers(trial) };
        put(trial, effect);
        this.#trial = trial;
        this.#sentAs = undefined;
        void this.play();
      }catch(e){
        if(tries !== this.#tries) return;
        console.error("TabSpellDesignerState.tryPiece", e);
        this.problem = `${piece.name} can't be shown. ${messageOf(e)}`;
        this.#changed();
      }
    }, TRY_MS);
  }

  /** Put a piece into the effect, and close the gallery. */
  async addPiece(piece: Piece): Promise<void> {
    const { picking } = this;
    if(!picking) return;
    // What it put in the project for a look is what it needs there.
    this.#endTrial(piece.key);
    this.picking = undefined;
    await this.#putPiece(piece, picking, picking.instead ? `Swap ${picking.instead}` : `Add ${piece.layer.name}`);
  }

  async #putPiece(piece: ToAdd, picking: Picking, label: string): Promise<void> {
    try{
      const put = await this.#prepare(piece, picking, true);
      if(this.isDestroyed) return;
      this.held = undefined;
      this.#put.clear();
      if(!this.#editLayers(label, put)) return;
      void this.play();
    }catch(e){
      console.error("TabSpellDesignerState.putPiece", e);
      this.#takeBack();
      this.problem = messageOf(e);
      this.#changed();
    }
  }

  /** What is done to the parts themselves is how their layer is from then on. */
  override editModel(key: string, label: string, edit: () => void, redraw: ModelRedraw, node?: KotOR.OdysseyModelNode): string | undefined {
    return super.editModel(key, label, () => {
      // One whose parts are worked on stays a layer, whatever they look like by then.
      if(this.isInParts && this.selectedLayer !== undefined) this.#effect ??= { layers: beginLayers(this.odysseyModel) };
      edit();
      if(!this.#effect) return;
      matchLayers(this.odysseyModel, this.#effect);
      takeUpChanges(this.odysseyModel, this.#effect);
    }, redraw, node);
  }

  protected override renameModel(name: string): void {
    const names = this.parts.map(({ node }) => ({ node, was: node.name }));
    super.renameModel(name);
    if(this.#effect) for(const { node, was } of names) if(node.name !== was) renameInLayers(this.#effect, was, node.name);
  }

  /** The pictures its layers need in another color. */
  get #tints(): PictureTint[] { return (this.#effect?.layers ?? []).flatMap(({ came, settings }) => (came ? tintsOf(came, settings) : [])); }

  /** Take pictures out of the project that were drawn for a color nobody kept. Undo draws them again. */
  async #removeUnused(was: readonly string[] = []): Promise<void> {
    const unused = [...new Set([...this.#drawn, ...was])].filter((name) => !this.#savedTints.includes(name));
    this.#drawn.clear();
    try{
      await removeTints(await unusedInProject(unused));
    }catch(e){
      console.error("TabSpellDesignerState.removeUnused", e);
    }
  }

  /** Undo can bring back a color whose pictures were taken away. */
  #drawAgain(): void {
    const tints = this.#tints;
    if(!tints.length) return;
    this.#coloring = this.#coloring.then(async () => {
      if(this.isDestroyed) return;
      try{
        const made = await putTints(tints);
        for(const name of made) this.#drawn.add(name);
        if(made.length) this.#lookChanged();
      }catch(e){
        console.error("TabSpellDesignerState.drawAgain", e);
      }
    });
  }

  override async save(): Promise<boolean> {
    await this.#coloring;
    return (await super.save()) && this.#saveLayers();
  }

  override async saveAs(): Promise<boolean> {
    await this.#coloring;
    return (await super.saveAs()) && this.#saveLayers();
  }

  /** Keep the layers beside the model that was just saved. */
  async #saveLayers(): Promise<boolean> {
    if(!this.#effect) return true;
    const path = this.#projectPath;
    if(!path){
      notifyError(`${this.tabName} was saved, but the settings of its layers are only kept in a project. Save it there to change them again later.`);
      return true;
    }
    const was = this.#savedTints;
    const needed = this.#tints;
    const tints = [...new Set(needed.map(({ picture, color }) => tintedName(picture, color)))];
    try{
      // Another effect may have taken some away since.
      await putTints(needed);
      await saveEffectFile(path, { ...this.#effect, tints });
      this.#savedTints = tints;
      await this.#removeUnused(was);
      return true;
    }catch(e){
      console.error("TabSpellDesignerState.saveLayers", e);
      this.file.unsaved_changes = true;
      notifyError(`${this.tabName} was saved, but its layers were not. ${messageOf(e)}`);
      return false;
    }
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

  /** Make one of the effects that come with Forge, from its layers. */
  startWithStarter(starter: Starter): Promise<void> {
    return this.#start(starter.name, () => startFromStarter(starter, this.#taken));
  }

  /** Make one that has nothing in it, and look for the first piece. */
  async startWithNothing(name: string): Promise<void> {
    await this.#start(name, () => startEmpty(name));
    if(this.odysseyModel && !this.parts.length) this.openGallery();
  }

  /** A name for a new effect that none has. */
  get freeName(): string { return freeEffectName("v_neweffect", this.#taken); }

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
    this.#editTree("Add part", () => addPart(this.odysseyModel, this.#holdsNew(), kind));
  }

  /** What a new part hangs on. In a layer that is its point, which it gets if it has none. */
  #holdsNew(): KotOR.OdysseyModelNode {
    const { part, selectedLayer } = this;
    if(part?.kind === "point") return part.node;
    if(!this.isInParts || selectedLayer === undefined || !this.#effect) return this.odysseyModel.rootNode;
    return pointOf(this.odysseyModel, findLayer(this.#effect, selectedLayer)) ?? this.odysseyModel.rootNode;
  }

  /** Hang a part on another, or put it elsewhere among those beside it. It stays where it is on the stage. */
  movePart({ node }: EffectPart, parent: KotOR.OdysseyModelNode, index?: number): void {
    this.#editTree(`Move ${node.name}`, () => {
      KotOR.reparentNode(this.odysseyModel, node, parent, index);
      return node;
    });
  }

  /** Add something ready-made where a part would go, once its pictures are in the project. */
  async addPreset(preset: Preset): Promise<void> {
    if(!(await this.putPictures(preset.pictures ?? []))) return;
    this.#editTree(`Add ${preset.name}`, () => preset.add(this.odysseyModel, this.#holdsNew()));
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
    const { part, layer } = this;
    if(part) this.deletePart(part);
    else if(layer && !this.isInParts) this.deleteLayer(layer.name);
    else return false;
    return true;
  }

  duplicateSelected(): boolean {
    const { part, layer } = this;
    if(part) this.duplicatePart(part);
    else if(layer && !this.isInParts) this.duplicateLayer(layer.name);
    else return false;
    return true;
  }

  copySelected(): boolean {
    const { part, layer } = this;
    if(part){
      this.#copied = this.selected;
      TabSpellDesignerState.#copiedLayer = undefined;
    }else if(layer && !this.isInParts){
      this.#copied = undefined;
      TabSpellDesignerState.#copiedLayer = { from: cloneModel(this.odysseyModel), layer: structuredClone(layer), tab: this };
    }else return false;
    return true;
  }

  /** Another of what was copied: a part beside it, or a layer, which can be from another effect. */
  paste(): boolean {
    const copied = TabSpellDesignerState.#copiedLayer;
    if(copied && !this.isInParts){
      const { from, layer, tab } = copied;
      if(tab === this && this.layers.some(({ name }) => name === layer.name)) this.duplicateLayer(layer.name);
      else void this.#putPiece({ from, layer: { ...layer, settings: {}, came: undefined } }, { at: this.held === undefined ? 0 : this.playheadHere ?? 0 }, `Paste ${layer.name}`);
      return true;
    }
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
    if(this.picking) this.closeGallery();
    else if(this.selected !== undefined) this.select(undefined);
    else if(this.isInParts) this.closeParts();
    else if(this.selectedLayer !== undefined) this.selectLayer(undefined);
    else return false;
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
    const refused = this.editModel(`rename:${node.uuid}`, "Rename part", () => {
      KotOR.renameNode(this.odysseyModel, node, name);
      if(this.#effect) renameInLayers(this.#effect, was, node.name);
    }, "none");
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
    if(this.selectedLayer === undefined || this.layer) return;
    this.selectedLayer = undefined;
    this.isInParts = false;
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

  protected override viewState(): DesignerView { return { nodeName: this.selected, effect: structuredClone(this.#effect), layer: this.selectedLayer }; }

  protected override async showModel(model: KotOR.OdysseyModel, view?: DesignerView): Promise<void> {
    this.odysseyModel = model;
    // A step of undo can be come back to, so its own are left as they are.
    this.#effect = structuredClone(view?.effect);
    this.selectedLayer = view?.layer;
    this.#endTrial();
    this.picking = undefined;
    this.#drawAgain();
    this.selected = view?.nodeName;
    this.#forgetGone();
    this.#lookChanged();
  }

  protected override modelEdited(_key: string, _redraw: ModelRedraw): void {
    this.#lookChanged();
  }

  /** Whether the effect stays for as long as a script says. */
  get lasts(): boolean { return !!this.odysseyModel && isLasting(this.odysseyModel); }

  /** Whether the stage shows a second person in front of who the effect is on. Beams and jets have one unless it was turned off. */
  get isToSomeone(): boolean { return this.#isToSomeone ?? (!!this.odysseyModel && goesToSomeone(this.#trial ?? this.odysseyModel)); }
  setToSomeone(isToSomeone: boolean): void {
    this.#isToSomeone = isToSomeone;
    this.#restart();
  }
  setApart(apart: number): void {
    const [least, most] = APART_LIMITS;
    this.apart = Math.min(most, Math.max(least, apart));
    this.#restart();
  }

  /** How far apart the two should be seen, if both should. */
  get #apart(): number | undefined { return this.isToSomeone ? this.apart : undefined; }
  #frame(): void {
    const apart = this.#apart;
    if(!this.stage || apart === this.#framed) return;
    this.#framed = apart;
    if(apart === undefined) this.stage.watchTarget();
    else this.stage.watchBoth(apart);
  }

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

  async #findProblems(): Promise<EffectProblem[]> {
    const chunks = [...new Set(this.parts.map(({ node }) => chunkOf(node)).filter(Boolean))];
    const [pictures, models] = await Promise.all([lookUpPictures(picturesOf(this.odysseyModel)), lookUpModels(chunks)]);
    return checkEffect(this.odysseyModel, this.modelName, (name) => pictures.get(name) ?? {}, (name) => models.get(name) ?? {});
  }
  /** Look it over while it is worked on. One with nothing in it yet has nothing wrong. */
  async #check(): Promise<void> {
    const check = ++this.#checks;
    if(this.isDestroyed || !this.odysseyModel || !ProjectFileSystem.hasRoot()) return;
    try{
      const problems = this.parts.length ? await this.#findProblems() : [];
      if(check !== this.#checks || this.isDestroyed) return;
      this.problems = problems;
      this.#changed();
    }catch(e){
      console.error("TabSpellDesignerState.check", e);
    }
  }

  /** What to look at before it is exported, and the files that would go. */
  async checkExport(): Promise<{ problems: EffectProblem[]; files: string[] }> {
    if(!ProjectFileSystem.hasRoot()) throw new Error("Effects are kept in a project. Open one first.");
    const [problems, files] = await Promise.all([this.#findProblems(), this.#exported()]);
    return { problems, files: [...files.map(({ name }) => name), "visualeffects.2da"] };
  }

  /** Ask for a folder, and see what an export would do there. Nothing when none was picked. */
  async planExport(): Promise<EffectExport | undefined> {
    const target = await promptForDirectory("Override");
    if(!target) return undefined;
    const folder = exportFolder(target);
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
      this.#frame();
      const how = { apart: this.#apart };
      if(this.held === undefined) this.stage.play(ncs, how);
      else await this.stage.playTo(ncs, this.held, how);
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
    const name = this.modelName;
    if(!this.stage || this.#sentAs === name) return;
    const own = new Set(this.parts.map(({ node }) => node.name));
    if(this.#lastSent && this.#lastSent !== name) this.stage.setModel(this.#lastSent);
    this.stage.setModel(name, withSilent(this.#trial ?? this.odysseyModel, (part) => own.has(part) && this.isSilent(part)));
    this.#sentAs = this.#lastSent = name;
  }

  /** What there is to see is another. One that loops shows it the next time round, one that is over plays again. */
  #lookChanged(): void {
    this.#sentAs = undefined;
    clearTimeout(this.#settling);
    if(this.stage) this.#settling = setTimeout(() => this.#showChange(), SETTLE_MS);
    clearTimeout(this.#checking);
    this.#checking = setTimeout(() => void this.#check(), CHECK_MS);
    this.#changed();
  }

  #showChange(): void {
    if(!this.stage) return;
    const { isPlaying } = this.stage;
    // Its name or how it plays may be new too, so that needs more than the model.
    if(!isPlaying || this.held !== undefined || this.#apart !== this.#framed || KotOR.modelName(this.odysseyModel) !== this.#lastSent){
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
      this.#framed = undefined;
      stage.setSpeed(this.speed);
      stage.onChange = () => this.#changed();
      stage.onEnd = () => this.#again();
      return true;
    }finally{
      this.isOpening = false;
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
    clearTimeout(this.#trying);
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
    this.#takeBack();
    if(this.#drawn.size) void this.#coloring.then(() => this.#removeUnused());
  }
}
