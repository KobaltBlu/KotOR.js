import type { HeroBuild } from "@engine/combat-sim/CombatScenario";
import type { CastOrder } from "@engine/combat-sim/CastRecord";
import { CombatSimSession } from "@engine/combat-sim/CombatSimSession";
import { drawReach } from "@engine/combat-sim/drawReach";
import { readCombatScenario } from "@engine/combat-sim/readCombatScenario";
import { setFaction } from "@engine/combat-sim/ScenarioStart";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { StandardFaction } from "@core/enums/nwscript/StandardFaction";
import { TwoDAManager } from "@core/managers/TwoDAManager";
import { applyLocalJump } from "@engine/actions/ActionJumpToPoint";
import { gameInput } from "@engine/controls/gameKeyTarget";
import { GpuAreaView } from "@engine/render/gpu/GpuAreaView";
import { GameState } from "@engine/runtime/GameState";
import { GameStateEvents } from "@engine/runtime/GameStateEvents";
import { StageCamera } from "@engine/spell-stage/StageCamera";
import { makeStageModule, STAGE_ENEMIES, STAGE_FRIENDS, STAGE_NAME, STAGE_TARGET } from "@engine/spell-stage/makeStageModule";
import type { Creature } from "@engine/module/creature/Creature";

/** Someone of plain human shape, in both games: everything an effect can hang on is there. In light clothes, to stand out. */
const LOOKS = { target: 'Jedi_White_Male_01', enemy: 'Jedi_Black_Male_01', friend: 'Jedi_White_Female_01' };
/** Metres from the middle to each of the two. */
const APART = 3;
/** Where the others stand while they are wanted: the last enemy a little more than 5 metres from the target. */
const SPOTS: Record<string, [x: number, y: number]> = {
  [STAGE_ENEMIES[0]]: [-1.7, 2.1], [STAGE_ENEMIES[1]]: [-2.4, 4.6], [STAGE_ENEMIES[2]]: [-5.2, 1.6],
  [STAGE_FRIENDS[0]]: [-1.8, -2.2], [STAGE_FRIENDS[1]]: [-2.6, -4.4],
};
const NAMES: Record<string, string> = {
  [STAGE_TARGET]: 'Target', ...Object.fromEntries([...STAGE_ENEMIES.map((tag, i) => [tag, `Enemy ${i + 1}`]), ...STAGE_FRIENDS.map((tag, i) => [tag, `Friend ${i + 1}`])]),
};
/** Under the floor, further down than a spell reaches. */
const AWAY = -60;
/** How long an area stays on the ground, in seconds. */
const REACH_SECONDS = 1;

const tagOf = (creature: Creature): string => creature.getTag() || '';

export interface StagePlay {
  /** Those near the target and the caster are there too. */
  crowd?: boolean;
  /** What becomes of every saving throw. */
  saves?: CastOrder['saves'];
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

  private constructor(session: CombatSimSession, private readonly giveBack: () => void){
    this.#session = session;
    this.#session.onChange = () => this.onChange?.();
    this.#session.onCastEnd = () => this.onEnd?.();
    GameStateEvents.addEventListener('afterUpdate', this.#placeCamera);
  }

  /** `host` is the element it is shown in. */
  static async open(host: HTMLElement, inUse: string): Promise<SpellStage> {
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
        scenario, inUse,
        builds: scenario.heroes.map(({ build }) => build as HeroBuild),
        scripts: new Map(),
        archives: async () => [await makeStageModule({ target: look(LOOKS.target), enemy: look(LOOKS.enemy), friend: look(LOOKS.friend) })],
      });
      // Shown at once, not coming out of the black as when a player arrives.
      GameState.FadeOverlayManager.FadeIn(0, 0, 0, 0);
      const stage = new SpellStage(session, giveBack);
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
  play(ncs: Uint8Array, { crowd = false, saves = 'fail' }: StagePlay = {}): void {
    this.#played++;
    this.#setCrowd(crowd);
    const people = this.#session.people();
    const caster = people.find(({ hero }) => hero === 1);
    const target = people.find(({ tag }) => tag === STAGE_TARGET);
    if (!caster || !target) throw new Error('The stage did not load as it should. Close it and pick an effect again.');
    this.#session.cast({ by: caster.id, at: target.id, script: { name: 'spellpreview', ncs }, saves, quiet: true, toTheEnd: true });
  }

  /** Play a script up to `seconds` in, unheard and at once, and pause there. It can go on from there. */
  async playTo(ncs: Uint8Array, seconds: number, how: StagePlay = {}): Promise<boolean> {
    this.play(ncs, how);
    const played = this.#played;
    return this.#session.runAhead(seconds, {
      beforeDraw: this.#placeCamera,
      isOff: () => played !== this.#played,
    });
  }

  /** Vitality that what it plays has taken from each, or given back when less than nothing. */
  get lost(): { name: string; amount: number }[] {
    const lost = new Map<number, number>();
    for (const { on, amount } of this.#session.castRecord?.hits ?? []) lost.set(on, (lost.get(on) ?? 0) + amount);
    const people = lost.size ? this.#session.people() : [];
    return people.filter(({ id }) => lost.has(id)).map(({ id, tag }) => ({ name: NAMES[tag] ?? 'Caster', amount: lost.get(id)! }));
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

  setPaused(paused: boolean): void { this.#session.setPaused(paused); }
  step(): void { this.#session.step(); }
  setSpeed(speed: number): void { this.#session.setSpeed(speed); }
  setShown(shown: boolean): void { this.#session.setShown(shown); }

  /** Take everything off the stage and stop. */
  clear(): void {
    this.#played++;
    this.#session.resetStage();
    this.#session.setPaused(true);
  }

  close(): void {
    this.#played++;
    GameStateEvents.removeEventListener('afterUpdate', this.#placeCamera);
    this.#session.onChange = null;
    this.#session.onCastEnd = null;
    this.#session.stop();
    this.giveBack();
  }

  readonly #placeCamera = () => {
    if (!GameState.currentCamera || !GameState.module) return;
    this.camera.place(GameState.currentCamera);
    const record = this.#session.castRecord;
    if (record) drawReach(record.reaches.filter(({ at, size }) => size !== undefined && record.length - at < REACH_SECONDS));
  };
}
