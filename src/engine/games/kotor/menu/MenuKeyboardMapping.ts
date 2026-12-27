import { GameState } from "@engine/runtime/GameState";
import { KeyCodeToLanguage0, KeyMapper } from "@engine/controls/KeyMapper";
import { keyDisplayName } from "@engine/controls/keyNames";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton } from "@engine/gui";
import { GUIKeyMapItem } from "@engine/games/kotor/gui/GUIKeyMapItem";
import { TwoDAManager } from "@core/managers/TwoDAManager";
import { guiTextPalette } from "@engine/gui/guiTextPalette";

/**
 * MenuKeyboardMapping class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * (OPTKeyMapping).
 *
 * @file MenuKeyboardMapping.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuKeyboardMapping extends GameMenu {

  LST_EventList: GUIListBox;
  BTN_Default: GUIButton;
  BTN_Accept: GUIButton;
  BTN_Cancel: GUIButton;
  LBL_Title: GUILabel;
  BTN_Filter_Move: GUIButton;
  BTN_Filter_Game: GUIButton;
  BTN_Filter_Mini: GUIButton;

  /** filter_category: 0 Movement, 1 Game, 2 Minigame. */
  page = 0;
  capturing = false;
  captureItem: GUIKeyMapItem | undefined;

  constructor(){
    super();
    this.gui_resref = 'optkeymapping';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.BTN_Cancel.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cancelAndClose();
      });
      this._button_b = this.BTN_Cancel;

      this.BTN_Accept.addEventListener('click', (e) => {
        e.stopPropagation();
        this.acceptAndClose();
      });

      this.BTN_Default.addEventListener('click', (e) => {
        e.stopPropagation();
        this.resetToDefaults();
      });
      this._button_y = this.BTN_Default;

      this.BTN_Filter_Move.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setFilterPage(0);
      });

      this.BTN_Filter_Game.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setFilterPage(1);
      });

      this.BTN_Filter_Mini.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setFilterPage(2);
      });

      this.LST_EventList.setProtoBuilder(this.getKeyItemClass());
      this.LST_EventList.border.inneroffset = 5;
      this.LST_EventList.border.inneroffsety = 5;

      this.addEventListener('keyup', (e: KeyboardEvent) => {
        this.onCaptureKeyUp(e);
      });

      resolve();
    });
  }

  protected getKeyItemClass(): typeof GUIKeyMapItem {
    return GUIKeyMapItem;
  }

  show(): void {
    super.show();
    for(const action of KeyMapper.ACTIONS_ALL){
      action.beginEditSession();
    }
    this.page = 0;
    this.clearCapture();
    this.updateList();
    this.applyFilterColors();
  }

  setFilterPage(page: number){
    this.clearCapture();
    this.page = page;
    this.applyFilterColors();
    this.updateList();
  }

  /** Left and right step through the three filters, wrapping round. */
  triggerControllerDLeftPress(){
    if(!this.capturing) this.setFilterPage((this.page + 2) % 3);
  }

  triggerControllerDRightPress(){
    if(!this.capturing) this.setFilterPage((this.page + 1) % 3);
  }

  applyFilterColors(){
    const set = (btn: GUIButton, active: boolean) => {
      if(!btn?.setTextColor) return;
      const c = active ? guiTextPalette().highlight : guiTextPalette().standard;
      btn.setTextColor(c.r, c.g, c.b);
      if(btn.defaultColor){
        btn.defaultColor.setRGB(c.r, c.g, c.b);
      }
    };
    set(this.BTN_Filter_Move, this.page === 0);
    set(this.BTN_Filter_Game, this.page === 1);
    set(this.BTN_Filter_Mini, this.page === 2);
  }

  updateList(){
    this.clearCapture();
    this.LST_EventList.clearSelection();
    const actions = KeyMapper.ACTIONS_ALL
      .filter((action) => action.page === this.page && action.isKeyMapperVisible() && action.sortpos >= 0)
      .sort((a, b) => a.sortpos - b.sortpos);
    this.LST_EventList.setItems(actions);
  }

  /** A click on a row waits for its new key. While another row waits, it only selects this one. */
  pressRow(item: GUIKeyMapItem){
    if(this.capturing && this.captureItem !== item){
      this.clearCapture();
      this.LST_EventList.select(item);
      return;
    }
    if(item.node.remappable) this.setCaptureItem(item);
  }

  setCaptureItem(item: GUIKeyMapItem | undefined){
    if(this.captureItem && this.captureItem !== item){
      this.captureItem.setCapturing(false);
    }
    this.captureItem = item;
    this.capturing = !!item;
    if(item){
      item.setCapturing(true);
    }
  }

  clearCapture(){
    if(this.captureItem){
      this.captureItem.setCapturing(false);
    }
    this.captureItem = undefined;
    this.capturing = false;
    this.LST_EventList?.clearSelection();
  }

  /** While a row waits for a key, every key is a candidate for it. */
  ownsMenuKey(_e: KeyboardEvent): boolean {
    return this.capturing;
  }

  /** While a row waits for a key, Escape only stops the wait. */
  triggerEscapePress(){
    if(this.capturing){
      this.clearCapture();
      this.playBackSound();
      return;
    }
    super.triggerEscapePress();
  }

  onCaptureKeyUp(e: KeyboardEvent){
    if(!this.capturing || !this.captureItem) return;

    if(e.code === 'Escape'){
      this.clearCapture();
      GameState.guiAudioEmitter?.playSoundFireAndForget('gui_click');
      return;
    }

    const lang0 = (KeyCodeToLanguage0 as any)[e.code];
    if(typeof lang0 !== 'number'){
      // return 2 — not bindable; keep capturing.
      return;
    }

    if(!this.isKeyBindable(lang0)){
      return;
    }

    this.assignKey(this.captureItem, lang0);
    this.clearCapture();
    GameState.guiAudioEmitter?.playSoundFireAndForget('gui_click');
  }

  /**
   * UpdateEvent bindablekeys check: row KEY{language0-6}, Bindable != 0.
   * If the table is missing, allow any KeyCodeToLanguage0 mapping.
   */
  isKeyBindable(language0: number): boolean {
    const table = TwoDAManager.datatables.get('bindablekeys');
    if(!table) return true;
    const rowLabel = `KEY${language0 - 6}`;
    const row = table.getByID(rowLabel as any) || table.getByID(rowLabel.toLowerCase() as any)
      || table.getByID((language0 - 6) as any);
    if(!row) return false;
    const bindable = row.Bindable ?? row.bindable;
    if(bindable === undefined || bindable === '****') return false;
    return !!parseInt(bindable);
  }

  /**
   * IsKeyUsedAlready + UpdateEvent: assign key, clear conflicts that share category flags.
   */
  assignKey(item: GUIKeyMapItem, language0: number){
    const target = item.node;
    const flags = target.getCategoryFlags();

    for(const action of KeyMapper.ACTIONS_ALL){
      if(action === target) continue;
      if(!action.isKeyMapperVisible()) continue;
      if((action.getCategoryFlags() & flags) === 0) continue;
      if(action.editLanguage0 === language0){
        action.editLanguage0 = 0;
        action.editCharacter = keyDisplayName(0);
        action.editDirty = action.editLanguage0 !== action.language0;
      }
    }

    target.editLanguage0 = language0;
    target.editCharacter = keyDisplayName(language0);
    target.editDirty = target.editLanguage0 !== target.language0;

    for(const child of this.LST_EventList.children){
      const row = child as GUIKeyMapItem;
      if(row?.refreshKeyDisplay){
        row.refreshKeyDisplay();
      }
    }
  }

  /** Default: every key back to keymap.2da's first layout (Language0). */
  resetToDefaults(){
    this.clearCapture();
    for(const action of KeyMapper.ACTIONS_ALL){
      if(!action.remappable) continue;
      action.editLanguage0 = action.defaultLanguage0;
      action.editCharacter = keyDisplayName(action.defaultLanguage0);
      action.editDirty = action.editLanguage0 !== action.language0;
    }
    this.updateList();
  }

  /** OnAcceptClick / PostChangeToEvent — write INI Keymapping + apply bindings. */
  acceptAndClose(){
    this.clearCapture();
    for(const action of KeyMapper.ACTIONS_ALL){
      if(!action.remappable || !action.editDirty) continue;
      action.language0 = action.editLanguage0;
      action.editDirty = false;
      if(action.label){
        // "Action286B", as the games write it; earlier saves here used the table's lower case.
        const name = action.label.replace(/^action(.*)$/i, (_, rest: string) => `Action${rest.toUpperCase()}`);
        if(name !== action.label) GameState.iniConfig.deleteProperty(`Keymapping.${action.label}`);
        GameState.iniConfig.setProperty(`Keymapping.${name}`, action.language0);
      }
    }
    KeyMapper.BindKeyboard(GameState.controls.keyboard, GameState.iniConfig);
    void GameState.iniConfig.save();
    GameState.guiAudioEmitter?.playSoundFireAndForget('gui_click');
    this.close();
  }

  cancelAndClose(){
    this.clearCapture();
    for(const action of KeyMapper.ACTIONS_ALL){
      action.beginEditSession();
    }
    this.close();
  }

}
