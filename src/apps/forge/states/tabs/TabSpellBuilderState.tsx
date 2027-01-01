import React from "react";
import * as KotOR from "@apps/forge/KotOR";
import { TabSpellBuilder } from "@apps/forge/components/tabs/tab-spell-builder/TabSpellBuilder";
import { EditorFile } from "@apps/forge/EditorFile";
import { FileLocationType } from "@apps/forge/enum/FileLocationType";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { decodeGameText, encodeGameText } from "@apps/forge/helpers/gameText";
import { projectPlaceFor } from "@apps/forge/helpers/projectPlace";
import { SoundPreview } from "@apps/forge/helpers/SoundPreview";
import { compileNssSource } from "@apps/forge/helpers/ForgeNWScriptCompile";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { askConfirm, notifyError, notifySuccess } from "@apps/forge/messages/ForgeMessages";
import { layerCall, placesFor, type EffectPlace } from "@apps/forge/spell-builder/effectLine";
import type { StageEffect } from "@apps/forge/spell-builder/effectList";
import { layersFromCast, type CopiedCast } from "@apps/forge/spell-builder/layersFromCast";
import { copyModel, filesOfModel, filesOfPictures, loadEffectModels } from "@apps/forge/spell-builder/copyModel";
import { loadAnimations, loadDamageTypes, loadEffects, loadSounds, namesByNumber } from "@apps/forge/spell-builder/loadLists";
import { planSpellExport, writeSpellExport, type OwnEffect, type SpellFolder, type SpellPlan } from "@apps/forge/spell-builder/exportSpell";
import { makeOwnScript, SpellIncludes } from "@apps/forge/spell-builder/OwnCode";
import {
  isHostile, LATEST, layerFrom, layerName, movedTo, newLayerId, newSpell, readSpell, scriptNameOf, scriptNameProblem, tidyLayer, tidyTime, writeSpell,
  type NearBy, type NewLayer, type Spell, type SpellLayer, type SpellPick,
} from "@apps/forge/spell-builder/spell";
import {
  addLook, bodyLooks, copyRow, EMPTY_LOOK, freeLookName, isOwnEffect, labelOf, lookNameProblem, putRow, readLook, removeLook, soundsIn, writeLook,
  type EffectLook, type EffectRow, type ModelPlace,
} from "@apps/forge/spell-builder/ownEffects";
import { onEditKey, type EditKeys } from "@apps/forge/spell-builder/editKeys";
import { leaveStage, openStage } from "@apps/forge/spell-builder/shareStage";
import { loadPowers, type GamePower } from "@apps/forge/spell-builder/powerList";
import { findSpellPower, makePowerScenario, type SpellPower } from "@apps/forge/spell-builder/spellPower";
import { isAsExported, missingFunctions, signScript, writeSpellScript } from "@apps/forge/spell-builder/writeSpellScript";
import { mustBeSaved } from "@apps/forge/combat-sim/editorsOf";
import { ProjectTables, write, type PowerChange } from "@apps/forge/combat-sim/ProjectTables";
import { cellOf } from "@apps/forge/combat-sim/powerTable";
import { promptForDirectory } from "@apps/forge/helpers/AssetExtraction";
import { exportFolder, folderIn } from "@apps/forge/helpers/exportFolder";
import { GAME_OVERRIDE_DIR } from "@apps/forge/helpers/forgeNcsCompilePaths";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { TabState } from "@apps/forge/states/tabs/TabState";

/** Between one play and the next, while they repeat. */
const REPEAT_MS = 500;
/** Going through the list with an arrow key held plays only what it stops at. */
const SETTLE_MS = 90;

/** An edit that is part of the one before it, when it comes this soon. */
const SAME_EDIT_MS = 600;
/** A changed spell is shown again at the playhead once it has been still for this long. */
const EDIT_SETTLE_MS = 120;

const fileName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/** An export to the game that can still be called off. */
export interface PlannedSpell {
  folder: SpellFolder;
  plan: SpellPlan;
  /** Something to see to by hand. */
  warning?: string;
}

const loadedGame = (): Spell["game"] => (KotOR.GameState.GameKey === KotOR.GameEngineType.TSL ? "k2" : "k1");

/** What the list has: something to put into a spell, or a power to take apart. */
export type ListPick = SpellPick | { power: GamePower };

/** A spell that is in no file yet. It has nothing to lose until something is put into it. */
function untitledFile(): EditorFile {
  const file = new EditorFile({ resref: "untitled", ext: "spell", location: FileLocationType.OTHER, trackRecent: false });
  file.unsaved_changes = false;
  return file;
}

/** A step of the history: the spell, and those of the user's own effects that were changed from here. */
interface SpellMoment {
  spell: Spell;
  effects: ReadonlyMap<number, EffectRow | undefined>;
  /** The project they are in. */
  project: unknown;
}

/** The project that is open. */
const openProject = (): unknown => ProjectFileSystem.rootDirectoryPath || ProjectFileSystem.rootDirectoryHandle;
const isSame = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** A layer that was copied. It can go into any spell. */
let copiedLayer: SpellLayer | undefined;

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * Shows what the game's effects, sounds and animations are like, played by the
 * real engine on an empty stage, and puts them together into a spell.
 */
export class TabSpellBuilderState extends TabState implements EditKeys {

  saveTypes: FilePickerAcceptType[] = [{ description: "Spell", accept: { "application/json": [".spell"] } }];
  readonly stageName = "Spell Builder";

  #host: HTMLElement | null = null;
  /** To play the spell as soon as it and its effects are there. */
  #isWanted = false;
  onChange?: () => void;
  effects: StageEffect[] = [];
  sounds: string[] = [];
  animations: string[] = [];
  damageTypes: string[] = [];
  powers: GamePower[] = [];
  /** Models an effect can show. */
  models: string[] = [];
  /** Looks that cover someone, by number. */
  bodies = new Map<string, string>();
  /** Sounds that effects have. */
  effectSounds: string[] = [];
  /** Why there is no list. */
  listProblem?: string;
  /** The one looked at in the list. */
  picked?: ListPick;
  spell: Spell = newSpell(loadedGame());
  /** The layer looked at. What is picked in the list waits then. */
  selected?: number;
  /** While there are any, only these are played. */
  readonly soloed = new Set<number>();
  /** What Play Again, Loop and Space are about. */
  showing: "pick" | "spell" = "pick";
  /** Where the playhead was put, until the spell goes on from there. */
  held?: number;
  /** What is being dragged out of the list. */
  dragged?: SpellPick;
  panel: "details" | "script" = "details";
  place: EffectPlace = "target";
  /** How long a lasting effect or a beam is shown, in seconds. */
  seconds = 3;
  repeat = false;
  speed = 1;
  /** What becomes of every saving throw on the stage. */
  saves: KotOR.CastOrder["saves"] = "fail";
  /** The Force power this was last exported as. */
  power?: { row: number; scriptPath: string };
  stage?: KotOR.SpellStage;
  isOpening = false;
  /** A power is being used unseen, to copy what it does. */
  isCopying = false;
  /** What became of the last power that was copied. */
  copied?: { power: number; layers: number } & Omit<CopiedCast, "layers">;
  isSounding = false;
  /** Why the last thing asked for did not happen. */
  problem?: string;

  readonly #sound = new SoundPreview(() => {
    this.isSounding = false;
    this.#again();
    this.#changed();
  });
  #settling?: ReturnType<typeof setTimeout>;
  #repeating?: ReturnType<typeof setTimeout>;
  #editing?: ReturnType<typeof setTimeout>;
  #isSeeking = false;
  /** The playhead or the spell changed while it was being shown. */
  #seekAgain = false;
  /** Resume was pressed on the way to the playhead. */
  #goesOn = false;
  #pausedByHiding = false;
  /** Counts plays, so one that took long to get ready is dropped for a newer one. */
  #asked = 0;
  readonly #onGameData = () => {
    this.closeStage();
    this.picked = undefined;
    void this.loadLists();
  };
  readonly #onScriptNames = (): void => { void this.loadLists(); };
  #listing = 0;
  /** The effects there are: the project's table, or the game's. */
  #table?: KotOR.TwoDAObject;
  /** The project's table as its file has it, for the stage. */
  #ownTable?: Uint8Array;
  #changing: Promise<unknown> = Promise.resolve();
  /** The user's own effects that were changed from here, as they were before that and as they are now. */
  readonly #firstRows = new Map<number, EffectRow | undefined>();
  readonly #rows = new Map<number, EffectRow | undefined>();
  #project: unknown;
  /** A model of the project was opened from here, and may look different now. */
  #wasModelOpened = false;

  constructor(options: BaseTabStateOptions = {}){
    super({ ...options, editorFile: options.editorFile ?? untitledFile() });
    this.setContentView(<TabSpellBuilder tab={this}></TabSpellBuilder>);
    this.addEventListener("onTabHide", () => this.#hidden());
    this.addEventListener("onTabShow", () => this.#shown());
    this.addEventListener("onKeyDown", (e: KeyboardEvent) => onEditKey(e, this));
    ForgeState.addEventListener("onGameDataChanged", this.#onGameData);
    ForgeState.addEventListener("onScriptNamesReady", this.#onScriptNames);
    void this.loadLists();
    void this.#openFile();
  }

  static Open(): void {
    const open = ForgeState.tabManager.tabs.find((tab) => tab instanceof TabSpellBuilderState);
    if(open) open.show();
    else TabSpellBuilderState.OpenNew();
  }

  static OpenNew(): void {
    ForgeState.tabManager.addTab(new TabSpellBuilderState());
  }

  /** Open a spell, and play it. */
  static OpenFile(editorFile: EditorFile): void {
    const tab = new TabSpellBuilderState({ editorFile });
    tab.#isWanted = true;
    ForgeState.tabManager.addTab(tab);
  }

  /** The element the stage is shown in. */
  setHost(host: HTMLElement | null): void {
    this.#host = host;
    this.#playWanted();
  }

  #playWanted(): void {
    if(this.#isWanted && this.#host && this.#table && this.audible.length) this.playSpell();
  }

  /** Pick one of the user's own effects in the list, to put it into the spell that is open or a new one. */
  static async ShowEffect(id: number): Promise<void> {
    TabSpellBuilderState.Open();
    const tab = ForgeState.tabManager.tabs.find((each): each is TabSpellBuilderState => each instanceof TabSpellBuilderState);
    if(!tab) return;
    await tab.#changing;
    await tab.#loadEffects();
    const effect = tab.effects.find((each) => each.id === id);
    if(effect) tab.pick({ effect });
  }

  /** One that was never saved is called after the tool. */
  override editorFileUpdated(): void {
    if(this.file?.hasPlace()) super.editorFileUpdated();
    else this.setTabName("Spell Builder");
  }

  async #openFile(): Promise<void> {
    if(!this.file.canReread() && !this.file.buffer?.length) return;
    await this.loadEditorFile(this.file, undefined, ({ buffer }) => {
      this.spell = readSpell(new TextDecoder().decode(buffer));
      this.showing = "spell";
      this.#changed();
    });
    this.#playWanted();
  }

  override async getExportBuffer(_resref?: string, ext?: string): Promise<Uint8Array> {
    return ext === "nss" ? encodeGameText(signScript(this.script)) : new TextEncoder().encode(writeSpell(this.spell));
  }

  async loadLists(): Promise<void> {
    const listing = ++this.#listing;
    this.effects = [];
    this.sounds = [];
    this.animations = [];
    this.powers = [];
    this.listProblem = undefined;
    if(!ForgeState.hasGameData) return this.#changed();
    try{
      await this.#loadEffects();
      if(listing !== this.#listing) return;
      this.animations = loadAnimations();
      this.damageTypes = loadDamageTypes();
      this.powers = loadPowers();
      // A new spell is for the game that is there.
      if(!this.spell.layers.length && !this.file.hasPlace()) this.spell.game = loadedGame();
      this.#changed();
      this.#playWanted();
      const [sounds, models] = await Promise.all([loadSounds(), loadEffectModels()]);
      if(listing !== this.#listing) return;
      this.sounds = sounds;
      this.models = models;
    }catch(e){
      if(listing !== this.#listing) return;
      console.error("TabSpellBuilderState.loadLists", e);
      this.listProblem = messageOf(e);
    }
    this.#changed();
  }

  /** Read the table of effects again, and have the stage use it. */
  async #loadEffects(): Promise<void> {
    await KotOR.ResourceLoader.ProjectFiles?.refresh();
    const { effects: own } = await this.#tables.read();
    const table = await this.#tables.effects();
    this.#table = table;
    this.#ownTable = own;
    this.stage?.setTables({ effects: own });
    this.effects = loadEffects(table);
    this.bodies = bodyLooks(table);
    this.effectSounds = soundsIn(table);
    const { picked } = this;
    if(!picked || !("effect" in picked)) return;
    const effect = this.effects.find(({ id }) => id === picked.effect.id);
    this.picked = effect && { effect };
  }

  /** One of the user's own effects as a form shows it. */
  lookOf(id: number): EffectLook | undefined {
    return this.#table && isOwnEffect(id) ? readLook(this.#table, id) : undefined;
  }

  lookNameProblem(name: string, id: number): string | undefined {
    return this.#table && lookNameProblem(this.#table, name, this.#constants(), id);
  }

  #constants(): string[] { return [...namesByNumber(/^VFX_/).values()]; }

  /**
   * Change one of the user's own effects as one step of the history. Without an `id` it is a new one. `change` returns its number.
   * `follow` is what the spell does about it, in the same step.
   */
  async #changeEffect(label: string, id: number | undefined, change: (table: KotOR.TwoDAObject) => number, follow?: () => void): Promise<number | undefined> {
    let before: EffectRow | undefined;
    let after: EffectRow | undefined;
    const done = await this.#changeEffects((table) => {
      before = id === undefined ? undefined : copyRow(table, id);
      const changed = change(table);
      after = copyRow(table, changed);
      return changed;
    }, (changed) => {
      this.#forgetOtherProject();
      if(!this.#firstRows.has(changed)) this.#firstRows.set(changed, before);
      // Another tab may have changed it since.
      this.#rows.set(changed, before);
      this.captureUndoSnapshot(undefined, label);
      this.#rows.set(changed, after);
      follow?.();
    });
    return done?.value;
  }

  #forgetOtherProject(): void {
    if(this.#project === openProject()) return;
    this.#firstRows.clear();
    this.#rows.clear();
    this.#project = openProject();
  }

  /** Change the project's table of effects, one change after another. Undefined when it could not be. `written` is told at once when it was. */
  async #changeEffects<T>(change: (table: KotOR.TwoDAObject) => T, written?: (value: T) => void): Promise<{ value: T } | undefined> {
    const run = this.#changing.then(async () => {
      if(!ProjectFileSystem.hasRoot()) throw new Error("Your own effects are kept in a project. Open one first.");
      mustBeSaved((await this.#tables.paths()).effects);
      const value = await this.#tables.changeEffects(change);
      written?.(value);
      await this.#loadEffects();
      return { value };
    });
    this.#changing = run.catch((): undefined => undefined);
    try{
      return await run;
    }catch(e){
      console.error("TabSpellBuilderState.changeEffects", e);
      this.problem = messageOf(e);
      this.#changed();
      return undefined;
    }
  }

  /** Make an effect of the user's own, like another one or empty, and show it. */
  async makeEffect(from?: StageEffect): Promise<void> {
    const made = await this.#changeEffect(from ? `Copy ${from.name}` : "New effect", undefined, (table) => {
      const look = (from && readLook(table, from.id)) ?? EMPTY_LOOK;
      const name = freeLookName(table, from ? `My ${look.name.replace(/^(?:My|Imp|Dur|Pro|Fnf|Com|Ard) /, "")}` : look.name, this.#constants());
      return addLook(table, { ...look, name }, from?.id);
    });
    const effect = this.effects.find(({ id }) => id === made);
    if(effect) this.pick({ effect });
  }

  /** Change one of the user's own effects, and show it as it is now. */
  async changeEffect(id: number, change: Partial<EffectLook>): Promise<void> {
    let look: EffectLook = EMPTY_LOOK;
    const done = await this.#changeEffect(`Change ${this.lookOf(id)?.name ?? "effect"}`, id, (table) => {
      look = { ...readLook(table, id) ?? EMPTY_LOOK, ...change };
      writeLook(table, id, look);
      return id;
    }, () => this.#followEffect(id, look));
    if(done === undefined) return;
    // A name shows nothing.
    if(Object.keys(change).some((each) => each !== "name")) void this.play();
    this.#changed();
  }

  /** The spell's layers with an effect go along with its name and with how it plays. */
  #followEffect(id: number, { name, lasts }: EffectLook): void {
    const called = labelOf(name);
    const isOld = (layer: SpellLayer) => layer.kind === "effect" && layer.what === String(id) && (layer.called !== called || (layer.seconds !== undefined) !== lasts);
    if(!this.spell.layers.some(isOld)) return;
    this.spell.layers = this.spell.layers.map((layer) => {
      if(!isOld(layer)) return layer;
      const { seconds = this.seconds, ...rest } = layer;
      return { ...rest, called, ...(lasts ? { seconds } : {}) };
    });
    this.#edited();
  }

  async deleteEffect({ id, name }: StageEffect): Promise<void> {
    const isUsed = this.spell.layers.some(({ kind, what }) => kind === "effect" && what === String(id));
    if(!(await askConfirm({
      title: `Delete ${name}?`,
      message: `${isUsed ? "This spell uses it, and would show nothing for it. " : ""}Spells and scripts that use number ${id} no longer show anything. Its models stay in the project.`,
      confirmLabel: "Delete",
      danger: true,
    }))) return;
    if((await this.#changeEffect(`Delete ${name}`, id, (table) => {
      removeLook(table, id);
      return id;
    })) === undefined) return;
    this.stage?.clear();
    this.#changed();
  }

  /** Whether a model is the project's, and so can be changed. */
  isOwnModel(name: string): boolean {
    return !!KotOR.ResourceLoader.ProjectFiles?.has(KotOR.ResourceTypes.mdl, name);
  }

  /** Give one of the user's own effects a copy of its model, and open that to change it. */
  async editModelCopy(id: number, place: ModelPlace): Promise<void> {
    const look = this.lookOf(id);
    if(!look?.[place]) return;
    try{
      this.problem = undefined;
      const copy = await copyModel(look[place], look.name, this.models);
      this.models = [...this.models, copy.name].sort();
      await this.changeEffect(id, { [place]: copy.name });
      await this.openModel(copy.name, place);
    }catch(e){
      console.error("TabSpellBuilderState.editModelCopy", e);
      this.problem = `${look[place]} could not be copied. ${messageOf(e)}`;
      this.#changed();
    }
  }

  /** Open a model of the project in the Spell Designer. What it is saved as shows here from the next play on. */
  async openModel(name: string, place: ModelPlace): Promise<void> {
    const path = await ProjectFileSystem.locate(`${name}.mdl`);
    if(!path) return;
    this.#wasModelOpened = true;
    const { TabSpellDesignerState } = await import("@apps/forge/states/tabs/TabSpellDesignerState");
    TabSpellDesignerState.OpenFile(await ProjectFileSystem.openEditorFile(path), place);
  }

  /** The user's own effects in the spell, each once. */
  get #ownEffects(): StageEffect[] {
    const shown = new Set(this.spell.layers.filter(({ muted }) => !muted).map((layer) => this.effectOf(layer)));
    return [...shown].filter((effect): effect is StageEffect => effect?.own !== undefined);
  }

  /** The project's models, pictures and sounds that the spell needs in the game. */
  async #neededFiles(icon?: string): Promise<string[]> {
    const own = this.#ownEffects;
    const models = [...new Set(own.flatMap((effect) => effect.models))].filter((name) => this.isOwnModel(name));
    const sounds = [...own.flatMap((effect) => effect.sounds), ...this.spell.layers.filter(({ kind, muted }) => kind === "sound" && !muted).map(({ what }) => what)];
    const found = await Promise.all([
      ...models.map(filesOfModel),
      ...(icon ? [filesOfPictures([icon])] : []),
      Promise.all(sounds.map((name) => ProjectFileSystem.locate(`${name}.wav`))),
    ]);
    return [...new Set(found.flat())].filter((path): path is string => !!path);
  }

  /** What was picked, as a layer. */
  get pickedLayer(): NewLayer | undefined {
    return this.picked && !("power" in this.picked) ? layerFrom(this.picked, { on: this.placed, at: 0, seconds: this.seconds }) : undefined;
  }

  /** Where what was picked is put: where was asked for, if it can be there. */
  get placed(): EffectPlace {
    const places = this.picked && !("power" in this.picked) ? this.placesOf(this.picked) : [this.place];
    return places.includes(this.place) ? this.place : places[0];
  }

  placesOf(pick: SpellPick): EffectPlace[] {
    if("effect" in pick) return placesFor(pick.effect);
    return "deed" in pick ? ["target", "caster", "near"] : ["target", "caster"];
  }

  /** Choose something and play it. */
  pick(picked: ListPick): void {
    this.picked = picked;
    this.selected = undefined;
    this.panel = "details";
    this.problem = undefined;
    this.copied = undefined;
    clearTimeout(this.#settling);
    this.#settling = setTimeout(() => void this.play(), SETTLE_MS);
    this.#changed();
  }

  setPlace(place: EffectPlace): void {
    this.place = place;
    void this.play();
  }

  setSaves(saves: KotOR.CastOrder["saves"]): void {
    this.saves = saves;
    this.#replayHeld();
    this.#changed();
  }

  /** Taken from the next play on, so typing a number does not play each digit. */
  setSeconds(seconds: number): void {
    if(!(seconds > 0)) return;
    this.seconds = Math.min(20, seconds);
    this.#changed();
  }

  setRepeat(repeat: boolean): void {
    this.repeat = repeat;
    if(!repeat) clearTimeout(this.#repeating);
    else if(!this.isPlaying) this.playAgain();
    this.#changed();
  }

  setSpeed(speed: number): void {
    this.speed = speed;
    this.stage?.setSpeed(speed);
    this.#changed();
  }

  get isPlaying(): boolean { return this.isSounding || !!this.stage?.isPlaying; }

  /** Whatever was played last. */
  playAgain(): void {
    if(this.showing === "spell") this.playSpell();
    else void this.play();
  }

  /** The one picked in the list, by itself. */
  play(): Promise<void> {
    this.showing = "pick";
    return this.#play();
  }

  /** The spell from its beginning. */
  playSpell(): void {
    this.showing = "spell";
    this.held = undefined;
    void this.#play();
  }

  /** Pause, and let one sixtieth of a second go by. */
  step(): void {
    if(!this.stage?.isPlaying || this.#isSeeking) return;
    this.stage.step();
    if(this.showing === "spell") this.held = this.stage.seconds;
    this.#changed();
  }

  /** Show the spell as it is `seconds` in, and wait there. */
  seek(seconds: number): void {
    this.showing = "spell";
    this.held = tidyTime(seconds);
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
        await this.#play();
      }
    }finally{
      this.#isSeeking = false;
      if(this.#goesOn && this.stage?.paused) this.togglePause();
      this.#goesOn = false;
    }
  }

  async #play(): Promise<void> {
    this.#isWanted = false;
    clearTimeout(this.#settling);
    clearTimeout(this.#repeating);
    const picked = this.showing === "pick" ? this.picked : undefined;
    // One's own code shows nothing until there is some.
    const isNothing = this.showing === "pick" ? !picked || ("deed" in picked && picked.deed === "code") : !this.audible.length;
    if(isNothing || this.isCopying || this.isDestroyed) return;
    const asked = ++this.#asked;
    this.problem = undefined;
    this.#sound.stop();
    this.isSounding = false;
    try{
      if(picked && "sound" in picked){
        this.stage?.clear();
        this.isSounding = true;
        this.#changed();
        await this.#sound.play(picked.sound);
      }else{
        await this.#playOnStage(asked);
      }
    }catch(e){
      // Without a stage a later pick was waiting for this one, and can't play either.
      if(asked === this.#asked || (!this.stage && !this.isSounding)){
        console.error("TabSpellBuilderState.play", e);
        this.isSounding = false;
        this.problem = picked && "sound" in picked ? `The sound "${picked.sound}" can't be played.` : messageOf(e);
      }
    }
    this.#changed();
  }

  async #playOnStage(asked: number): Promise<void> {
    // What was picked meanwhile plays once the stage is there.
    if(this.isOpening) return;
    if(!this.stage && !(await this.#openStage())) return;
    if(asked !== this.#asked) return this.showing === "pick" && this.picked && "sound" in this.picked ? undefined : this.#play();
    const { held } = this;
    const isSpell = this.showing === "spell";
    if(!isSpell && this.picked && "power" in this.picked){
      this.#pausedByHiding = false;
      const { id, aim } = this.picked.power;
      this.stage!.playPower(id, aim, this.saves);
      if(!this.visible) this.#hidden();
      return;
    }
    const played = isSpell ? { ...this.spell, layers: this.audible } : { name: "Preview", layers: [{ id: 0, ...this.pickedLayer! }] };
    const { ok, ncs, problems } = await compileNssSource(writeSpellScript(played), { includes: new SpellIncludes(played) });
    if(asked !== this.#asked || !this.stage) return;
    if(!ok || !ncs) throw new Error(problems.map(({ message }) => message).join(" "));
    this.#pausedByHiding = false;
    const how = { crowd: played.layers.some(({ on }) => on === "near"), saves: this.saves };
    if(isSpell && held !== undefined){
      const got = await this.stage.playTo(ncs, held, how);
      // It was over before that: the last there is to see is its end.
      if(!got && asked === this.#asked && this.held === held && this.stage && !this.stage.isPlaying) this.held = Math.min(held, tidyTime(this.stage.seconds));
    }
    else this.stage.play(ncs, how);
    if(!this.visible) this.#hidden();
  }

  async #openStage(): Promise<boolean> {
    if(!this.#host) return false;
    this.isOpening = true;
    this.#changed();
    try{
      const stage = await openStage(this, this.#host, { effects: this.#ownTable });
      if(this.isDestroyed){
        stage.close();
        leaveStage(this);
        return false;
      }
      this.stage = stage;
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
    this.#repeating = setTimeout(() => this.playAgain(), REPEAT_MS);
  }

  togglePause(): void {
    if(this.#isSeeking){
      this.#goesOn = true;
      return;
    }
    if(!this.stage?.isPlaying) return;
    // From where the playhead was put it goes on as if it had come there by itself.
    this.held = undefined;
    this.stage.setPaused(!this.stage.paused);
  }

  /** Where the spell is, in seconds. */
  get playhead(): number {
    return this.held ?? (this.showing === "spell" && this.stage?.isPlaying ? this.stage.seconds : 0);
  }

  /** The layers that are played: the soloed ones if there are any, and never a muted one. */
  get audible(): SpellLayer[] {
    return this.spell.layers.filter(({ id, muted }) => !muted && (!this.soloed.size || this.soloed.has(id)));
  }

  get script(): string { return writeSpellScript(this.spell); }

  get layer(): SpellLayer | undefined {
    return this.spell.layers.find(({ id }) => id === this.selected);
  }

  /** The effect a layer shows, when the loaded game has it. */
  effectOf({ kind, what }: Pick<SpellLayer, "kind" | "what">): StageEffect | undefined {
    if(kind !== "effect" && kind !== "beam") return undefined;
    return this.effects.find(({ id, constant }) => constant === what || String(id) === what);
  }

  protected override captureUndoState(): SpellMoment {
    return { spell: structuredClone(this.spell), effects: new Map(this.#rows), project: this.#project };
  }

  protected override applyUndoState({ spell, effects, project }: SpellMoment): void {
    if(!isSame(spell, this.spell)){
      this.spell = structuredClone(spell);
      this.#edited();
    }
    // Effects of a project that was closed stay as they are.
    if(!this.#rows.size || this.#project !== openProject() || (project !== undefined && project !== this.#project)) return;
    const back = [...this.#rows].map(([id, now]) => ({ id, now, row: effects.has(id) ? effects.get(id) : this.#firstRows.get(id) })).filter(({ now, row }) => !isSame(now, row));
    if(back.length) void this.#putBack(back);
  }

  /** Have the user's own effects be as they were, and show what became of the one that changed. */
  async #putBack(back: { id: number; now?: EffectRow; row?: EffectRow }[]): Promise<void> {
    for(const { id, row } of back) this.#rows.set(id, row);
    if(!(await this.#changeEffects((table) => back.forEach(({ id, row }) => putRow(table, id, row))))){
      for(const { id, now } of back) this.#rows.set(id, now);
      return;
    }
    const effect = this.effects.find(({ id }) => id === back[0].id);
    if(this.showing === "spell") this.#replayHeld();
    else if(this.selected === undefined && effect) this.pick({ effect });
    else if(!this.picked) this.stage?.clear();
    this.#changed();
  }

  /** Change the spell as one step of the history. Changes of one `key` that follow each other closely are one. */
  #edit(label: string, change: () => void, key?: string): void {
    if(key) this.captureCoalescedUndo(key, SAME_EDIT_MS, label);
    else this.captureUndoSnapshot(undefined, label);
    change();
    this.#edited();
  }

  #edited(): void {
    const ids = new Set(this.spell.layers.map(({ id }) => id));
    if(this.selected !== undefined && !ids.has(this.selected)) this.selected = undefined;
    for(const id of this.soloed) if(!ids.has(id)) this.soloed.delete(id);
    // What saving it for the first time suggests.
    if(!this.file.hasPlace()) this.file.resref = scriptNameOf(this.spell);
    this.file.unsaved_changes = true;
    this.#replayHeld();
    this.#changed();
  }

  /** A spell that loops shows a change the next time round. One held at a moment shows it there. */
  #replayHeld(): void {
    if(this.held === undefined || this.showing !== "spell" || !this.stage) return;
    clearTimeout(this.#editing);
    this.#editing = setTimeout(() => {
      if(!this.audible.length) this.stage?.clear();
      else if(this.held !== undefined) void this.#seek();
    }, EDIT_SETTLE_MS);
  }

  select(id: number | undefined): void {
    this.selected = id;
    if(id !== undefined){
      this.picked = undefined;
      this.panel = "details";
      clearTimeout(this.#settling);
    }
    this.#changed();
  }

  readonly loadedGame = loadedGame();

  drag(pick: SpellPick | undefined): void {
    this.dragged = pick;
    this.#changed();
  }

  showPanel(panel: "details" | "script"): void {
    this.panel = panel;
    this.#changed();
  }

  removeSelected(): boolean {
    if(!this.layer) return false;
    this.removeLayer(this.layer.id);
    return true;
  }

  duplicateSelected(): boolean {
    if(!this.layer) return false;
    this.duplicateLayer(this.layer.id);
    return true;
  }

  copySelected(): boolean {
    if(!this.layer) return false;
    copiedLayer = structuredClone(this.layer);
    return true;
  }

  /** Put the layer that was copied last into this spell, at the playhead. */
  paste(): boolean {
    if(!copiedLayer) return false;
    const layer = { ...structuredClone(copiedLayer), id: newLayerId(), at: tidyTime(Math.min(LATEST, this.playhead)) };
    this.#edit(`Paste ${layerName(layer)}`, () => { this.spell.layers.push(layer); });
    this.select(layer.id);
    return true;
  }

  deselect(): boolean {
    if(this.selected === undefined && !this.picked) return false;
    if(this.selected === undefined) this.picked = undefined;
    this.select(undefined);
    return true;
  }

  playOrPause(): boolean {
    if(this.stage?.isPlaying) this.togglePause();
    else if(this.picked) this.playAgain();
    else this.playSpell();
    return true;
  }

  /** Put a pick into the spell, at the playhead unless told where. It stays picked in the list, to add it again. */
  addLayer(pick: SpellPick, on: EffectPlace = this.placed, at = this.playhead): void {
    const layer: SpellLayer = { id: newLayerId(), ...layerFrom(pick, { on, at, seconds: this.seconds }) };
    if(layer.near) layer.near = this.#nearBefore(layer) ?? layer.near;
    this.#edit(`Add ${layerName(layer)}`, () => {
      this.spell.layers.push(layer);
      // Saves someone who only wanted to look from having to press Play Spell to see it.
      if(this.showing === "pick" && !this.isPlaying) this.showing = "spell";
    });
    this.selected = layer.id;
    this.panel = "details";
    this.#changed();
  }

  /** The people that the last blast before this layer reached. A blast is often several things that happen to the same ones. */
  #nearBefore({ id, kind }: SpellLayer): NearBy | undefined {
    const before = this.spell.layers.filter((each) => each.near && each.id !== id).pop()?.near;
    return before && (kind === "heal") === (before.who === "friends") ? { ...before } : undefined;
  }

  /** Use a power unseen, and put what it did into the spell as layers, from the playhead on. */
  async copyPower(power: GamePower): Promise<void> {
    if(this.isCopying || this.isOpening) return;
    const at = this.playhead;
    clearTimeout(this.#settling);
    clearTimeout(this.#repeating);
    this.#asked++;
    this.#sound.stop();
    this.isSounding = false;
    this.problem = undefined;
    this.copied = undefined;
    this.isCopying = true;
    this.#changed();
    try{
      if(!this.stage && !(await this.#openStage())) return;
      const copy = await this.#record(power);
      if(!copy) return;
      const { layers, ...rest } = copy;
      const late = layers.filter((layer) => at + layer.at > LATEST);
      const fits = layers.filter((layer) => !late.includes(layer));
      if(late.length) rest.notes.push(`Left out for beginning later than ${LATEST} seconds into the spell: ${late.map(layerName).join(", ")}.`);
      this.copied = { power: power.id, layers: fits.length, ...rest };
      if(!fits.length) return;
      this.#edit(`Copy ${power.name}`, () => {
        // It becomes the spell, or a part of the one there is.
        if(!this.spell.layers.length){
          if(this.spell.name === newSpell(this.spell.game).name) this.spell.name = power.name;
          this.spell.like = power.label;
        }
        this.spell.layers.push(...fits.map((layer) => ({ id: newLayerId(), ...layer, at: tidyTime(at + layer.at) })));
      });
    }catch(e){
      console.error("TabSpellBuilderState.copyPower", e);
      this.problem = messageOf(e);
    }finally{
      this.isCopying = false;
      this.#changed();
    }
    if(this.copied?.layers) this.playSpell();
  }

  /** What a power does, used on whom it is meant for, or on the other one when that does nothing. Nothing when the stage was closed. */
  async #record({ id, aim }: GamePower): Promise<CopiedCast | undefined> {
    const names = { effects: this.effects, animations: namesByNumber(/^ANIMATION_(FIREFORGET|LOOPING)_/), damageTypes: namesByNumber(/^DAMAGE_TYPE_/) };
    let first: CopiedCast | undefined;
    for(const on of [aim, aim === "target" ? "caster" as const : "target" as const]){
      const failed = await this.stage?.recordPower(id, on, "fail");
      const passed = failed && await this.stage?.recordPower(id, on, "pass");
      if(!passed) return undefined;
      const copy = layersFromCast(failed, passed, names);
      if(copy.layers.length) return copy;
      first ??= copy;
    }
    return first;
  }

  changeLayer(id: number, change: Partial<Omit<SpellLayer, "id" | "kind">>, key?: string): void {
    const layer = this.spell.layers.find((each) => each.id === id);
    if(!layer) return;
    const near = change.on === "near" && !layer.near ? this.#nearBefore(layer) : undefined;
    const next = tidyLayer(movedTo({ ...layer, ...(near && { near }), ...change }, change.on ?? layer.on));
    if(JSON.stringify(next) === JSON.stringify(layer)) return;
    this.#edit(`Change ${layerName(layer)}`, () => {
      this.spell.layers = this.spell.layers.map((each) => (each === layer ? next : each));
    }, key && `${key}-${id}`);
  }

  removeLayer(id: number): void {
    const layer = this.spell.layers.find((each) => each.id === id);
    if(layer) this.#edit(`Delete ${layerName(layer)}`, () => { this.spell.layers = this.spell.layers.filter((each) => each !== layer); });
  }

  /** Another of the same, right after it. */
  duplicateLayer(id: number): void {
    const layer = this.spell.layers.find((each) => each.id === id);
    if(!layer) return;
    const copy = { ...structuredClone(layer), id: newLayerId(), at: tidyTime(Math.min(LATEST, layer.at + (layer.seconds ?? 0.5))) };
    this.#edit(`Duplicate ${layerName(layer)}`, () => { this.spell.layers.push(copy); });
    this.select(copy.id);
  }

  toggleSolo(id: number): void {
    if(!this.soloed.delete(id)) this.soloed.add(id);
    this.#replayHeld();
    this.#changed();
  }

  setName(name: string): void {
    this.#edit("Rename spell", () => { this.spell.name = name; }, "name");
  }

  setScriptName(name: string): void {
    this.#edit("Rename script", () => { this.spell.script = name || undefined; }, "script");
  }

  /** Whether the exported script needs a file with one's own code beside it. */
  get hasOwnCode(): boolean {
    return this.spell.layers.some(({ kind, muted }) => kind === "code" && !muted);
  }

  /** Make the file with one's own code if there is none yet. Returns where it is. */
  async #ownScript(): Promise<string> {
    if(!ProjectFileSystem.hasRoot()) throw new Error("Your own code is kept in a project. Open one first.");
    const { own, path } = await makeOwnScript(this.spell);
    if(own !== this.spell.own) this.#edit("Make a script for your own code", () => { this.spell.own = own; });
    return path;
  }

  /** Open one's own code to write it. */
  async openOwnCode(): Promise<void> {
    try{
      const path = await this.#ownScript();
      const missing = missingFunctions(this.spell, decodeGameText(await ProjectFileSystem.readFile(path)));
      await this.#open(path);
      if(missing.length) notifyError(`${path} has no function for ${missing.join(" or ")} yet. Add: void ${missing[0]}(object oTarget)`);
    }catch(e){
      console.error("TabSpellBuilderState.openOwnCode", e);
      notifyError(messageOf(e));
    }
  }

  async #open(path: string): Promise<void> {
    const { FileTypeManager } = await import("@apps/forge/FileTypeManager");
    FileTypeManager.onOpenResource(await ProjectFileSystem.openEditorFile(path));
  }

  async #compile(spell = this.spell): Promise<Uint8Array> {
    const { ok, ncs, problems } = await compileNssSource(writeSpellScript(spell), { includes: new SpellIncludes(spell) });
    if(!ok || !ncs) throw new Error(problems.map(({ message }) => message).join(" "));
    return ncs;
  }

  readonly #tables = new ProjectTables();

  /** The spell's row in the project's table of powers, to fill a form with. */
  async findPower(): Promise<SpellPower | undefined> {
    try{
      const wrong = scriptNameProblem(scriptNameOf(this.spell));
      if(wrong) throw new Error(wrong);
      return await findSpellPower(this.#tables, this.spell);
    }catch(e){
      console.error("TabSpellBuilderState.findPower", e);
      notifyError(messageOf(e));
      return undefined;
    }
  }

  /** Export the script, what it compiles to and its row in the table of powers. Returns why it could not be done. */
  async exportPower(change: PowerChange): Promise<string | undefined> {
    try{
      const paths = await this.#tables.paths();
      mustBeSaved(paths.powers);
      mustBeSaved(paths.text);
      const ncs = await this.#compile();
      const scriptPath = await this.#exportToProject();
      if(!scriptPath) return "The script in the project was kept, so nothing was exported.";
      const name = scriptNameOf(this.spell);
      const compiled = `${GAME_OVERRIDE_DIR}/${name}.ncs`;
      await write(compiled, ncs);
      const row = await this.#tables.save({ ...change, cells: { ...change.cells, impactscript: name, ...(change.row === undefined ? { label: `FORCE_POWER_${name.toUpperCase()}` } : {}) } });
      this.power = { row, scriptPath };
      this.#changed();
      return undefined;
    }catch(e){
      console.error("TabSpellBuilderState.exportPower", e);
      return messageOf(e);
    }
  }

  /** Ask for a folder, and see what exporting the spell would do there. Nothing when none was picked. */
  async planGameExport(): Promise<PlannedSpell | undefined> {
    if(this.spell.game !== this.loadedGame) throw new Error("This spell is for the other game. Load that one first.");
    const target = await promptForDirectory("Override");
    if(!target) return undefined;
    const picked = exportFolder(target);
    const inGame = (await picked.list()).some((name) => name.toLowerCase() === "chitin.key") ? await folderIn(target, "Override") : undefined;
    const folder: SpellFolder = inGame ? { files: exportFolder(inGame), game: picked } : { files: picked };

    // What goes is what is in the files, so nothing may be waiting to be saved.
    const paths = await this.#tables.paths();
    for(const path of Object.values(paths)) mustBeSaved(path);
    const power = await findSpellPower(this.#tables, this.spell);
    const needed = await this.#neededFiles(power.row === undefined ? undefined : cellOf(power.table, power.row, "iconresref"));
    needed.forEach(mustBeSaved);
    const ownCode = this.hasOwnCode ? await this.#ownScript() : undefined;
    if(ownCode) mustBeSaved(ownCode);

    const spell = structuredClone(this.spell);
    const own = this.#ownEffects.map(({ id, name, models }): OwnEffect => ({ id, name, model: models.find((each) => this.isOwnModel(each)) }));
    const plan = await planSpellExport(folder, {
      game: spell.game,
      script: scriptNameOf(spell),
      compile: (numbers) => this.#compile({ ...spell, layers: spell.layers.map((layer) => (layer.called && numbers.has(Number(layer.what)) ? { ...layer, what: String(numbers.get(Number(layer.what))) } : layer)) }),
      files: await Promise.all(needed.map(async (path) => ({ name: fileName(path), bytes: await ProjectFileSystem.readFile(path) }))),
      effects: { table: await this.#tables.effects(), own },
      ...(power.row === undefined ? {} : { power: { table: power.table, row: power.row, name: power.name, description: power.description } }),
      ofGame: {
        effects: async () => new KotOR.TwoDAObject(await KotOR.ResourceLoader.loadGameResource(KotOR.ResourceTypes["2da"], "visualeffects")),
        powers: async () => new KotOR.TwoDAObject(await KotOR.ResourceLoader.loadGameResource(KotOR.ResourceTypes["2da"], "spells")),
        text: (line) => KotOR.TLKManager.GetStringById(line)?.Value,
      },
    });
    const moved = plan.effects.filter((effect) => effect.moved).map((effect) => effect.moved!.from);
    const code = ownCode && moved.length ? decodeGameText(await ProjectFileSystem.readFile(ownCode)) : "";
    const named = moved.filter((number) => new RegExp(`\\b${number}\\b`).test(code));
    return { folder, plan, ...(named.length ? { warning: `${fileName(ownCode!)} has the number ${named.join(" and ")} in it, which is another effect there. Change that by hand if it means this one.` } : {}) };
  }

  /** Do what was planned. Returns how many files were written. */
  writeGameExport({ folder, plan }: PlannedSpell): Promise<number> {
    return writeSpellExport(folder, plan);
  }

  /** Open a fight in the combat simulator with the power ready to cast. */
  async tryInFight(): Promise<void> {
    if(!this.power) return;
    try{
      const path = await makePowerScenario(this.spell, this.power.row, this.power.scriptPath);
      // There is one game, and the fight needs it.
      this.closeStage();
      await this.#open(path);
    }catch(e){
      console.error("TabSpellBuilderState.tryInFight", e);
      notifyError(messageOf(e));
    }
  }

  /** Write the script where it goes in the project. Returns its place, or nothing when the one there is to be kept. */
  async #exportToProject(): Promise<string | undefined> {
    const name = scriptNameOf(this.spell);
    if(this.hasOwnCode) await this.#ownScript();
    const { path, exists } = await projectPlaceFor(`${name}.nss`);
    mustBeSaved(path);
    if(exists && !isAsExported(decodeGameText(await ProjectFileSystem.readFile(path))) && !(await askConfirm({
      title: `Replace ${path}?`,
      message: "It was changed by hand since it was exported, or was not made here. Exporting loses what is in it now.",
      confirmLabel: "Replace",
      danger: true,
    }))) return undefined;
    if(!(await ProjectFileSystem.writeFile(path, await this.getExportBuffer(name, "nss")))) throw new Error("It could not be written to the project.");
    return path;
  }

  /** Write the script into the project, or where the user says when none is open. */
  async exportScript(): Promise<boolean> {
    const name = scriptNameOf(this.spell);
    const wrong = scriptNameProblem(name);
    if(wrong){
      notifyError(wrong);
      return false;
    }
    try{
      await this.#compile();
      const file = `${name}.nss`;
      if(!ProjectFileSystem.hasRoot()){
        if(this.hasOwnCode) throw new Error("Your own code is kept in a project. Open one first.");
        return await this.saveCopy({ suggestedName: file, types: [{ description: "Script", accept: { "text/plain": [".nss"] } }], ext: "nss" });
      }
      const path = await this.#exportToProject();
      if(!path) return false;
      notifySuccess(`Exported ${path}.`, { label: "Open", run: () => this.#open(path) });
      return true;
    }catch(e){
      console.error("TabSpellBuilderState.exportScript", e);
      notifyError(`${name}.nss was not exported. ${messageOf(e)}`);
      return false;
    }
  }

  /** Lets the game go, for something else that needs it. */
  closeStage(): void {
    this.#asked++;
    clearTimeout(this.#settling);
    clearTimeout(this.#repeating);
    clearTimeout(this.#editing);
    this.repeat = false;
    this.held = undefined;
    this.#pausedByHiding = false;
    this.#sound.stop();
    this.isSounding = false;
    this.stage?.close();
    this.stage = undefined;
    leaveStage(this);
    this.#changed();
  }

  #hidden(): void {
    clearTimeout(this.#repeating);
    this.#sound.stop();
    this.isSounding = false;
    if(!this.stage) return;
    if(this.stage.isPlaying && !this.stage.paused){
      this.stage.setPaused(true);
      this.#pausedByHiding = true;
    }
    this.stage.setShown(false);
  }

  #shown(): void {
    this.stage?.setShown(true);
    // Another tab may have changed the project's table or a model.
    if(ForgeState.hasGameData && this.#table){
      void this.#changing.then(() => this.#loadEffects()).catch((e) => { this.problem = messageOf(e); }).finally(() => this.#changed());
    }
    // The Spell Designer may have taken the stage. Playing takes it back.
    if(this.#wasModelOpened){
      this.#wasModelOpened = false;
      this.#pausedByHiding = false;
      if(this.held === undefined) this.playAgain();
      else void this.#seek();
    }
    else if(this.#pausedByHiding) this.stage?.setPaused(false);
    else if(!this.isPlaying) this.#again();
    this.#pausedByHiding = false;
  }

  #changed(): void {
    this.onChange?.();
  }

  protected override onRemoved(): void {
    ForgeState.removeEventListener("onGameDataChanged", this.#onGameData);
    ForgeState.removeEventListener("onScriptNamesReady", this.#onScriptNames);
    this.closeStage();
  }
}
