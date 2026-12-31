import type { CombatScenario, HeroBuild, HeroDriverKind, HeroOrder } from "@engine/combat-sim/CombatScenario";
import type { CastOrder, CastRecord } from "@engine/combat-sim/CastRecord";
import { CastRecorder } from "@engine/combat-sim/CastRecorder";
import { FightCheckpoints, type FightCheckpoint } from "@engine/combat-sim/FightCheckpoints";
import type { FightOutcome, FightResult } from "@engine/combat-sim/FightReport";
import { FightTally } from "@engine/combat-sim/FightTally";
import { GameTables, type TableFiles } from "@engine/combat-sim/GameTables";
import { HeroDriver } from "@engine/combat-sim/HeroDriver";
import { LoopRest } from "@engine/combat-sim/LoopRest";
import { MoveWatch } from "@engine/combat-sim/MoveWatch";
import { secondHeroSeat } from "@engine/combat-sim/SecondHeroSeat";
import { StageState } from "@engine/combat-sim/StageState";
import { SteadySteps } from "@engine/combat-sim/SteadySteps";
import { buildHero } from "@engine/combat-sim/buildHero";
import { ScenarioStart, setScenarioGlobals } from "@engine/combat-sim/ScenarioStart";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { CacheScope } from "@core/enums/resource/CacheScope";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { ERFObject } from "@core/resource/ERFObject";
import { GFFObject } from "@core/resource/GFFObject";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { Utility } from "@core/utility/Utility";
import { applyLocalJump } from "@engine/actions/ActionJumpToPoint";
import { clearReach } from "@engine/combat-sim/drawReach";
import { EngineMode, EngineState } from "@engine/enums/engine";
import { ResourceLoader } from "@engine/loaders";
import { AutoPauseManager, GameOverManager, InventoryManager } from "@engine/managers";
import type { GameObject, Module } from "@engine/module";
import { Dice } from "@core/utility/Dice";
import { seedNewGameGlobals } from "@engine/module/creature/autoBalance";
import type { Creature } from "@engine/module/creature/Creature";
import { NWScript } from "@engine/nwscript/NWScript";
import type { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";
import { standCreatedCreature } from "@engine/nwscript/createObject";
import { AudioEmitter } from "@engine/audio/AudioEmitter";
import { ForgePreviewHost } from "@engine/preview/ForgePreviewHost";
import { flushWorldRoots } from "@engine/render/worldMatrix";
import { FollowerCamera } from "@engine/render/FollowerCamera";
import { EngineModeController } from "@engine/runtime/EngineModeController";
import { GameLoop } from "@engine/runtime/GameLoop";
import { GameState } from "@engine/runtime/GameState";
import { GameStateEvents } from "@engine/runtime/GameStateEvents";
import { ModuleLoadCoordinator } from "@engine/runtime/ModuleLoadCoordinator";
import { CurrentGame } from "@engine/save/CurrentGame";
import { SaveGame } from "@engine/save/SaveGame";
import { Vector3 } from "@math";

/** One step of the game's own pace, whatever speed the fight is shown at. */
const STEP_SECONDS = 1 / 60;

/** Foes further from the leader than this, in metres, are not part of the fight. */
const FOE_RANGE = 40;

/** Steps between two breaks for the page, when a fight is played out unseen. */
const STEPS_AT_ONCE = 10;
/** How long to wait in all for the models of effects, while running ahead, in milliseconds. */
const LONGEST_LOAD = 3000;
/** Game seconds that things have to stay settled for the fight to be over. */
const OVER_AFTER = 1;

export interface PlayOutOptions {
  seed: number;
  /** One for each hero. */
  drivers: readonly HeroDriverKind[];
  signal?: AbortSignal;
}

/** Someone who can cast, or be aimed at. */
export interface CombatSimPerson {
  id: number;
  name: string;
  tag: string;
  /** To the hero. */
  hostile: boolean;
  /** Which of the fight's heroes this is, from 1. */
  hero?: number;
}

interface RunningCast {
  recorder: CastRecorder;
  /** Puts back what was changed for the cast alone. */
  undo: () => void;
  /** What chance goes by when it was run ahead, so that a step from there is the one it would have run. */
  seed?: number;
}

export type CombatSimPhase = 'loading' | 'fighting' | 'over' | 'left' | 'stopped';

export interface CombatSimFighter {
  tag: string;
  name: string;
  health: number;
  maxHealth: number;
  force: number;
  maxForce: number;
}

export interface CombatSimStatus {
  phase: CombatSimPhase;
  paused: boolean;
  speed: number;
  /** Game seconds since the fight began. */
  elapsed: number;
  heroes: CombatSimFighter[];
  /** Hostile creatures near the leader. */
  foes: CombatSimFighter[];
  /** Creatures the scenario sets up that have not appeared. */
  waitingFor: string[];
}

export interface CombatSimOptions {
  scenario: CombatScenario;
  /** One for each of the scenario's heroes. */
  builds: readonly HeroBuild[];
  /** Compiled scripts by name, laid over the module. */
  scripts: ReadonlyMap<string, Uint8Array>;
  /** Tables to use in place of the game's. */
  tables?: TableFiles;
  /** Where the module comes from, when the game has none by the scenario's name for it. */
  archives?: () => Promise<ERFObject[]>;
  /** What someone else who wants the game is told. */
  inUse?: string;
}

/**
 * One fight, played by the real engine from a scenario. Nothing it does
 * reaches the disk: the working save folder and the saves are kept in memory
 * while it runs, and put back when it stops.
 */
export class CombatSimSession {
  /** The fight being run. There is one game to a page, so only one at a time. */
  static current: CombatSimSession | null = null;

  /** What someone else who wants the game is told meanwhile. */
  readonly inUse: string;

  /** Told when something other than the time and vitality changed. */
  onChange: (() => void) | null = null;
  /** Told when a cast has run its course. The fight is paused by then. */
  onCastEnd: (() => void) | null = null;
  /** The last cast, or the one going on. */
  castRecord: CastRecord | null = null;
  /** Moments of the fight to go back to, the oldest first. They outlast a restart. */
  readonly #checkpoints = new FightCheckpoints();
  readonly #tables = new GameTables();
  /** What the scenario asked for and could not have, from the last start. */
  notes: string[] = [];

  readonly #rest = new LoopRest(() => this.#phase === 'loading' || this.#phase === 'stopped' ? 'loading' : this.paused ? 'still' : 'moving');
  readonly #ownArchives: CombatSimOptions['archives'];
  #phase: CombatSimPhase = 'loading';
  #speed = 1;
  #scenario: CombatScenario;
  #builds: readonly HeroBuild[];
  #scripts: Map<string, Uint8Array>;
  /** What came of each build, by its text. */
  readonly #built = new Map<string, { template: Uint8Array; notes: string[] }>();
  readonly #second = secondHeroSeat();
  /** Who plays each hero, when it is not a person. */
  #kinds: (HeroDriverKind | undefined)[] = [];
  #drivers: HeroDriver[] = [];
  #moves: MoveWatch | null = null;
  /** The hostile creatures that have taken part. */
  readonly #fighting = new Set<Creature>();
  /** Played out unseen just now. */
  #isPlayingOut = false;
  /** Scripts that came while the module was loading. */
  readonly #late = new Map<string, Uint8Array>();
  #start: ScenarioStart | null = null;
  #module: Module | null = null;
  #cast: RunningCast | null = null;
  /** What every cast begins from, and what stood there when the last one did. */
  #stage: StageState | null = null;
  #standing = new Set<GameObject>();
  /** Who the camera was last turned to for a cast, and how far off. */
  #framed = '';
  /** The game keeps whole seconds in a save, and a checkpoint is not on one. */
  #clockOffset = 0;
  #before: { playerTemplate: GFFObject; actualPlayerTemplate: GFFObject; skipAutoSave: boolean; saves: SaveGame[] };

  private constructor({ scenario, builds, scripts, archives, inUse }: CombatSimOptions){
    this.inUse = inUse ?? 'A combat simulator fight is running. Stop it first.';
    this.#ownArchives = archives;
    this.#scenario = scenario;
    this.#builds = builds;
    this.#scripts = new Map(scripts);
    this.#kinds = scenario.heroes.map(({ driver }) => driver);
    const { PlayerTemplate, ActualPlayerTemplate } = GameState.PartyManager ?? {};
    this.#before = {
      playerTemplate: PlayerTemplate,
      actualPlayerTemplate: ActualPlayerTemplate,
      skipAutoSave: ModuleLoadCoordinator.skipAutoSave,
      saves: SaveGame.saves.slice(),
    };
  }

  /** Load the scenario and begin. `host` is the element the game is shown in. */
  static async start(host: HTMLElement, options: CombatSimOptions): Promise<CombatSimSession> {
    if (CombatSimSession.current) throw new Error(CombatSimSession.current.inUse);
    if (GameState.module || GameState.loadingModule) throw new Error('The game is already running a module. Stop that first.');
    CombatSimSession.checkGame(options.scenario);

    const session = new CombatSimSession(options);
    CombatSimSession.current = session;
    try {
      GameFileSystem.mountMemoryFolder(CurrentGame.gameinprogress_dir);
      GameFileSystem.mountMemoryFolder(SaveGame.base_directory);
      GameOverManager.onGameEnd = () => session.#ended();
      GameStateEvents.addEventListener('afterUpdate', session.#afterUpdate);
      session.#rest.begin(host);
      await ForgePreviewHost.InitForForgePreview(host);
      session.#tables.lay(options.tables ?? {});
      await session.#load();
      return session;
    } catch (e) {
      session.stop();
      throw e;
    }
  }

  private static checkGame(scenario: CombatScenario): void {
    const loaded = GameState.GameKey === GameEngineType.TSL ? 'k2' : 'k1';
    if (scenario.game === loaded) return;
    const names = { k1: 'KotOR', k2: 'KotOR II' };
    throw new Error(`This fight is for ${names[scenario.game]}, and ${names[loaded]} is loaded.`);
  }

  get phase(): CombatSimPhase { return this.#phase; }
  get speed(): number { return this.#speed; }
  get paused(): boolean { return GameState.State === EngineState.PAUSED; }

  /** Whether the fight can be paused, stepped and changed now. */
  get #playable(): boolean {
    return this.#phase !== 'loading' && this.#phase !== 'stopped' && !!this.#module && GameState.module === this.#module;
  }

  /** From the beginning, with the newest scripts, or with another version of the scenario. */
  async restart(changed: Partial<CombatSimOptions> = {}): Promise<void> {
    if (this.#phase === 'loading' || this.#phase === 'stopped' || GameState.loadingModule) return;
    if (changed.scenario) {
      CombatSimSession.checkGame(changed.scenario);
      this.#scenario = changed.scenario;
    }
    if (changed.builds) this.#builds = changed.builds;
    if (changed.scripts) this.#scripts = new Map(changed.scripts);
    if (changed.tables) this.#tables.lay(changed.tables);
    await this.#load();
  }

  get checkpoints(): readonly FightCheckpoint[] { return this.#checkpoints.list; }

  get #elapsed(): number {
    return this.#playable ? GameState.time + this.#clockOffset : 0;
  }

  /** Keep the fight as it is now, to go back to. */
  async saveCheckpoint(): Promise<void> {
    if (!this.#playable || this.#phase !== 'fighting') throw new Error('There is no fight to keep.');
    if (this.#cast) throw new Error('Wait for the cast to end first.');
    if (GameState.Mode !== EngineMode.INGAME) throw new Error('This has to wait until the conversation is over.');
    await this.#checkpoints.save(this.#elapsed, this.#start?.waitingFor ?? [], this.hasSecondHero);
    this.onChange?.();
  }

  /** Go back to a checkpoint, with the newest scripts. The fight is paused there. */
  async loadCheckpoint(checkpoint: FightCheckpoint): Promise<void> {
    if (this.#phase === 'loading' || this.#phase === 'stopped' || GameState.loadingModule) return;
    this.#clear();
    this.#second.expect(checkpoint.hasSecondHero);
    try {
      await this.#checkpoints.load(checkpoint, this.#scripts);
      // Without an area the fight was stopped meanwhile.
      if (checkpoint.hasSecondHero && GameState.module?.area) await this.#second.comeBack();
      if (this.phase === 'stopped') return;
      this.#module = GameState.module;
      this.#start = new ScenarioStart(this.#scenario, checkpoint.waitingFor);
      this.#clockOffset = checkpoint.at - GameState.time;
      GameState.timeScale = Math.min(1, this.#speed);
      this.#takeSeats();
      this.#setPhase('fighting');
      this.swapScripts(this.#late);
      this.#late.clear();
      this.setPaused(true);
    } catch (e) {
      this.#module = null;
      if (this.phase === 'loading') this.#setPhase('left');
      throw e;
    }
  }

  #clear(): void {
    this.stopCast();
    this.#stage = null;
    this.#standing.clear();
    this.#framed = '';
    this.castRecord = null;
    clearReach();
    this.#setPhase('loading');
  }

  async #load(): Promise<void> {
    this.#clear();
    this.#clockOffset = 0;
    try {
      ModuleLoadCoordinator.skipAutoSave = true;
      const scenario = this.#scenario;
      this.#second.expect(this.#builds.length > 1);
      const hero = await this.#builtHero(this.#builds[0]);
      const other = this.#builds[1] && await this.#builtHero(this.#builds[1]);
      this.notes = [...new Set([...hero.notes, ...other?.notes ?? []])];
      await CurrentGame.InitGameInProgressFolder(true);
      const archives = await this.#archives();

      // The heroes go with their area, so it goes before the party is forgotten.
      if (GameState.module) ModuleLoadCoordinator.UnloadModule();
      this.#disposeModule();
      GameState.GlobalVariableManager.Init();
      seedNewGameGlobals();
      this.notes.push(...setScenarioGlobals(scenario.start.globals));
      GameState.PartyManager.ResetForNewGame();
      const template = new GFFObject(hero.template.slice());
      GameState.PartyManager.PlayerTemplate = template;
      GameState.PartyManager.ActualPlayerTemplate = template;

      const start = new ScenarioStart(scenario);
      this.#start = start;
      await ForgePreviewHost.LoadModuleFromArchives(archives, null, scenario.module, async () => {
        this.#carryItems(this.#builds[0]);
        if (other) {
          await this.#second.enter(other.template);
          this.#second.forTheirBag(() => this.#carryItems(this.#builds[1]));
        }
        await start.populate();
        for (const member of [GameState.PartyManager.Player, this.#second.creature]) {
          member?.setHP(member.getMaxHP());
          member?.setFP(member.getMaxFP());
        }
      });
      this.#module = GameState.module;
      this.notes.push(...start.notes.splice(0));
      GameState.timeScale = Math.min(1, this.#speed);
      this.#takeSeats();
      this.notes.push(...this.#moves?.notes ?? []);
      this.#setPhase('fighting');
      this.swapScripts(this.#late);
      this.#late.clear();
    } catch (e) {
      this.#module = null;
      // Leaves something to press Restart on once the cause is put right.
      if (this.phase === 'loading') this.#setPhase('left');
      throw e;
    }
  }

  async #builtHero(build: HeroBuild) {
    const text = JSON.stringify(build);
    let built = this.#built.get(text);
    if (!built) {
      const { template, notes } = await buildHero(build);
      built = { template: template.getExportBuffer(), notes };
      this.#built.set(text, built);
    }
    return built;
  }

  /** The module's own archives, with the scenario's scripts in one that comes first. */
  async #archives() {
    const { module } = this.#scenario;
    const archives = await (this.#ownArchives?.() ?? GameState.Module.GetModuleArchives(module));
    if (!archives.some((archive) => archive.hasResource('module', ResourceTypes.ifo))) {
      throw new Error(`There is no module "${module}" in the game.`);
    }
    const scripts = new ERFObject();
    for (const [name, ncs] of this.#scripts) scripts.addResource(name, ResourceTypes.ncs, ncs);
    const overlay = new ERFObject(scripts.getExportBuffer());
    await overlay.load();
    return [overlay, ...archives];
  }

  #carryItems(build: HeroBuild): void {
    for (const [resref, count] of Object.entries(build.items)) {
      const buffer = ResourceLoader.loadCachedResource(ResourceTypes.uti, resref);
      if (!buffer) {
        this.notes.push(`There is no item "${resref}" for ${build.name ?? 'the hero'} to carry.`);
        continue;
      }
      for (let i = 0; i < count; i++) InventoryManager.addItem(new GFFObject(buffer), true);
    }
  }

  /**
   * Put new versions of scripts into the running fight. What is already
   * running or waiting for its delay finishes with the old ones.
   */
  swapScripts(scripts: ReadonlyMap<string, Uint8Array>): void {
    for (const [name, ncs] of scripts) {
      this.#scripts.set(name, ncs);
      if (!this.#playable) {
        if (this.#phase === 'loading') this.#late.set(name, ncs);
        continue;
      }
      ResourceLoader.setCache(CacheScope.MODULE, ResourceTypes.ncs, name, ncs);
      NWScript.Refresh(name.toLowerCase());
    }
  }

  /** Use other tables from the next cast on. */
  setTables(tables: TableFiles): void {
    if (this.#phase !== 'stopped') this.#tables.lay(tables);
  }

  setPaused(paused: boolean): void {
    if (!this.#playable || paused === this.paused) return;
    AutoPauseManager.SetPausedByCombat(paused);
    this.onChange?.();
  }

  /** Nothing is drawn while its tab is not on screen. */
  setShown(shown: boolean): void {
    this.#rest.setShown(shown);
  }

  /** Draw again for a moment: something changed that a paused game shows. */
  wake(): void {
    this.#rest.wake();
  }

  /** Pause, let one sixtieth of a second of the game go by, and draw it. `beforeDraw` can place the camera. */
  step(beforeDraw?: () => void): void {
    if (!this.#playable || this.#isAhead) return;
    const { game, look } = this.#chance(this.#cast?.seed);
    game(() => this.#advance());
    if (!this.#playable) return;
    beforeDraw?.();
    look(drawStep);
  }

  /** Runs what a step does, and what drawing it does, with chance and the clock its own when there is a seed. */
  #chance(seed: number | undefined): Record<'game' | 'look', (work: () => void) => void> {
    if (seed === undefined) return { game: (work) => work(), look: (work) => work() };
    const first = Math.round((this.castRecord?.length ?? 0) / STEP_SECONDS);
    const [game, look] = [new SteadySteps(seed, STEP_SECONDS, first), new SteadySteps(~seed, STEP_SECONDS, first)];
    return { game: (work) => game.run(work), look: (work) => look.run(work) };
  }

  /** Pause, and let a step go by unseen. */
  #advance(): void {
    if (!this.#playable) return;
    this.setPaused(true);
    this.wake();
    const update = GameState.Mode === EngineMode.INGAME ? GameLoop.UpdateIngame
      : GameState.Mode === EngineMode.DIALOG ? GameLoop.UpdateDialog : undefined;
    if (!update) return;
    const { timeScale } = GameState;
    GameState.State = EngineState.RUNNING;
    GameState.timeScale = 1;
    try {
      update(STEP_SECONDS);
    } finally {
      GameState.State = EngineState.PAUSED;
      GameState.timeScale = timeScale;
    }
    this.#ticked();
  }

  get hasSecondHero(): boolean { return !!this.#second.creature; }

  /** Who plays each hero, when it is not a person. */
  get drivers(): readonly (HeroDriverKind | undefined)[] { return this.#kinds; }

  /** Let someone else play a hero, counted from 0, or give them back to a person. They stay with a restart. */
  setDriver(hero: number, kind: HeroDriverKind | undefined): void {
    this.#kinds = [0, 1].map((i) => (i === hero ? kind : this.#kinds[i]));
    if (this.#playable) this.#seat();
    this.onChange?.();
  }

  /** The fight begins, or goes on from a checkpoint. */
  #takeSeats(): void {
    this.#fighting.clear();
    this.#moves = new MoveWatch(this.#scenario.moves);
    this.#seat();
  }

  #seat(): void {
    const seats = [() => GameState.PartyManager.party[0] as Creature | undefined, () => this.#second.creature];
    this.#drivers = seats.flatMap((hero, i) => {
      const kind = this.#kinds[i];
      return kind && this.#moves ? [new HeroDriver(kind, hero, this.#moves)] : [];
    });
  }

  get #heroes(): Creature[] {
    return [GameState.PartyManager.party[0] as Creature | undefined, this.#second.creature].filter((hero): hero is Creature => !!hero);
  }

  /** Hostile creatures near that are up, those that have joined the fight first. */
  #foesUp(): Creature[] {
    const [leader] = this.#heroes;
    if (!leader) return [];
    const named = this.#scenario.start.hostile.map((tag) => tag.toLowerCase());
    const up = this.#near().filter((creature) => creature !== leader && !creature.isDead() && creature.isHostile(leader));
    for (const creature of up) {
      if (creature.combatData.combatState || named.includes((creature.getTag() || '').toLowerCase())) this.#fighting.add(creature);
    }
    return [...up.filter((creature) => this.#fighting.has(creature)), ...up.filter((creature) => !this.#fighting.has(creature))];
  }

  /**
   * Play the fight to its end without showing it, as fast as it goes. What
   * chance and the clock do comes from the seed. Undefined when it was called off.
   */
  async playOut({ seed, drivers, signal }: PlayOutOptions): Promise<FightResult | undefined> {
    if (!this.#playable || this.#phase !== 'fighting' || this.#isPlayingOut) throw new Error('The fight has to be running first.');
    this.stopCast();
    const kinds = this.#kinds;
    const { holdTick } = GameLoop;
    this.#kinds = [...drivers];
    this.#takeSeats();
    const moves = this.#moves!;
    const tally = new FightTally(this.#heroes, moves);
    const steps = new SteadySteps(seed, STEP_SECONDS);
    const begun = this.#elapsed;
    let settledAt = 0;
    let outcome: FightOutcome | undefined;
    this.#isPlayingOut = true;
    GameLoop.holdTick = () => true;
    try {
      for (let i = 1; !outcome; i++) {
        steps.run(() => this.#stepUnseen());
        if (GameState.module !== this.#module) {
          outcome = 'left';
          break;
        }
        const seconds = this.#elapsed - begun;
        const foes = this.#foesUp().filter((creature) => this.#fighting.has(creature));
        tally.tick(this.#elapsed, foes);
        const isDown = this.#heroes.every((hero) => hero.isDead());
        // Someone who only just fell, or a foe not turned hostile yet, does not end it.
        if (!isDown && (foes.length || !this.#fighting.size || this.#start?.waitingFor.length)) settledAt = seconds;
        // A foe that gives up starts talking, and has lost by then.
        if (GameState.Mode !== EngineMode.INGAME) outcome = foes.length || !this.#fighting.size ? 'talk' : 'won';
        else if (this.phase === 'over') outcome = 'lost';
        else if (seconds - settledAt >= OVER_AFTER) outcome = isDown ? 'lost' : 'won';
        else if (seconds >= this.#scenario.longest) outcome = 'too long';
        if (i % STEPS_AT_ONCE === 0) await nextTask();
        if (signal?.aborted || this.phase === 'stopped') return undefined;
      }
      return tally.result(seed, outcome, this.#elapsed - begun);
    } finally {
      tally.stop();
      this.#isPlayingOut = false;
      this.#kinds = kinds;
      GameLoop.holdTick = holdTick;
      // Its times were the fight's own, which the page's clock is behind.
      AutoPauseManager.ClearEnemySighted();
      if (this.#playable) {
        this.#seat();
        this.setPaused(true);
      }
    }
  }

  /** What the game's own loop does with a frame, but for the drawing. */
  #stepUnseen(): void {
    if (this.paused) AutoPauseManager.Unpause();
    for (const box of [...GameState.MenuManager.activeModals]) box.close();
    if (this.#phase === 'fighting') GameState.timeScale = 1;
    GameState.delta = STEP_SECONDS;
    GameState.deltaTime += STEP_SECONDS;
    GameState.deltaTimeFixed += STEP_SECONDS;
    GameLoop.updateRealTime(STEP_SECONDS);
    if (GameState.Mode === EngineMode.INGAME) GameLoop.UpdateIngame(STEP_SECONDS);
    if (GameState.module !== this.#module) return;
    flushWorldRoots();
    this.#ticked();
  }

  /** Has the second hero do something with the foe that the first one fights or looks at, or else the nearest. */
  orderSecondHero(order: HeroOrder): void {
    if (!this.#playable || this.#phase !== 'fighting') return;
    const [leader]: Creature[] = GameState.PartyManager.party;
    const foes = this.#near().filter((creature) => creature.isHostile(leader) && !creature.isDead());
    const looked = [leader?.combatData.lastAttackTarget, GameState.CursorManager.selectedObject];
    const nearest = foes.slice().sort((a, b) => a.position.distanceTo(leader.position) - b.position.distanceTo(leader.position))[0];
    const problem = this.#second.order(order, foes.find((foe) => looked.includes(foe)) ?? nearest);
    if (problem) throw new Error(problem);
  }

  /** The party and everyone near it. */
  people(): CombatSimPerson[] {
    const [leader]: Creature[] = GameState.PartyManager.party;
    const heroes = [leader, this.#second.creature];
    return this.#near().map((creature) => ({
      id: creature.id, name: String(creature.getName() || creature.getTag() || ''), tag: creature.getTag() || '',
      hostile: creature !== leader && creature.isHostile(leader),
      hero: heroes.indexOf(creature) + 1 || undefined,
    }));
  }

  #near(): Creature[] {
    if (!this.#playable) return [];
    const { party }: { party: Creature[] } = GameState.PartyManager;
    const [leader] = party;
    if (!leader) return [...party];
    return [...party, ...GameState.module.area.creatures.filter((creature) => creature.spawned && !creature.destroyed && !party.includes(creature)
      && creature.position.distanceTo(leader.position) <= FOE_RANGE)];
  }

  get casting(): boolean { return !!this.#cast; }

  #isAhead = false;

  /**
   * Run the cast on from where it is to `seconds` after it began, without its sounds and as fast as it goes, and pause there.
   * Particles only move when they are drawn, so each step is. False when it was called off or the cast ended first.
   * With a `seed` chance is the same each time.
   */
  async runAhead(
    seconds: number, { beforeDraw, isOff, seed }: { beforeDraw?: () => void; isOff?: () => boolean; seed?: number } = {},
  ): Promise<boolean> {
    const cast = this.#cast;
    const goesOn = () => !!cast && this.#cast === cast && this.#playable && !isOff?.();
    // One that was called off has to put the loop back first.
    while (this.#isAhead) await nextTask();
    if (!goesOn()) return false;
    cast!.seed = seed;
    const isThere = () => cast!.recorder.record.length >= seconds - STEP_SECONDS / 2;
    // The first step is what puts anything on the stage.
    if (cast!.recorder.record.length > 0 && isThere()) {
      this.setPaused(true);
      return true;
    }
    this.#isAhead = true;
    const { holdTick } = GameLoop;
    let patience = LONGEST_LOAD;
    const { game, look } = this.#chance(seed);
    GameLoop.holdTick = () => true;
    AudioEmitter.skipOneShots = true;
    try {
      this.setPaused(true);
      for (let i = 1; goesOn(); i++) {
        game(() => this.#advance());
        const began = performance.now();
        while (goesOn() && this.#awaitsModels() && performance.now() - began < patience) await nextTask();
        patience -= performance.now() - began;
        if (i % STEPS_AT_ONCE === 0) await nextTask();
        if (!goesOn()) break;
        beforeDraw?.();
        look(drawStep);
        if (isThere()) return true;
      }
      return false;
    } finally {
      this.#isAhead = false;
      AudioEmitter.skipOneShots = false;
      GameLoop.holdTick = this.phase === 'stopped' ? null : holdTick;
      this.wake();
    }
  }

  /** Whether an effect has begun whose model is still being loaded. */
  #awaitsModels(): boolean {
    return [...this.#near().flatMap(({ effects }) => effects), ...GameState.module.effects].some((effect) => effect?.isLoadingModels);
  }

  /** Every cast from now on begins from how things stand now. */
  setStage(): void {
    if (!this.#playable || this.#cast) return;
    this.#stage = StageState.take();
    this.#standing = StageState.standing();
    this.onChange?.();
  }

  /** Put everyone back where a cast begins. */
  resetStage(): void {
    if (!this.#playable) return;
    this.stopCast();
    this.#stage ??= StageState.take();
    if (!this.#standing.size) this.#standing = StageState.standing();
    this.#second.stop();
    const gone = this.#stage.restore(this.#standing);
    GameState.timeScale = Math.min(1, this.#speed);
    if (gone.length) this.notes.push(`${gone.join(', ')} can't be brought back. Restart the fight for that.`);
    if (this.#phase === 'over') this.#phase = 'fighting';
    clearReach();
    this.onChange?.();
  }

  /** Put the stage back and play one power or script on it, recording what happens. */
  cast(order: CastOrder): void {
    if (!this.#playable) throw new Error('The fight has to be running first.');
    if (GameState.Mode !== EngineMode.INGAME) throw new Error('This has to wait until the conversation is over.');
    this.resetStage();
    const people = this.#near();
    const caster = people.find((creature) => creature.id === order.by);
    const target = people.find((creature) => creature.id === order.at);
    if (!caster || !target) throw new Error(`Whoever ${caster ? 'this is aimed at' : 'casts this'} is no longer near.`);
    if (order.apart !== undefined && caster !== target) {
      const apart = standApart(caster, target, order.apart);
      if (Math.abs(apart - order.apart) > NEAR_ENOUGH) {
        this.notes.push(`There is no room to stand ${order.apart} m apart here. They are ${apart.toFixed(1)} m apart.`);
      }
    }
    this.#standing = StageState.standing();

    // Only when it changes: in between, the camera stays where it was turned to.
    const framed = [order.by, order.at, order.apart].join();
    if (framed !== this.#framed) frame(caster, target);
    this.#framed = framed;

    const undo = [holdSaves(people, order.saves), order.dice ? holdDice() : () => {}, order.quiet ? silence(people) : () => {}];
    caster.combatData.lastSpellTarget = target;
    const root = order.script && this.#rootScript(order.script);
    const recorder = new CastRecorder({ order, caster, target, people, root });
    this.castRecord = recorder.record;
    this.#cast = { recorder, undo: () => undo.forEach((each) => each()) };
    if (root) root.run(caster, 0);
    else castPower(caster, target, order.power ?? -1);
    if (this.paused) AutoPauseManager.SetPausedByCombat(false);
    this.onChange?.();
  }

  #rootScript({ name, ncs }: NonNullable<CastOrder['script']>): NWScriptInstance {
    const script = new NWScript(ncs);
    script.name = name;
    return script.newInstance();
  }

  /** Let go of the cast going on. What it began goes on by itself. */
  stopCast(): void {
    this.#cast?.recorder.stop();
    this.#endCast();
  }

  #endCast(): void {
    const cast = this.#cast;
    if (!cast) return;
    this.#cast = null;
    cast.undo();
  }

  /** After each step of the game. */
  #ticked(): void {
    this.#start?.applyToArrivals();
    this.#second.tick();
    if (this.#phase === 'fighting') this.#drive();
    if (!this.#stage && this.#phase === 'fighting' && !this.#start?.waitingFor.length) this.setStage();
    if (!this.#cast) return;
    // The game pauses by itself for its player's sake; here it would only cut the cast in two.
    if (AutoPauseManager.AutoPaused) AutoPauseManager.Unpause();
    this.#cast.recorder.tick();
    if (!this.castRecord?.ended) return;
    this.#endCast();
    AutoPauseManager.SetPausedByCombat(true);
    this.onChange?.();
    this.onCastEnd?.();
  }

  #drive(): void {
    // Without anyone to play, or with everyone keeping still for a cast, there is nothing to look out for.
    if (!this.#moves || this.#cast || !(this.#drivers.length || this.#isPlayingOut)) return;
    const foes = this.#foesUp();
    const heroes = this.#heroes;
    this.#moves.tick(this.#elapsed, foes, heroes);
    for (const driver of this.#drivers) driver.tick(this.#elapsed, foes, heroes);
  }

  /** 1 is the game's own speed. Faster runs more steps of the same size, so the fight plays the same. */
  setSpeed(speed: number): void {
    if (!(speed > 0)) return;
    this.#speed = speed < 1 ? speed : Math.round(speed);
    if (this.#playable) GameState.timeScale = Math.min(1, this.#speed);
    this.onChange?.();
  }

  readonly #afterUpdate = (delta: number) => {
    if (this.#phase === 'loading' || this.#phase === 'stopped') return;
    if (GameState.module !== this.#module) {
      // A door or a script took the hero elsewhere.
      if (this.#phase !== 'left') this.#setPhase('left');
      return;
    }
    if (!this.paused || AutoPauseManager.AutoPaused) this.#ticked();
    for (let i = 1; i < this.#speed && GameState.Mode === EngineMode.INGAME && !this.paused; i++) {
      GameLoop.UpdateIngame(delta);
      if (GameState.module !== this.#module) return;
      this.#ticked();
    }
    const notes = this.#start?.notes.splice(0) ?? [];
    if (notes.length) {
      this.notes.push(...notes);
      this.onChange?.();
    }
  };

  #ended(): void {
    if (this.#phase === 'fighting') this.#setPhase('over');
  }

  #setPhase(phase: CombatSimPhase): void {
    this.#phase = phase;
    this.onChange?.();
  }

  status(): CombatSimStatus {
    const party: Creature[] = this.#playable ? GameState.PartyManager.party : [];
    const [leader] = party;
    const creatures: Creature[] = this.#playable ? GameState.module.area?.creatures ?? [] : [];
    return {
      phase: this.#phase,
      paused: this.paused,
      speed: this.#speed,
      elapsed: this.#elapsed,
      heroes: party.map(describeFighter),
      foes: leader
        ? creatures.filter((creature) => creature.spawned && !party.includes(creature) && creature.isHostile(leader)
          && creature.position.distanceTo(leader.position) <= FOE_RANGE).map(describeFighter)
        : [],
      waitingFor: this.#start?.waitingFor ?? [],
    };
  }

  #disposeModule(): void {
    try {
      GameState.module?.dispose();
    } catch (e) {
      console.error('CombatSimSession', e);
    }
    GameState.module = undefined as unknown as Module;
    this.#module = null;
  }

  /** End the fight and leave the page as it was before it. */
  stop(): void {
    if (this.#phase === 'stopped') return;
    this.stopCast();
    clearReach();
    this.#stage = null;
    this.#phase = 'stopped';
    GameStateEvents.removeEventListener('afterUpdate', this.#afterUpdate);
    this.#rest.end();
    GameOverManager.onGameEnd = null;
    this.#disposeModule();
    if (GameState.Ready) {
      ModuleLoadCoordinator.UnloadModule();
      EngineModeController.SetEngineMode(EngineMode.LOADING);
      NWScript.Reload();
      GameState.GlobalVariableManager.Init();
      GameState.PartyManager.ResetForNewGame();
    }
    this.#second.leave();
    ResourceLoader.ClearCache(CacheScope.MODULE);
    this.#tables.restore();
    ForgePreviewHost.clearForgePreviewViewport();
    const { canvas } = GameState;
    if (canvas) {
      canvas.style.width = '0';
      canvas.style.height = '0';
      for (const property of ['position', 'left', 'top']) canvas.style.removeProperty(property);
    }
    GameState.loadingModule = false;
    GameState.PartyManager.PlayerTemplate = this.#before.playerTemplate;
    GameState.PartyManager.ActualPlayerTemplate = this.#before.actualPlayerTemplate;
    ModuleLoadCoordinator.skipAutoSave = this.#before.skipAutoSave;
    SaveGame.saves = this.#before.saves;
    GameFileSystem.unmountMemoryFolder(CurrentGame.gameinprogress_dir);
    GameFileSystem.unmountMemoryFolder(SaveGame.base_directory);
    CombatSimSession.current = null;
    this.onChange?.();
  }
}

/** Draw the game with a step gone by since it was last drawn. Particles move only as they are drawn, and a paused game's stand still. */
function drawStep(): void {
  const { State } = GameState;
  const { fixedDelta } = GameLoop;
  GameState.State = EngineState.RUNNING;
  GameLoop.fixedDelta = STEP_SECONDS;
  try {
    GameLoop.present();
  } finally {
    GameLoop.fixedDelta = fixedDelta;
    GameState.State = State;
  }
}

/** Lets the page do what it has waiting. A timer would wait longer than that. */
function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(0);
  });
}

/** As a script's ActionCastSpellAtObject does for one that need not know the power or pay for it. */
function castPower(caster: Creature, target: Creature, power: number): void {
  const { INT, DWORD, FLOAT } = ActionParameterType;
  const action = new GameState.ActionFactory.ActionCastSpell();
  const { x, y, z } = target.position;
  const parameters: [number, number][] = [
    [INT, power], [INT, -1], [INT, 0], [INT, 0], [INT, 0], [DWORD, target.id], [FLOAT, x], [FLOAT, y], [FLOAT, z], [INT, 0], [INT, -1], [INT, -1],
  ];
  parameters.forEach(([type, value], i) => action.setParameter(i, type, value));
  caster.actionQueue.add(action);
}

/** How far round the caster to look for room, in degrees, the least first. */
const TURNS = [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180];
/** How far to the side of the leader the camera stands, in radians. */
const SIDEWAYS = 0.5;
/** Metres that make no difference. */
const NEAR_ENOUGH = 0.1;

/**
 * Move the target so many metres from the caster and turn them to each other:
 * on the side it is on, or the nearest one with room. Returns how far apart they are.
 */
function standApart(caster: Creature, target: Creature, metres: number): number {
  const away = new Vector3().subVectors(target.position, caster.position).setZ(0);
  if (away.length() < NEAR_ENOUGH) away.set(Math.cos(caster.rotation.z + Math.PI / 2), Math.sin(caster.rotation.z + Math.PI / 2), 0);
  const direction = Math.atan2(away.y, away.x);
  const distance = () => Math.hypot(target.position.x - caster.position.x, target.position.y - caster.position.y);
  let best = new Vector3().copy(target.position);
  let off = Infinity;
  for (const turn of TURNS) {
    const angle = direction + turn * Math.PI / 180;
    const { x, y, z } = caster.position;
    standCreatedCreature(target, GameState.module.area, new Vector3(x + Math.cos(angle) * metres, y + Math.sin(angle) * metres, z));
    const miss = Math.abs(distance() - metres);
    if (miss < off) {
      off = miss;
      best = new Vector3().copy(target.position);
    }
    if (off <= NEAR_ENOUGH) break;
  }
  applyLocalJump(target, best.x, best.y, best.z, target.rotation.z);
  caster.setFacingObject(target);
  target.setFacingObject(caster);
  return distance();
}

/** Turn the camera so that both are in view, when one of them is whom it follows. */
function frame(caster: Creature, target: Creature): void {
  const [leader] = GameState.PartyManager.party as Creature[];
  if (caster === target || (caster !== leader && target !== leader)) return;
  const other = caster === leader ? target : caster;
  // The camera stands off to the side a little, so that the leader doesn't hide the other.
  FollowerCamera.facing = Utility.NormalizeRadian(
    Math.atan2(leader.position.y - other.position.y, leader.position.x - other.position.x) + SIDEWAYS,
  );
}

/** Decide every saving throw beforehand. Returns what lets them roll again. */
function holdSaves(people: Creature[], saves: CastOrder['saves']): () => void {
  if (saves === 'roll') return () => {};
  const decided = () => (saves === 'pass' ? 1 : 0);
  const throws = ['fortitudeSave', 'reflexSave', 'willSave'] as const;
  // Laid over the creature's own, which come back when these are gone.
  for (const creature of people) for (const each of throws) creature[each] = decided;
  return () => {
    for (const creature of people) for (const each of throws) Reflect.deleteProperty(creature, each);
  };
}

const DICE = { rollD2: 2, rollD3: 3, rollD4: 4, rollD6: 6, rollD8: 8, rollD10: 10, rollD12: 12, rollD20: 20, rollD100: 100 } as const;

/** Have all dice come out average. Returns what lets them roll again. */
function holdDice(): () => void {
  const own = Object.fromEntries(Object.keys(DICE).map((roll) => [roll, Dice[roll as keyof typeof DICE]]));
  for (const [roll, sides] of Object.entries(DICE)) Dice[roll as keyof typeof DICE] = (times = 0) => Math.round(times * (sides + 1) / 2);
  return () => { Object.assign(Dice, own); };
}

/** Take away the scripts of everyone, and of the triggers they could be put down in. Returns what gives them back. */
function silence(people: Creature[]): () => void {
  const all: { scripts: Creature['scripts'] }[] = [...people, ...GameState.module.area.triggers];
  const own = all.map((each) => each.scripts);
  for (const each of all) each.scripts = {};
  return () => all.forEach((each, i) => { each.scripts = own[i]; });
}

function describeFighter(creature: Creature): CombatSimFighter {
  return {
    tag: creature.getTag() || '',
    name: String(creature.getName() || creature.getTag() || ''),
    health: Math.max(0, creature.getHP()),
    maxHealth: creature.getMaxHP(),
    force: Math.max(0, creature.getFP()),
    maxForce: creature.getMaxFP(),
  };
}
