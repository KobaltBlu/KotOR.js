import type { HeroBuild } from "@engine/combat-sim/CombatScenario";
import type { CastOrder, CastPoint, CastRecord } from "@engine/combat-sim/CastRecord";
import { CombatSimSession } from "@engine/combat-sim/CombatSimSession";
import { drawReach } from "@engine/combat-sim/drawReach";
import type { TableFiles } from "@engine/combat-sim/GameTables";
import { readCombatScenario } from "@engine/combat-sim/readCombatScenario";
import { setFaction } from "@engine/combat-sim/ScenarioStart";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { OdysseyModelEngine } from "@core/enums/odyssey/OdysseyModelEngine";
import { StandardFaction } from "@core/enums/nwscript/StandardFaction";
import { TwoDAManager } from "@core/managers/TwoDAManager";
import { applyLocalJump } from "@engine/actions/ActionJumpToPoint";
import { MDLLoader } from "@engine/loaders/MDLLoader";
import { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { OdysseyModelBinaryWriter } from "@engine/odyssey/binary/OdysseyModelBinaryWriter";
import { gameInput } from "@engine/controls/gameKeyTarget";
import { GpuAreaView } from "@engine/render/gpu/GpuAreaView";
import { GameState } from "@engine/runtime/GameState";
import { GameStateEvents } from "@engine/runtime/GameStateEvents";
import { HeldPicture } from "@engine/spell-stage/HeldPicture";
import { StageCamera } from "@engine/spell-stage/StageCamera";
import { makeStageModule, STAGE_ENEMIES, STAGE_FRIENDS, STAGE_NAME, STAGE_TARGET } from "@engine/spell-stage/makeStageModule";
import { EffectVisualEffect } from "@engine/effects/EffectVisualEffect";
import type { Creature } from "@engine/module/creature/Creature";
import type { Camera } from "@gpu/scene/Camera";
import type { Matrix4 } from "@math";

/** Someone of plain human shape, in both games: everything an effect can hang on is there. In light clothes, to stand out. */
const LOOKS = { target: 'Jedi_White_Male_01', enemy: 'Jedi_Black_Male_01', friend: 'Jedi_White_Female_01' };
/** Meters from the middle to each of the two. */
const APART = 3;
/** Where the others stand while they are wanted: the last enemy a little more than 5 meters from the target. */
const SPOTS: Record<string, [x: number, y: number]> = {
  [STAGE_ENEMIES[0]]: [-1.7, 2.1], [STAGE_ENEMIES[1]]: [-2.4, 4.6], [STAGE_ENEMIES[2]]: [-5.2, 1.6],
  [STAGE_FRIENDS[0]]: [-1.8, -2.2], [STAGE_FRIENDS[1]]: [-2.6, -4.4],
};
const NAMES: Record<string, string> = {
  [STAGE_TARGET]: 'Target', ...Object.fromEntries([...STAGE_ENEMIES.map((tag, i) => [tag, `Enemy ${i + 1}`]), ...STAGE_FRIENDS.map((tag, i) => [tag, `Friend ${i + 1}`])]),
};
/** Under the floor, further down than a spell reaches. */
const AWAY = -60;
const RECORD_SEED = 1;
/** The same each time, so that a moment looks the same whenever it is gone to. */
const SEEK_SEED = 1;
/** Seconds that make no difference: half a step. */
const SAME_MOMENT = 1 / 120;
/** How long an area stays on the ground, in seconds. */
const REACH_SECONDS = 1;

const isSame = (a?: Uint8Array, b?: Uint8Array): boolean => a === b || (!!a && a.length === b?.length && a.every((byte, i) => byte === b[i]));

const tagOf = (creature: Creature): string => creature.getTag() || '';

/** Who someone on the stage is to a spell. */
export type StageRole = 'caster' | 'target' | 'enemy' | 'friend';

/** What a cast did, and who was there when it began, by object id. */
export interface StageCast {
  record: CastRecord;
  people: Map<number, { role: StageRole; position: CastPoint }>;
}

/** Whom a power is aimed at. */
export type StageAim = 'target' | 'caster';

export interface StagePlay {
  /** Those near the target and the caster are there too. */
  crowd?: boolean;
  /** What becomes of every saving throw. */
  saves?: CastOrder['saves'];
  /** Meters between the caster and the target. As the stage has them when left out. */
  apart?: number;
}

/**
 * An empty floor with a caster and a target on it, where the real engine plays
 * small scripts to show what they look like.
 */
export class SpellStage {
  /** Told when it was paused, let go on, or came to the end of what it played. */
  onChange: (() => void) | null = null;
  /** Told when what it played is over. It is paused by then. */
  onEnd: (() => void) | null = null;
  readonly camera = new StageCamera(() => this.#session.wake());

  readonly #session: CombatSimSession;
  /** Counts plays, so that running ahead stops for a newer one. */
  #played = 0;
  #hasCrowd = true;
  readonly #drafts = new Set<string>();
  readonly #picture = new HeldPicture();
  #tables: TableFiles;
  /** The script it plays, while nothing it shows was changed since. */
  #playing: ({ ncs: Uint8Array } & StagePlay) | undefined;

  private constructor(session: CombatSimSession, private readonly giveBack: () => void, tables: TableFiles){
    this.#session = session;
    this.#tables = tables;
    this.#session.onChange = () => this.onChange?.();
    this.#session.onCastEnd = () => this.onEnd?.();
    GameStateEvents.addEventListener('afterUpdate', this.#placeCamera);
  }

  /** `host` is the element it is shown in, `tables` what to use in place of the game's own. */
  static async open(host: HTMLElement, inUse: string, tables: TableFiles = {}): Promise<SpellStage> {
    const game = GameState.GameKey === GameEngineType.TSL ? 'k2' : 'k1';
    const { value: scenario, problems } = readCombatScenario(JSON.stringify({
      game, module: STAGE_NAME,
      heroes: [{ build: { name: 'Caster', class: 'Jedi Consular', level: 8 }, position: [0, -APART, 0], facing: 90 }],
      foes: [
        { template: STAGE_TARGET, position: [0, APART, 0], facing: 270, still: true },
        ...Object.entries(SPOTS).map(([template, [x, y]]) => ({ template, position: [x, y, 0], facing: STAGE_FRIENDS.includes(template) ? 90 : 270, still: true })),
      ],
    }));
    if (!scenario) throw new Error(problems.join(' '));
    const { rows } = TwoDAManager.datatables.get('appearance');
    const labels = Object.values(rows as Record<string, { label?: string }>).map(({ label }) => label);
    const look = (label: string) => Math.max(0, labels.indexOf(label));

    // It only shows the game: no menus over it, and no keys or pad to walk away with.
    const { hideHud } = GpuAreaView;
    const giveBack = () => {
      GpuAreaView.hideHud = hideHud;
      gameInput.off = false;
    };
    GpuAreaView.hideHud = true;
    gameInput.off = true;
    try {
      const session = await CombatSimSession.start(host, {
        scenario, inUse, tables,
        builds: scenario.heroes.map(({ build }) => build as HeroBuild),
        scripts: new Map(),
        archives: async () => [await makeStageModule(
          { target: look(LOOKS.target), enemy: look(LOOKS.enemy), friend: look(LOOKS.friend) },
          GameState.GameKey === GameEngineType.TSL ? OdysseyModelEngine.K2 : OdysseyModelEngine.K1,
        )],
      });
      // Shown at once, not coming out of the black as when a player arrives.
      GameState.FadeOverlayManager.FadeIn(0, 0, 0, 0);
      const stage = new SpellStage(session, giveBack, tables);
      for (const friend of stage.#others()) if (STAGE_FRIENDS.includes(tagOf(friend))) setFaction(friend, StandardFaction.FRIENDLY_1);
      stage.#setCrowd(false);
      return stage;
    } catch (e) {
      giveBack();
      throw e;
    }
  }

  get isPlaying(): boolean { return this.#session.casting; }
  get paused(): boolean { return this.#session.paused; }
  get speed(): number { return this.#session.speed; }
  /** Game seconds since what it plays began. */
  get seconds(): number { return this.#session.castRecord?.length ?? 0; }

  /** Clear the stage and play a compiled script, run by the caster at the target, until the last of it has faded. */
  play(ncs: Uint8Array, { crowd = false, saves = 'fail', apart }: StagePlay = {}): void {
    this.#cast('target', { script: { name: 'spellpreview', ncs }, saves, apart, until: 'faded' }, crowd);
    this.#playing = { ncs, crowd, saves, apart };
  }

  /** Clear the stage and have the caster use one of the game's powers, with everyone there, until the last of it has faded. */
  playPower(power: number, aim: StageAim, saves: CastOrder['saves'] = 'fail'): void {
    this.#cast(aim, { power, saves, until: 'faded' }, true);
  }

  /**
   * Have a power used unheard and as fast as it goes, and write down what its scripts do.
   * Dice come out average and chance is the same each time, so two of them differ only by their saves. Nothing when something else was played meanwhile.
   */
  async recordPower(power: number, aim: StageAim, saves: 'pass' | 'fail'): Promise<StageCast | undefined> {
    this.#cast(aim, { power, saves, dice: 'average', until: 'given' }, true);
    const caster = GameState.PartyManager.party[0] as Creature;
    // Some powers heal only someone who is hurt.
    caster.setHP(Math.max(1, Math.floor(caster.getMaxHP() / 2)));
    const record = this.#session.castRecord!;
    const people: StageCast['people'] = new Map();
    for (const creature of this.#everyone()) {
      const tag = tagOf(creature);
      const role = creature === caster ? 'caster' : tag === STAGE_TARGET ? 'target' : STAGE_FRIENDS.includes(tag) ? 'friend' : 'enemy';
      const { x, y, z } = creature.position;
      people.set(creature.id, { role, position: [x, y, z] });
    }
    const played = this.#played;
    await this.#session.runAhead(Infinity, { beforeDraw: this.#placeCamera, isOff: () => played !== this.#played, seed: RECORD_SEED });
    if (played !== this.#played) return undefined;
    this.#session.resetStage();
    return { record, people };
  }

  #cast(aim: StageAim, order: Omit<CastOrder, 'by' | 'at' | 'quiet'>, crowd: boolean): void {
    this.#played++;
    this.#playing = undefined;
    this.#setCrowd(crowd);
    const people = this.#session.people();
    const caster = people.find(({ hero }) => hero === 1);
    const target = people.find(({ tag }) => tag === STAGE_TARGET);
    if (!caster || !target) throw new Error('The stage did not load as it should. Close it and pick an effect again.');
    this.#session.cast({ ...order, by: caster.id, at: (aim === 'caster' ? caster : target).id, quiet: true });
  }

  /**
   * Show a script as it is `seconds` in, unheard, and pause there. It can go on from there.
   * One that is already playing and not yet there only goes on; any other begins anew, and nothing of the way is seen.
   */
  async playTo(ncs: Uint8Array, seconds: number, how: StagePlay = {}): Promise<boolean> {
    const letGo = this.#picture.hold();
    try {
      if (!this.#isOnTheWay(ncs, seconds, how)) this.play(ncs, how);
      const played = this.#played;
      return await this.#session.runAhead(seconds, {
        beforeDraw: this.#placeCamera,
        isOff: () => played !== this.#played,
        seed: SEEK_SEED,
      });
    } finally {
      letGo();
    }
  }

  #isOnTheWay(ncs: Uint8Array, seconds: number, { crowd = false, saves = 'fail', apart }: StagePlay): boolean {
    const now = this.#playing;
    return !!now && this.isPlaying && now.crowd === crowd && now.saves === saves && now.apart === apart && isSame(now.ncs, ncs) && this.seconds < seconds + SAME_MOMENT;
  }

  /** Vitality that what it plays has taken from each, or given back when less than nothing. */
  get lost(): { name: string; amount: number }[] {
    const lost = new Map<number, number>();
    for (const { on, amount } of this.#session.castRecord?.hits ?? []) lost.set(on, (lost.get(on) ?? 0) + amount);
    const people = lost.size ? this.#session.people() : [];
    return people.filter(({ id }) => lost.has(id)).map(({ id, tag }) => ({ name: NAMES[tag] ?? 'Caster', amount: lost.get(id)! }));
  }

  #everyone(): Creature[] {
    return [...GameState.PartyManager.party as Creature[], ...GameState.module.area.creatures];
  }

  #others(): Creature[] {
    return GameState.module.area.creatures.filter((creature) => tagOf(creature) in SPOTS);
  }

  /** Has the others stand where a spell can reach them, or out of sight and reach. */
  #setCrowd(isThere: boolean): void {
    if (isThere === this.#hasCrowd) return;
    this.#hasCrowd = isThere;
    // They are put back where they are now, each time something is played.
    this.#session.resetStage();
    for (const creature of this.#others()) {
      const [x, y] = SPOTS[tagOf(creature)];
      applyLocalJump(creature, x, y, isThere ? 0 : AWAY, creature.rotation.z);
      creature.container.visible = isThere;
    }
    this.#session.setStage();
  }

  /** Use other tables from the next play on. */
  setTables(tables: TableFiles): void {
    const names = new Set([...Object.keys(this.#tables), ...Object.keys(tables)] as (keyof TableFiles)[]);
    if ([...names].some((name) => !isSame(this.#tables[name], tables[name]))) this.#playing = undefined;
    this.#tables = tables;
    this.#session.setTables(tables);
  }
  /**
   * From the next play on, show this model under `name`, saved or not. It is
   * written and read again first, so what shows is what its file would hold.
   * Later changes to `model` need another call. Without one, the file is used.
   */
  setModel(name: string, model?: OdysseyModel): void {
    this.#playing = undefined;
    if (!model) {
      MDLLoader.loader.setDraft(name);
      this.#drafts.delete(name);
      return;
    }
    const game = GameState.GameKey === GameEngineType.TSL ? OdysseyModelEngine.K2 : OdysseyModelEngine.K1;
    const { mdl, mdx } = OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false, game });
    MDLLoader.loader.setDraft(name, OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false }));
    this.#drafts.add(name);
  }
  /** The camera it is seen through. */
  get lens(): Camera | undefined { return GameState.currentCamera; }

  /** Where a model on the target is, and what a part of it hangs on if it has that part, while it is there. `root` names the model's own root. */
  findPart(model: string, root: string, part: string): { root: Matrix4; parent?: Matrix4 } | undefined {
    const target = GameState.module?.area?.creatures.find((creature) => tagOf(creature) === STAGE_TARGET);
    for (const effect of target?.effects ?? []) {
      if (!(effect instanceof EffectVisualEffect)) continue;
      const shown = [effect.impact_model, effect.impact_root_model, effect.impact_head_model].find((each) => each?.name === model.toLowerCase());
      const [top, parent] = [shown?.nodes.get(root.toLowerCase()), shown?.nodes.get(part.toLowerCase())?.parent];
      if (!shown || !top) continue;
      shown.flushPose();
      parent?.updateWorldMatrix(true, false);
      top.updateWorldMatrix(true, false);
      return { root: top.matrixWorld.clone(), parent: parent?.matrixWorld.clone() };
    }
    return undefined;
  }

  setPaused(paused: boolean): void { this.#session.setPaused(paused); }
  step(): void { this.#session.step(this.#placeCamera); }
  setSpeed(speed: number): void { this.#session.setSpeed(speed); }
  setShown(shown: boolean): void { this.#session.setShown(shown); }

  /** Take everything off the stage and stop. */
  clear(): void {
    this.#played++;
    this.#playing = undefined;
    this.#session.resetStage();
    this.#session.setPaused(true);
  }

  close(): void {
    this.#played++;
    for (const name of [...this.#drafts]) this.setModel(name);
    GameStateEvents.removeEventListener('afterUpdate', this.#placeCamera);
    this.#session.onChange = null;
    this.#session.onCastEnd = null;
    this.#session.stop();
    this.giveBack();
  }

  /** Look at the target alone and at what is over it, now and when the view is reset. */
  watchTarget(): void {
    this.camera.startAt({ x: 0, y: APART, z: 1.7 }, 6.5);
  }

  /** Look at the caster and the target from the side, `apart` meters from one another, now and when the view is reset. */
  watchBoth(apart: number): void {
    this.camera.startAt({ x: 0, y: apart / 2 - APART, z: 1.2 }, Math.max(6, apart * 1.25));
  }

  readonly #placeCamera = () => {
    if (!GameState.currentCamera || !GameState.module) return;
    this.camera.place(GameState.currentCamera);
    // A leader goes for the nearest enemy when a round of combat ends. This one only casts.
    const { combatRound } = GameState.PartyManager.party[0] as Creature;
    if (combatRound) combatRound.disengaged = true;
    const record = this.#session.castRecord;
    if (record) drawReach(record.reaches.filter(({ at, size }) => size !== undefined && record.length - at < REACH_SECONDS));
  };
}
