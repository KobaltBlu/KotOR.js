import { ERFObject } from "@core/resource/ERFObject";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { Utility } from "@core/utility/Utility";
import { EngineMode } from "@engine/enums/engine";
import { EngineModeController } from "@engine/runtime/EngineModeController";
import { GameState } from "@engine/runtime/GameState";
import { ModuleLoadCoordinator } from "@engine/runtime/ModuleLoadCoordinator";
import { SaveGame } from "@engine/save/SaveGame";
import { lastLoadedSaveKey } from "@engine/save/lastLoadedSave";

/** A moment of a fight to go back to. */
export interface FightCheckpoint {
  id: number;
  /** Game seconds since the fight began. */
  at: number;
  /** Creatures the scenario sets up that had not appeared yet. */
  waitingFor: string[];
  hasSecondHero: boolean;
}

/** More than this, and the oldest goes. */
const MOST = 10;
/** Slots 0 and 1 are the game's own quick save and autosave. */
const FIRST_SLOT = 2;
const PATIENCE_MS = 60_000;
const LOOK_MS = 50;

/**
 * Fights kept as the game's own saves, in the save folder that a session
 * holds in memory. What a hero had been ordered to do, and how far each
 * combat round had got, are not in a save.
 */
export class FightCheckpoints {
  #list: FightCheckpoint[] = [];
  #nextId = FIRST_SLOT;

  get list(): readonly FightCheckpoint[] { return this.#list; }

  #folder(id: number): string {
    return `${Utility.PadInt(id, 6)} - Game${id - 1}`;
  }

  async save(at: number, waitingFor: string[], hasSecondHero: boolean): Promise<void> {
    const id = this.#nextId++;
    const name = this.#folder(id);
    const directory = await SaveGame.ensureSlotFolder(name);
    await SaveGame.writeSaveFolder(directory, name, `Checkpoint ${at.toFixed(1)}`, id, false);
    const save = new SaveGame(name, { loadNFO: false });
    await save.initSaveGameResourceLoader();
    if (!save.SAVEGAME.hasResource(GameState.module.filename.toLowerCase(), ResourceTypes.sav)) {
      throw new Error('The fight could not be kept.');
    }
    this.#list = [...this.#list, { id, at, waitingFor: [...waitingFor], hasSecondHero }];
    if (this.#list.length > MOST) {
      const [oldest, ...rest] = this.#list;
      this.#list = rest;
      await SaveGame.cleanSaveFolder(`${SaveGame.base_directory}/${this.#folder(oldest.id)}`);
      SaveGame.saves = SaveGame.saves.filter((each) => each.getSaveNumber() !== oldest.id);
    }
  }

  /** Load one, with `scripts` laid over the module. */
  async load({ id }: FightCheckpoint, scripts: ReadonlyMap<string, Uint8Array>): Promise<void> {
    const save = new SaveGame(this.#folder(id), { loadNFO: false });
    await save.ensureNFO();
    await this.#layOver(save, scripts);

    // Which save was loaded last is the player's own business.
    const key = lastLoadedSaveKey(GameState.GameKey);
    const lastLoaded = localStorage.getItem(key);
    try {
      EngineModeController.SetEngineMode(EngineMode.LOADING);
      await save.load();
    } finally {
      ModuleLoadCoordinator.skipAutoSave = true;
      if (lastLoaded === null) localStorage.removeItem(key);
      else localStorage.setItem(key, lastLoaded);
    }
    // The module goes on loading after that.
    for (let waited = 0; GameState.loadingModule && waited < PATIENCE_MS; waited += LOOK_MS) {
      await new Promise((resolve) => { setTimeout(resolve, LOOK_MS); });
    }
    if (GameState.loadingModule || !GameState.module?.area) throw new Error('The checkpoint could not be loaded.');
  }

  /** A saved module's own files come before the game's, so scripts put there are the ones played. */
  async #layOver(save: SaveGame, scripts: ReadonlyMap<string, Uint8Array>): Promise<void> {
    const path = `${save.directory}/SAVEGAME.sav`;
    const archive = new ERFObject(path);
    await archive.load();
    await archive.loadAllResourceData();
    const module = save.getLastModule().toLowerCase();
    const saved = new ERFObject(await archive.getResourceBufferByResRef(module, ResourceTypes.sav));
    await saved.load();
    await saved.loadAllResourceData();
    for (const [name, ncs] of scripts) saved.addResource(name.toLowerCase(), ResourceTypes.ncs, ncs);
    archive.addResource(module, ResourceTypes.sav, saved.getExportBuffer());
    await archive.export(path);
  }
}
