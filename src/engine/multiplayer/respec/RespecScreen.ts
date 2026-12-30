import type { GFFObject } from "@core/resource/GFFObject";
import { CreatureClass } from "@engine/combat/CreatureClass";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { charGenClasses } from "@engine/games/CharGenClasses";
import { CharGenCustomStep } from "@engine/managers/CharGenManager";
import type { Creature } from "@engine/module/creature/Creature";
import { choicesOf } from "@engine/multiplayer/hero/makeHero";
import { JEDI_PATHS } from "@engine/multiplayer/hero/jediTraining";
import type { LobbyRow } from "@engine/multiplayer/lobby/lobbyRows";
import type { RespecChoices } from "@engine/multiplayer/orders/workOrders";
import type { RestartingCompanion } from "@engine/multiplayer/respec/companionStart";
import { abilityPointsOf, clearLevels, isJediPath, levelsOf, planLevels, readCopy, readyForLevel, startingClasses } from "@engine/multiplayer/respec/startOver";
import type { LevelPlan } from "@engine/multiplayer/respec/startOver";
import { GameState } from "@engine/runtime/GameState";

export interface RespecOffer {
  fee: number;
  /** The player's own character, with the history of their levels. */
  file: GFFObject;
  /** Only the host has any. */
  companions: () => RestartingCompanion[];
}

const NO_CLASS = -1;
const classRow = (classId: number, act: () => void): LobbyRow => {
  const cls = new CreatureClass(classId);
  return { getName: () => cls.getName(), help: cls.getDescription(), act };
};

/**
 * Has a player build a character anew on the game's own screens. All of it
 * happens to a copy, so nothing changes until they agree to the result.
 */
export class RespecScreen {
  #offer?: RespecOffer;
  /** The character being built. */
  #copy?: Creature;
  /** Everyone read for this offer. */
  #copies: Creature[] = [];
  #plan: LevelPlan = [];
  #choices: RespecChoices = { classId: NO_CLASS, path: NO_CLASS, abilities: [], skills: [], feats: [], levels: [] };
  #npcId?: number;
  #module?: unknown;
  #isAsking = false;

  /** `npcId` is given when it is about a companion. */
  constructor(private send: (choices: RespecChoices, npcId?: number) => void){}

  /** Passed over while the player is still busy with the last one. */
  offer(offer: RespecOffer): void {
    if(this.#copy || this.#isAsking) return;
    this.stop();
    this.#offer = offer;
    this.#module = GameState.module;
  }

  /** Call every frame. */
  update(): void {
    if(this.#module && this.#module !== GameState.module) this.stop();
    const offer = this.#offer;
    const { InGameConfirm, activeModals } = GameState.MenuManager;
    if(!offer || GameState.Mode !== EngineMode.INGAME || InGameConfirm.isVisible() || activeModals.length) return;
    this.#offer = undefined;
    const { fee } = offer;
    if(GameState.PartyManager.Gold < fee){
      InGameConfirm.fromString(`Starting over costs ${fee} credits. You have ${GameState.PartyManager.Gold}.`);
      return;
    }
    this.#isAsking = true;
    InGameConfirm.showYesNo(
      `Start over from level 1 for ${fee} credits?\n\nExperience is kept, and every level is chosen again. Nothing changes until the end.`,
      () => { this.#isAsking = false; this.#pickWho(offer); }, () => this.stop(),
    );
  }

  /** Leaves everything as it was. */
  stop(): void {
    const { CharGenManager, LevelUpManager } = GameState;
    this.#offer = this.#module = this.#npcId = undefined;
    this.#isAsking = false;
    const isBuilding = !!this.#copy;
    this.#copy = undefined;
    for(const copy of this.#copies.splice(0)) copy.destroy();
    if(!isBuilding) return;
    CharGenManager.rebuild = undefined;
    LevelUpManager.rebuild = undefined;
    LevelUpManager.clear();
    CharGenManager.resetChargenProgress();
    (CharGenManager as { selectedCreature?: unknown }).selectedCreature = undefined;
  }

  #page(title: string, rows: LobbyRow[]): void {
    GameState.MenuManager.MenuMultiplayer.openPage(title, rows.map((row) => ({
      ...row, act: () => { GameState.MenuManager.MenuMultiplayer.close(); if(this.#module) row.act?.(); },
    })));
  }

  #pickWho(offer: RespecOffer): void {
    if(!this.#module) return;
    const companions = offer.companions();
    const hero = readCopy(offer.file);
    this.#copies = [hero, ...companions.map(({ start }) => start)];
    if(!companions.length){
      this.#pickClass(hero);
      return;
    }
    const rows: LobbyRow[] = [
      { getName: () => hero.getName(), help: 'Choose a class, abilities, skills and feats, then every level after the first.', act: () => this.#pickClass(hero) },
      ...companions.map((companion): LobbyRow => ({
        getName: () => companion.name,
        help: 'Choose every level again since they joined you. Their class stays the same.',
        act: () => { void this.#beginCompanion(companion); },
      })),
    ];
    this.#page('Who Starts Over?', rows);
  }

  async #beginCompanion({ npcId, start, plan }: RestartingCompanion): Promise<void> {
    this.#begin(start, plan);
    this.#npcId = npcId;
    // The level-up screen measures the body to frame it.
    await start.loadModel();
    if(this.#copy === start) this.#nextLevel();
  }

  #begin(copy: Creature, plan: LevelPlan): void {
    this.#offer = undefined;
    this.#copy = copy;
    this.#plan = plan;
    this.#choices = { classId: NO_CLASS, path: NO_CLASS, abilities: [], skills: [], feats: [], levels: [] };
    GameState.LevelUpManager.rebuild = {
      taken: (level) => { this.#choices.levels.push(level); queueMicrotask(() => this.#nextLevel()); },
      left: () => queueMicrotask(() => this.#askToStop(() => this.#nextLevel())),
    };
  }

  #pickClass(hero: Creature): void {
    this.#page('Choose Your Class', startingClasses().map((classId) => classRow(classId, () => {
      if(!hero.classes.slice(1).some(({ id }) => isJediPath(id))) this.#make(hero, classId, NO_CLASS);
      else this.#page('Choose Your Path', JEDI_PATHS.map((path) => classRow(path.classId, () => this.#make(hero, classId, path.classId))));
    })));
  }

  async #make(hero: Creature, classId: number, path: number): Promise<void> {
    const { CharGenManager, MenuManager } = GameState;
    const points = abilityPointsOf(hero);
    this.#begin(hero, planLevels(hero, classId, path));
    this.#choices.classId = classId;
    this.#choices.path = path;
    clearLevels(hero, classId);
    hero.setHP(hero.getMaxHP());
    await Promise.all([MenuManager.EnsureLevelUpMenus(), MenuManager.ensureCustomPanel(), hero.loadModel()]);
    if(this.#copy !== hero) return;

    const slots = Object.entries(charGenClasses()).filter(([, { id }]) => id === classId).map(([slot]) => Number(slot));
    CharGenManager.selectedClass = Math[hero.gender === 0 ? 'min' : 'max'](...slots);
    CharGenManager.selectedCreature = hero as never;
    CharGenManager.rebuild = { points, done: () => this.#madeFirstLevel(), left: () => this.#askToStop() };
    CharGenManager.resetChargenProgress();
    CharGenManager.nameChosen = true;
    CharGenManager.customStep = CharGenCustomStep.ABILITIES;
    MenuManager.CharGenAbilities.setCreature(hero as never);
    MenuManager.CharGenAbilities.reset();
    MenuManager.CharGenMain.childMenu = MenuManager.CharGenCustomPanel;
    MenuManager.CharGenMain.open();
  }

  #closeMain(): void {
    const { CharGenMain } = GameState.MenuManager;
    CharGenMain.close();
    CharGenMain.childMenu = undefined as never;
  }

  #madeFirstLevel(): void {
    const { CharGenManager } = GameState;
    const copy = this.#copy;
    if(!copy) return;
    const { abilities, skills, feats } = choicesOf(0, copy);
    Object.assign(this.#choices, { abilities, skills, feats });
    this.#closeMain();
    CharGenManager.rebuild = undefined;
    CharGenManager.seedInitialLevelStat(copy as never);
    this.#nextLevel();
  }

  #nextLevel(): void {
    const copy = this.#copy;
    if(!copy) return;
    if(readyForLevel(copy, this.#plan)){
      void GameState.LevelUpManager.showLevelUpGUIAsync(copy, true).then((isShown) => { if(!isShown && this.#copy === copy) this.stop(); });
      return;
    }
    const choices = this.#choices;
    const npcId = this.#npcId;
    GameState.MenuManager.InGameConfirm.showYesNo(`${copy.getName()} is level ${levelsOf(copy)} again. Pay and keep these choices?`, () => {
      this.stop();
      this.send(choices, npcId);
    }, () => this.#askToStop(() => this.#nextLevel()));
  }

  /** `goOn` opens what the player left, when it has closed. */
  #askToStop(goOn?: () => void): void {
    if(!this.#copy) return;
    GameState.MenuManager.InGameConfirm.showYesNo('Stop, and keep the character as they were?', () => {
      if(!goOn) this.#closeMain();
      this.stop();
    }, () => goOn?.());
  }
}
