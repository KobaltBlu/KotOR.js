import { AudioEngine } from "@engine/audio/AudioEngine";
import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import { guiTextPalette, rgbArgs } from "@engine/gui/guiTextPalette";
import type { GUIListBox, GUILabel, GUIButton, GUICheckBox } from "@engine/gui";
import {
  INI_EAX, INI_FORCE_SOFTWARE, MAX_EAX_LEVEL, isForceSoftware, readEaxLevel,
} from "@engine/runtime/iniStartupOptions";

/** sound advanced options description TLKs (K1). */
const TLK_DESC_FORCESOFTWARE = 48577;
const TLK_DESC_EAX = 48578;
/** EAX level names: Disabled, EAX, EAX 2, EAX 3 (K1). */
const TLK_EAX_LEVELS = [48573, 48574, 48575, 48576];

/**
 * MenuSoundAdvanced class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuSoundAdvanced.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuSoundAdvanced extends GameMenu {

  LBL_TITLE: GUILabel;
  LB_DESC: GUIListBox;
  BTN_DEFAULT: GUIButton;
  BTN_BACK: GUIButton;
  CB_FORCESOFTWARE: GUICheckBox;
  BTN_EAX: GUIButton;
  BTN_EAXLEFT: GUIButton;
  BTN_EAXRIGHT: GUIButton;
  BTN_CANCEL: GUIButton;

  protected descForceSoftware = TLK_DESC_FORCESOFTWARE;
  protected descEax = TLK_DESC_EAX;
  protected eaxLevelNames = TLK_EAX_LEVELS;

  /** The EAX level on show. Neither option is stored or heard until the menu is left with Back. */
  private eaxLevel = MAX_EAX_LEVEL;
  /** Something was changed, so Back restarts the sound with it. */
  private changed = false;

  constructor(){
    super();
    this.gui_resref = 'optsoundadv';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  protected setDescription(strRef: number) {
    this.LB_DESC?.setItem(
      GameState.TLKManager.GetStringById(strRef)?.Value
        || GameState.TLKManager.TLKStrings?.[strRef]?.Value
        || ''
    );
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    this.wireControls();
  }

  /** Wire the option controls (shared by both games' layouts). */
  protected wireControls(){
    this.CB_FORCESOFTWARE.onValueChanged = () => {
      this.changed = true;
      this.updateEaxControls();
    };

    this.BTN_EAXLEFT?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.stepEaxLevel(-1);
    });
    this.BTN_EAXRIGHT?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.stepEaxLevel(1);
    });

    this.BTN_DEFAULT?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.resetToDefaults();
    });

    this.BTN_BACK.addEventListener('click', (e) => {
      e.stopPropagation();
      this.applyOptions();
      this.close();
    });
    this._button_b = this.BTN_BACK;

    this.BTN_CANCEL?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.close();
    });
    this.selectedControl = this.LB_DESC;

    this.CB_FORCESOFTWARE.addEventListener('hover', () => this.setDescription(this.descForceSoftware));
    this.BTN_EAX?.addEventListener('hover', () => this.setDescription(this.descEax));
    this.BTN_EAXLEFT?.addEventListener('hover', () => this.setDescription(this.descEax));
    this.BTN_EAXRIGHT?.addEventListener('hover', () => this.setDescription(this.descEax));
  }

  stepEaxLevel(step: number){
    const next = Math.min(MAX_EAX_LEVEL, Math.max(0, this.eaxLevel + step));
    if(next === this.eaxLevel) return;
    this.eaxLevel = next;
    this.changed = true;
    this.updateEaxControls();
    GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
  }

  /** Default: the highest EAX level and hardware sound. They are stored at once, so Cancel keeps them. */
  resetToDefaults(){
    GameState.iniConfig.setProperty(INI_EAX, MAX_EAX_LEVEL);
    GameState.iniConfig.setProperty(INI_FORCE_SOFTWARE, 0);
    this.loadOptions();
    this.changed = true;
  }

  /** Show the stored options. */
  protected loadOptions(){
    this.eaxLevel = readEaxLevel(GameState.iniConfig);
    this.CB_FORCESOFTWARE.setValue(isForceSoftware(GameState.iniConfig) ? 1 : 0);
    this.changed = false;
    this.updateEaxControls();
  }

  /** Store the options and restart the sound with them. Software sound has no EAX, so it turns the level off. */
  protected applyOptions(){
    if(!this.changed) return;
    this.changed = false;
    const forceSoftware = !!this.CB_FORCESOFTWARE.value;
    GameState.iniConfig.setProperty(INI_EAX, forceSoftware ? 0 : this.eaxLevel);
    GameState.iniConfig.setProperty(INI_FORCE_SOFTWARE, forceSoftware ? 1 : 0);
    AudioEngine.ForceSoftware = forceSoftware;
    AudioEngine.EAXLevel = readEaxLevel(GameState.iniConfig);
    AudioEngine.GetAudioEngine()?.applyForceSoftware();
    void GameState.iniConfig.save();
  }

  /** The EAX level name, its arrows at the ends of the range, all greyed out under software sound. */
  updateEaxControls(){
    const level = this.eaxLevel;
    const enabled = !this.CB_FORCESOFTWARE.value;
    const name = GameState.TLKManager.GetStringById(this.eaxLevelNames[level])?.Value ?? '';
    this.BTN_EAX?.setText(name);
    for(const control of [this.BTN_EAX, this.BTN_EAXLEFT, this.BTN_EAXRIGHT]){
      if(control) control.disableSelection = !enabled;
    }
    // The level's name is greyed more than its arrows in TSL.
    if(!enabled) this.BTN_EAX?.setTextColor(...rgbArgs(guiTextPalette().disabled));
    if(level <= 0) this.BTN_EAXLEFT?.hide(); else this.BTN_EAXLEFT?.show();
    if(level >= MAX_EAX_LEVEL) this.BTN_EAXRIGHT?.hide(); else this.BTN_EAXRIGHT?.show();
  }

  show() {
    super.show();
    this.loadOptions();
    this.setDescription(this.descForceSoftware);
  }

}
