import type { PadControlGlyph } from "@engine/gui/GameMenu";
import { GameState } from "@engine/runtime/GameState";
import type { GUILabel, GUIListBox, GUIButton } from "@engine/gui";
import { MenuSaveLoad as K1_MenuSaveLoad, NewSaveItem } from "@engine/games/kotor/menu/MenuSaveLoad";
import { MenuSaveLoadMode } from "@core/enums/gui/MenuSaveLoadMode";
import { GUISaveGameItem } from "@engine/games/tsl/gui/GUISaveGameItem";
import { SaveGame } from "@engine/save/SaveGame";
import { Module } from "@engine/module/Module";
import { TextureLoader } from "@engine/loaders";
import { OdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";

/** "Time played", with the hours and minutes filled in. */
const TLK_TIME_PLAYED = 48755;
/** "No Saves", where the picture goes when the chosen character has none. */
const TLK_NO_SAVES = 128527;

/**
 * MenuSaveLoad class.
 *
 * TSL's save and load screen (saveload_p): KotOR's, plus a filter by
 * character, the character's name and time played, and newest saves first.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuSaveLoad.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuSaveLoad extends K1_MenuSaveLoad {

  declare LBL_BAR4: GUILabel;
  declare LBL_PANELNAME: GUILabel;
  declare LBL_SCREENSHOT: GUILabel;
  declare LBL_PLANETNAME: GUILabel;
  declare LBL_PM2: GUILabel;
  declare LBL_AREANAME: GUILabel;
  declare LBL_PM1: GUILabel;
  declare LBL_PM3: GUILabel;
  declare LBL_PCNAME: GUILabel;
  declare LBL_TIMEPLAYED: GUILabel;
  declare LBL_BAR1: GUILabel;
  declare LBL_BAR2: GUILabel;
  declare LBL_BAR3: GUILabel;
  declare LB_GAMES: GUIListBox;
  declare BTN_BACK: GUIButton;
  declare BTN_SAVELOAD: GUIButton;
  declare BTN_DELETE: GUIButton;
  declare BTN_FILTER: GUIButton;

  filters: string[] = [];
  cFilterIndex: number = 0;

  constructor(){
    super();
    this.gui_resref = 'saveload_p';
    this.background = 'blackfill';
    this.voidFill = true;
  }

  protected formatTimePlayed(save: SaveGame): string {
    const hours = save.getHoursPlayed();
    const minutes = save.getMinutesPlayed();
    const tlk = GameState.TLKManager.GetStringById(TLK_TIME_PLAYED)?.Value
      || GameState.TLKManager.TLKStrings?.[TLK_TIME_PLAYED]?.Value;
    if(tlk){
      // substitutes %0/%1 (or similar) with hours/minutes.
      return tlk
        .replace(/%d/g, String(hours))
        .replace(/%0!?[nu]?!?/gi, String(hours))
        .replace(/%1!?[nu]?!?/gi, String(minutes))
        .replace(/<CUSTOM0>/gi, String(hours))
        .replace(/<CUSTOM1>/gi, String(minutes));
    }
    return `Time: ${hours}H ${minutes}M`;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this._button_y = this.BTN_DELETE;

      this.BTN_DELETE.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!this.canDeleteSelected()) return;

        this.manager.InGameConfirm.showConfirmDialog(
          1592,
          async () => {
            await this.deleteSelectedSaveNow();
          },
          () => {}
        );
      });

      this.BTN_SAVELOAD.setText('Load');
      this.BTN_SAVELOAD.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onSaveLoadClicked();
      });
      this._button_a = this.BTN_SAVELOAD;

      this.BTN_BACK.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
        GameState.GameOverManager?.ResumeTempDeathChecks?.();
      });
      this._button_b = this.BTN_BACK;

      this.BTN_FILTER.addEventListener('click', (e) => {
        e.stopPropagation();
        if(this.filters.length){
          this.cFilterIndex++;
          if(this.cFilterIndex >= this.filters.length){
            this.cFilterIndex = 0;
          }
        }
        this.reloadSaves();
      });

      this.LBL_PCNAME.setText('');
      this.LBL_TIMEPLAYED.setText('');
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

  /** Every save this screen can list, whoever it belongs to, newest first. */
  protected getAllSaveGames(): SaveGame[] {
    const saves = SaveGame.saves.filter((save) => {
      return this.mode != MenuSaveLoadMode.SAVEGAME || (!save.getIsQuickSave() && !save.getIsAutoSave());
    });
    const times = new Map(saves.map((save) => [save, save.getShownTime()?.getTime() ?? 0]));
    return saves.sort((a, b) => times.get(b) - times.get(a));
  }

  /**
   * One filter for each character with a save. In a game the screen starts on
   * the current character, even with no save yet; from the main menu it starts
   * on whoever saved last.
   */
  protected startFilters(){
    this.filters = [...new Set(this.getAllSaveGames().map((save) => save.PCNAME).filter((name) => !!name))];
    this.cFilterIndex = 0;
    if(!(GameState.module instanceof Module)) return;
    const current = GameState.PartyManager.GetPlayerName();
    if(!current) return;
    const index = this.filters.indexOf(current);
    if(index >= 0) this.cFilterIndex = index;
    else this.filters.unshift(current);
  }

  getSaveGames(): SaveGame[] {
    let saves = this.getAllSaveGames();
    const name = this.filters[this.cFilterIndex];
    // A save that names nobody is listed for everyone.
    if(name) saves = saves.filter((save) => !save.PCNAME || save.PCNAME === name);
    if(this.mode == MenuSaveLoadMode.SAVEGAME) saves.unshift(new NewSaveItem());
    return saves;
  }

  UpdateSelected() {
    this.LBL_PCNAME.setText('');
    this.LBL_TIMEPLAYED.setText('');
    super.UpdateSelected();

    if (this.selected instanceof SaveGame && !(this.selected instanceof NewSaveItem)) {
      this.LBL_PCNAME.setText(this.selected.PCNAME || '');
      this.LBL_TIMEPLAYED.setText(this.formatTimePlayed(this.selected));
    }else if(!this.selected && this.mode == MenuSaveLoadMode.LOADGAME){
      this.LBL_SCREENSHOT.setText(GameState.TLKManager.GetStringById(TLK_NO_SAVES)?.Value ?? '');
    }

    this.BTN_FILTER?.setText?.(this.filters[this.cFilterIndex] || '');
  }

  show() {
    this.startFilters();
    super.show();
    TextureLoader.LoadQueue();
  }

  protected onSavesRead(){
    this.startFilters();
    super.onSavesRead();
  }

  /** LB / RB change which saves are listed. */
  triggerControllerBumperLPress() {
    if(this.BTN_FILTER?.isVisible()) this.BTN_FILTER.click();
  }

  triggerControllerBumperRPress() {
    if(this.BTN_FILTER?.isVisible()) this.BTN_FILTER.click();
  }


  /** Pad button symbols drawn on this menu's controls. */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    this.addPadGlyph(glyphs, 'lb', this.BTN_FILTER);
    this.addPadGlyph(glyphs, 'rb', this.BTN_FILTER);
    return glyphs;
  }

}
