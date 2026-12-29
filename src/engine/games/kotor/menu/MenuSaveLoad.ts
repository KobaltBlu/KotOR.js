import { askHostToSave, isLeftToHost } from "@engine/multiplayer/multiplayerRole";
import { MenuSaveLoadMode } from "@core/enums/gui/MenuSaveLoadMode";
import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import { GUISaveGameItem } from "@engine/games/kotor/gui/GUISaveGameItem";
import type { GUIListBox, GUILabel, GUIButton } from "@engine/gui";
import { TextureLoader } from "@engine/loaders";
import { Module } from "@engine/module/Module";
import { OdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";
import { SaveGame } from "@engine/save/SaveGame";
import { SaveSpace } from "@engine/save/SaveSpace";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { guiTextPalette } from "@engine/gui/guiTextPalette";

const GREY = { r: 0.5, g: 0.5, b: 0.5 };
const WHITE = { r: 1, g: 1, b: 1 };

/**
 * MenuSaveLoad class.
 *
 * The save and load screen: pick a save to load, overwrite or delete, or a
 * new slot to save into, with the save's picture, place and party.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuSaveLoad.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuSaveLoad extends GameMenu {

  LB_GAMES: GUIListBox;
  LBL_PANELNAME: GUILabel;
  LBL_SCREENSHOT: GUILabel;
  LBL_PLANETNAME: GUILabel;
  LBL_PM2: GUILabel;
  LBL_AREANAME: GUILabel;
  LBL_PM1: GUILabel;
  LBL_PM3: GUILabel;
  BTN_DELETE: GUIButton;
  BTN_BACK: GUIButton;
  BTN_SAVELOAD: GUIButton;

  mode: MenuSaveLoadMode;
  selected: SaveGame;
  /** Set while a save is only being chosen, for the lobby. */
  private onPicked?: (save?: SaveGame) => void;

  protected static readonly STRREF_CONFIRM_DELETE = 1592;
  protected static readonly STRREF_CONFIRM_OVERWRITE = 1591;
  protected static readonly STRREF_SAVE = 1587;
  protected static readonly STRREF_LOAD = 1589;
  /** "New Slot": the row to save into, and the picture's caption while it's picked. */
  protected static readonly STRREF_NEW_SLOT = 1590;
  protected static readonly STRREF_TITLE_SAVE = 1588;
  protected static readonly STRREF_TITLE_LOAD = 1585;
  /** "The current game will not be saved. Continue with load?" */
  protected static readonly STRREF_CONFIRM_LOAD = 32155;
  protected static readonly STRREF_TOO_MANY_SAVES = 42490;
  protected static readonly STRREF_NO_SAVES = 42491;
  /** "You need to free <CUSTOM0> more MB to save to a new slot." */
  protected static readonly STRREF_NO_ROOM = 47989;
  protected static readonly STRREF_NO_ROOM_TSL = 48754;
  /** Save numbers run up to 999. */
  protected static readonly MAX_SAVE_NUMBER = 999;

  constructor(){
    super();
    this.gui_resref = "saveload";
    this.background = "1600x1200back";
    this.voidFill = true;
  }

  // KotOR lets you delete in both Save and Load screens.
  // Only disallow deleting the "New Save" row.
  protected canDeleteSelected(save = this.selected): boolean {
    if (this.onPicked || !(save instanceof SaveGame)) return false;
    if (save instanceof NewSaveItem) return false;
    // Read-only folder access: saves in the install folder can't be removed.
    if (save.readOnly) return false;
    return true;
  }

  protected async deleteSelectedSaveNow(save = this.selected): Promise<void> {
    if (!this.canDeleteSelected(save)) return;

    const row = Math.max(0, this.getSaveGames().indexOf(save));
    await SaveGame.DeleteSave(save);
    // That was the last one: there is nothing left to load.
    if(this.mode === MenuSaveLoadMode.LOADGAME && !SaveGame.saves.length){
      this.close();
      GameState.GameOverManager?.ResumeTempDeathChecks?.();
      this.manager.InGameConfirm.fromStringRef(MenuSaveLoad.STRREF_NO_SAVES);
      return;
    }
    this.reloadSaves(row);
  }

  /** Ask about the save picked now; the list may be read again before the answer. */
  protected confirmDeleteSelected(){
    const save = this.selected;
    if(!this.canDeleteSelected(save)) return;
    this.manager.InGameConfirm.showConfirmDialog(
      MenuSaveLoad.STRREF_CONFIRM_DELETE,
      () => this.deleteSelectedSaveNow(save),
      () => {}
    );
  }

  /** Opened from the game over screen: the game is already lost, so loading does not ask. */
  afterDeath: boolean = false;

  close(){
    this.afterDeath = false;
    this.onPicked = undefined;
    super.close();
  }

  /** In a game, loading asks first, since the current game is lost; from the main menu it just loads. */
  protected verifyLoadSelected(){
    const savegame = this.selected;
    if(!(savegame instanceof SaveGame) || savegame instanceof NewSaveItem) return;
    if(this.afterDeath || !(GameState.module instanceof Module)){
      void this.loadSelectedSave();
      return;
    }
    this.manager.InGameConfirm.showConfirmDialog(MenuSaveLoad.STRREF_CONFIRM_LOAD, () => {
      void this.loadSelectedSave(savegame);
    }, () => {});
  }

  protected async loadSelectedSave(savegame = this.selected): Promise<void> {
    if(!(savegame instanceof SaveGame) || savegame instanceof NewSaveItem) return;
    await this.loadGame(savegame);
  }

  /** Leaves everything that is open and goes on with this save. */
  async loadGame(savegame: SaveGame): Promise<void> {
    const fromMainMenu = !(GameState.module instanceof Module);
    GameState.GameOverManager?.Reset?.();
    this.manager.ClearMenus();
    if (GameState.module instanceof Module) {
      GameState.module.dispose();
      GameState.module = undefined;
    }
    await savegame.load(fromMainMenu);
  }

  /**
   * Ask for the save's name, filled in with the old name when overwriting, then
   * save and leave the screen. The name may be left blank.
   */
  protected promptSaveName(replace?: SaveGame) {
    if(!replace && SaveGame.NEXT_SAVE_ID > MenuSaveLoad.MAX_SAVE_NUMBER){
      this.manager.InGameConfirm.fromStringRef(MenuSaveLoad.STRREF_TOO_MANY_SAVES);
      return;
    }
    const saveName = this.manager.MenuSaveName;
    saveName.openFor(replace?.getSaveName?.() ?? '');
    saveName.onSave = async (name = "") => {
      const trimmed = String(name ?? "").trim();
      await SaveGame.SaveCurrentGame(trimmed, replace ? replace.getSaveNumber() : -1);
      this.close();
    };
  }

  protected promptNewSaveName() {
    this.promptSaveName();
  }

  protected confirmOverwriteSelected() {
    const savegame = this.selected;
    if(!(savegame instanceof SaveGame) || savegame instanceof NewSaveItem) return;

    this.manager.InGameConfirm.showConfirmDialog(
      MenuSaveLoad.STRREF_CONFIRM_OVERWRITE,
      () => this.promptSaveName(savegame),
      () => {}
    );
  }

  protected onSaveLoadClicked() {
    const savegame = this.selected;

    if (this.onPicked) {
      const { onPicked } = this;
      this.close();
      onPicked(savegame instanceof NewSaveItem ? undefined : savegame);
      return;
    }

    if (this.mode === MenuSaveLoadMode.LOADGAME) {
      this.verifyLoadSelected();
      return;
    }

    void this.saveIfRoom(savegame);
  }

  /** Go on to save into the row picked, or say how much space to free first. */
  protected async saveIfRoom(savegame: SaveGame): Promise<void> {
    const isNew = savegame instanceof NewSaveItem;
    const missing = await SaveSpace.missingMegabytes(isNew ? undefined : savegame?.directory);
    if(missing > 0){
      const strRef = GameState.GameKey == GameEngineType.TSL ? MenuSaveLoad.STRREF_NO_ROOM_TSL : MenuSaveLoad.STRREF_NO_ROOM;
      const text = GameState.TLKManager.GetStringById(strRef)?.Value ?? '';
      this.manager.InGameConfirm.fromString(text.replace('<CUSTOM0>', missing.toFixed(3)));
      return;
    }
    if(isNew){
      this.promptNewSaveName();
      return;
    }
    this.confirmOverwriteSelected();
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;

    return new Promise<void>((resolve) => {

      this._button_y = this.BTN_DELETE;

      this.BTN_DELETE.addEventListener("click", (e) => {
        e.stopPropagation();
        this.confirmDeleteSelected();
      });

      this.BTN_SAVELOAD.setText("Load");
      this.BTN_SAVELOAD.addEventListener("click", (e) => {
        e.stopPropagation();
        this.onSaveLoadClicked();
      });
      this._button_a = this.BTN_SAVELOAD;

      this.BTN_BACK = this.getControlByName("BTN_BACK") as GUIButton;
      this.BTN_BACK.addEventListener("click", (e) => {
        e.stopPropagation();
        this.close();
        GameState.GameOverManager?.ResumeTempDeathChecks?.();
      });
      this._button_b = this.BTN_BACK;

      this.LB_GAMES.setProtoBuilder(GUISaveGameItem);
      // Every row is the same height.
      this.LB_GAMES.setVariableItemHeight(false);
      this.LB_GAMES.onSelected = (save: SaveGame) => {
        this.selected = save;
        this.UpdateSelected();
      };
      this.LB_GAMES.onActivated = () => this.onSaveLoadClicked();

      resolve();
    });
  }

  open() {
    const isRefused = this.mode === MenuSaveLoadMode.SAVEGAME ? askHostToSave() : isLeftToHost();
    if(!isRefused) super.open();
  }

  /** Lets the player choose a save, or a new game, without loading it. */
  pick(onPicked: (save?: SaveGame) => void): void {
    this.mode = MenuSaveLoadMode.LOADGAME;
    this.onPicked = onPicked;
    this.open();
  }

  show() {
    super.show();
    this.selectedControl = this.LB_GAMES;
    this.reloadSaves();
    if(!SaveGame.allNFORead()){
      // Save names, times and sort order come from savenfo.res: refresh once read.
      SaveGame.loadAllNFO().then(() => this.onSavesRead());
    }

    const tlk = GameState.TLKManager;
    if (this.mode === MenuSaveLoadMode.SAVEGAME) {
      this.BTN_SAVELOAD.setText(tlk.GetStringById(MenuSaveLoad.STRREF_SAVE)?.Value ?? '');
      this.LBL_PANELNAME?.setText?.(tlk.GetStringById(MenuSaveLoad.STRREF_TITLE_SAVE)?.Value ?? '');
    } else {
      this.BTN_SAVELOAD.setText(tlk.GetStringById(MenuSaveLoad.STRREF_LOAD)?.Value ?? '');
      this.LBL_PANELNAME?.setText?.(tlk.GetStringById(MenuSaveLoad.STRREF_TITLE_LOAD)?.Value ?? '');
      // Nothing to load: back out and say so.
      if(this.onPicked){
        this.LBL_PANELNAME?.setText?.('Choose a Campaign');
        this.BTN_SAVELOAD.setText('Choose');
      }else if(!SaveGame.saves.length){
        this.close();
        this.manager.InGameConfirm.fromStringRef(MenuSaveLoad.STRREF_NO_SAVES);
        return;
      }
    }

    TextureLoader.LoadQueue();
  }

  getSaveGames(): SaveGame[] {
    let saves: SaveGame[];
    if (this.mode === MenuSaveLoadMode.SAVEGAME) {
      // Save screen: only manual saves + "New Save" row
      saves = SaveGame.saves.filter(s => !s.getIsQuickSave() && !s.getIsAutoSave());
      saves.unshift(new NewSaveItem());
    } else {
      // Load screen: all saves (including quick/autosave)
      saves = SaveGame.saves.slice();
    }
    return saves;
  }

  /** The names and times are in. A row picked by then stays picked, wherever it is listed now. */
  protected onSavesRead(){
    const row = this.LB_GAMES.selectionIndex > 0 ? this.getSaveGames().indexOf(this.selected) : 0;
    this.reloadSaves(Math.max(0, row));
  }

  /** List the saves with one row picked, or the last when there are fewer. */
  reloadSaves(row = 0){
    const saves = this.getSaveGames();
    if(this.onPicked) saves.unshift(new NewGameItem());
    const index = Math.min(row, saves.length - 1);
    this.LB_GAMES.setItems(saves, { selectIndex: index } as any);
    this.selected = saves[index];
    this.UpdateSelected();
  }

  /** "Planet - Area" splits at the dash; a name without one is all planet. */
  protected splitAreaName(name: string): [string, string] {
    const dash = name.indexOf('-');
    if(dash < 0) return [name, ''];
    return [name.slice(0, Math.max(0, dash - 1)), name.slice(dash + 2)];
  }

  /** Delete in its usable or greyed-out colours. */
  protected colourDeleteButton(enabled: boolean){
    const text = enabled ? guiTextPalette().standard : GREY;
    const border = enabled ? WHITE : GREY;
    this.BTN_DELETE.setTextColor(text.r, text.g, text.b);
    this.BTN_DELETE.setBorderColor(border.r, border.g, border.b);
  }

  UpdateSelected() {
    this.LBL_SCREENSHOT.setFillTexture(undefined);
    this.LBL_SCREENSHOT.setText("");
    const standard = guiTextPalette().standard;
    this.LBL_SCREENSHOT.setTextColor(standard.r, standard.g, standard.b);
    this.LBL_PM1.setFillTexture(undefined);
    this.LBL_PM2.setFillTexture(undefined);
    this.LBL_PM3.setFillTexture(undefined);
    this.LBL_PLANETNAME.setText("");
    this.LBL_AREANAME.setText("");

    if (this.selected instanceof SaveGame) {
      this.LB_GAMES.selectItem(this.selected);

      if (this.selected instanceof NewSaveItem) {
        this.LBL_SCREENSHOT.setText(this.selected.getFullName());
      } else {
        const save = this.selected;
        // By the time a picture is read another row may be picked.
        const showOn = (label: GUILabel) => (texture: OdysseyTexture) => {
          if(this.selected === save) label.setFillTexture(texture);
        };
        save.getThumbnail().then(showOn(this.LBL_SCREENSHOT));
        save.getPortrait(0).then(showOn(this.LBL_PM1));
        save.getPortrait(1).then(showOn(this.LBL_PM2));
        save.getPortrait(2).then(showOn(this.LBL_PM3));

        const [planet, area] = this.splitAreaName(this.selected.getAreaName() || '');
        this.LBL_PLANETNAME.setText(planet);
        this.LBL_AREANAME.setText(area);

        // A save made with cheats on says so over its picture.
        if(this.selected.CHEATUSED){
          const yellow = guiTextPalette().highlight;
          this.LBL_SCREENSHOT.setText('Cheat Used');
          this.LBL_SCREENSHOT.setTextColor(yellow.r, yellow.g, yellow.b);
        }
      }

      this.BTN_SAVELOAD.show();
      this.BTN_DELETE.show();
      this.colourDeleteButton(this.canDeleteSelected());
    } else {
      this.BTN_SAVELOAD.hide();
      this.BTN_DELETE.hide();
    }
  }

  triggerControllerDUpPress() {
    this.LB_GAMES.directionalNavigate("up");
  }

  triggerControllerDDownPress() {
    this.LB_GAMES.directionalNavigate("down");
  }
}

export class NewSaveItem extends SaveGame {
  constructor(){
    super();
    this.isNewSave = true;
  }

  getFullName(){
    return GameState.TLKManager.GetStringById(1590)?.Value ?? '';
  }

  async load(): Promise<void> {}
  async loadNFO(): Promise<void> {}
  async loadPIFO(): Promise<void> {}
  async loadGlobalVARS(): Promise<void> {}
  async loadInventory(): Promise<void> {}
  async loadPartyTable(): Promise<void> {}
}

/** The row that stands for a new game while a campaign is chosen. */
export class NewGameItem extends NewSaveItem {
  getFullName(){
    return 'New Game';
  }
}
