import React from "react";
import * as KotOR from "@apps/forge/KotOR";
import { TabSpellBuilder } from "@apps/forge/components/tabs/tab-spell-builder/TabSpellBuilder";
import { SoundPreview } from "@apps/forge/helpers/SoundPreview";
import { compileNssSource } from "@apps/forge/helpers/ForgeNWScriptCompile";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { ModulePreviewSession } from "@apps/forge/module-editor/ModulePreviewSession";
import { effectLine, placesFor, soundLine, spellScript, type EffectPlace } from "@apps/forge/spell-builder/effectLine";
import type { StageEffect } from "@apps/forge/spell-builder/effectList";
import { loadEffects, loadSounds } from "@apps/forge/spell-builder/loadLists";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { TabState } from "@apps/forge/states/tabs/TabState";

export type SpellPick = { effect: StageEffect } | { sound: string };

/** Between one play and the next, while they repeat. */
const REPEAT_MS = 500;
/** Going through the list with an arrow key held plays only what it stops at. */
const SETTLE_MS = 90;
const IN_USE = "The Spell Builder is using the game. Close its stage first.";

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Shows what the game's visual effects and sounds are like, played by the real engine on an empty stage. */
export class TabSpellBuilderState extends TabState {

  tabName: string = `Spell Builder`;

  /** The element the stage is shown in. */
  host: HTMLElement | null = null;
  onChange?: () => void;
  effects: StageEffect[] = [];
  sounds: string[] = [];
  /** Why there is no list. */
  listProblem?: string;
  picked?: SpellPick;
  place: EffectPlace = "target";
  /** How long a lasting effect or a beam is shown, in seconds. */
  seconds = 3;
  repeat = false;
  speed = 1;
  stage?: KotOR.SpellStage;
  isOpening = false;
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

  constructor(options: BaseTabStateOptions = {}){
    super(options);
    this.setContentView(<TabSpellBuilder tab={this}></TabSpellBuilder>);
    this.addEventListener("onTabHide", () => this.#hidden());
    this.addEventListener("onTabShow", () => this.#shown());
    ForgeState.addEventListener("onGameDataChanged", this.#onGameData);
    ForgeState.addEventListener("onScriptNamesReady", this.#onScriptNames);
    void this.loadLists();
  }

  static Open(): void {
    const open = ForgeState.tabManager.tabs.find((tab) => tab instanceof TabSpellBuilderState);
    if(open) open.show();
    else ForgeState.tabManager.addTab(new TabSpellBuilderState());
  }

  async loadLists(): Promise<void> {
    const listing = ++this.#listing;
    this.effects = [];
    this.sounds = [];
    this.listProblem = undefined;
    if(!ForgeState.hasGameData) return this.#changed();
    try{
      this.effects = loadEffects();
      this.#changed();
      const sounds = await loadSounds();
      if(listing !== this.#listing) return;
      this.sounds = sounds;
    }catch(e){
      if(listing !== this.#listing) return;
      console.error("TabSpellBuilderState.loadLists", e);
      this.listProblem = messageOf(e);
    }
    this.#changed();
  }

  /** The line of script that does what was picked. */
  get line(): string | undefined {
    if(!this.picked) return undefined;
    return "sound" in this.picked ? soundLine(this.picked.sound) : effectLine(this.picked.effect, this.placed, this.seconds);
  }

  /** Where what was picked is put: where was asked for, if it can be there. */
  get placed(): EffectPlace {
    const places = this.picked && "effect" in this.picked ? placesFor(this.picked.effect) : [this.place];
    return places.includes(this.place) ? this.place : places[0];
  }

  /** Choose something and play it. */
  pick(picked: SpellPick): void {
    this.picked = picked;
    this.problem = undefined;
    clearTimeout(this.#settling);
    this.#settling = setTimeout(() => void this.play(), SETTLE_MS);
    this.#changed();
  }

  setPlace(place: EffectPlace): void {
    this.place = place;
    void this.play();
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
    else if(this.picked && !this.isPlaying) void this.play();
    this.#changed();
  }

  setSpeed(speed: number): void {
    this.speed = speed;
    this.stage?.setSpeed(speed);
    this.#changed();
  }

  get isPlaying(): boolean { return this.isSounding || !!this.stage?.isPlaying; }

  async play(): Promise<void> {
    clearTimeout(this.#settling);
    clearTimeout(this.#repeating);
    const { picked } = this;
    if(!picked || this.isDestroyed) return;
    const asked = ++this.#asked;
    this.problem = undefined;
    this.#sound.stop();
    this.isSounding = false;
    try{
      if("sound" in picked){
        this.stage?.clear();
        this.isSounding = true;
        this.#changed();
        await this.#sound.play(picked.sound);
      }else{
        await this.#playEffect(asked);
      }
    }catch(e){
      // Without a stage a later pick was waiting for this one, and can't play either.
      if(asked === this.#asked || ("effect" in picked && !this.stage && !this.isSounding)){
        console.error("TabSpellBuilderState.play", e);
        this.isSounding = false;
        this.problem = "sound" in picked ? `The sound "${picked.sound}" can't be played.` : messageOf(e);
      }
    }
    this.#changed();
  }

  async #playEffect(asked: number): Promise<void> {
    // What was picked meanwhile plays once the stage is there.
    if(this.isOpening) return;
    if(!this.stage && !(await this.#openStage())) return;
    if(asked !== this.#asked) return this.picked && "effect" in this.picked ? this.play() : undefined;
    const { ok, ncs, problems } = await compileNssSource(spellScript(this.line!));
    if(asked !== this.#asked || !this.stage) return;
    if(!ok || !ncs) throw new Error(problems.map(({ message }) => message).join(" "));
    this.#pausedByHiding = false;
    this.stage.play(ncs);
    if(!this.visible) this.#hidden();
  }

  async #openStage(): Promise<boolean> {
    if(!this.host) return false;
    if(ModulePreviewSession.active) throw new Error("A module preview is running. Exit it first.");
    const { current } = KotOR.CombatSimSession;
    if(current) throw new Error(current.inUse);
    this.isOpening = true;
    this.#changed();
    // Loading a module gives the game the keyboard; whoever had it goes on with it.
    const focused = document.activeElement;
    try{
      const stage = await KotOR.SpellStage.open(this.host, IN_USE);
      if(this.isDestroyed){
        stage.close();
        return false;
      }
      this.stage = stage;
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
    if(!this.repeat || !this.visible) return;
    clearTimeout(this.#repeating);
    this.#repeating = setTimeout(() => void this.play(), REPEAT_MS);
  }

  togglePause(): void {
    if(this.stage?.isPlaying) this.stage.setPaused(!this.stage.paused);
  }

  /** Lets the game go, for something else that needs it. */
  closeStage(): void {
    this.#asked++;
    clearTimeout(this.#settling);
    clearTimeout(this.#repeating);
    this.repeat = false;
    this.#pausedByHiding = false;
    this.#sound.stop();
    this.isSounding = false;
    this.stage?.close();
    this.stage = undefined;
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
    if(this.#pausedByHiding) this.stage?.setPaused(false);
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
