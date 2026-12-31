import type { HeroBuild } from "@engine/combat-sim/CombatScenario";
import { CombatSimSession } from "@engine/combat-sim/CombatSimSession";
import { readCombatScenario } from "@engine/combat-sim/readCombatScenario";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { TwoDAManager } from "@core/managers/TwoDAManager";
import { gameInput } from "@engine/controls/gameKeyTarget";
import { GpuAreaView } from "@engine/render/gpu/GpuAreaView";
import { GameState } from "@engine/runtime/GameState";
import { GameStateEvents } from "@engine/runtime/GameStateEvents";
import { StageCamera } from "@engine/spell-stage/StageCamera";
import { makeStageModule, STAGE_NAME, STAGE_TARGET } from "@engine/spell-stage/makeStageModule";

/** Someone of plain human shape, in both games: everything an effect can hang on is there. In light clothes, to stand out. */
const TARGET_LOOK = 'Jedi_White_Male_01';
/** Metres from the middle to each of the two. */
const APART = 3;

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
      foes: [{ template: STAGE_TARGET, position: [0, APART, 0], facing: 270, hostile: false, still: true }],
    }));
    if (!scenario) throw new Error(problems.join(' '));
    const { rows } = TwoDAManager.datatables.get('appearance');
    const look = Object.values(rows as Record<string, { label?: string }>).findIndex(({ label }) => label === TARGET_LOOK);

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
        archives: async () => [await makeStageModule(Math.max(0, look))],
      });
      // Shown at once, not coming out of the black as when a player arrives.
      GameState.FadeOverlayManager.FadeIn(0, 0, 0, 0);
      return new SpellStage(session, giveBack);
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
  play(ncs: Uint8Array): void {
    this.#played++;
    const people = this.#session.people();
    const caster = people.find(({ hero }) => hero === 1);
    const target = people.find(({ tag }) => tag.toLowerCase() === STAGE_TARGET);
    if (!caster || !target) throw new Error('The stage did not load as it should. Close it and pick an effect again.');
    this.#session.cast({ by: caster.id, at: target.id, script: { name: 'spellpreview', ncs }, saves: 'fail', quiet: true, toTheEnd: true });
  }

  /** Play a script up to `seconds` in, unheard and at once, and pause there. It can go on from there. */
  async playTo(ncs: Uint8Array, seconds: number): Promise<boolean> {
    this.play(ncs);
    const played = this.#played;
    return this.#session.runAhead(seconds, {
      beforeDraw: this.#placeCamera,
      isOff: () => played !== this.#played,
    });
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
    if (GameState.currentCamera && GameState.module) this.camera.place(GameState.currentCamera);
  };
}
