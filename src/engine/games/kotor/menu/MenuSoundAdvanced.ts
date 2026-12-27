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

  /** The options as the menu opened, restored by Cancel. */
  private openedWith = { eax: MAX_EAX_LEVEL, forceSoftware: 0 };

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
    this.CB_FORCESOFTWARE.attachINIProperty(INI_FORCE_SOFTWARE);
    // Software sound has no EAX: turning it on drops the EAX level to off.
    this.CB_FORCESOFTWARE.onValueChanged = (value: number) => {
      if(Number(value)) GameState.iniConfig.setProperty(INI_EAX, 0);
      this.applyOptions();
    };

    this.BTN_EAXLEFT?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setEaxLevel(readEaxLevel(GameState.iniConfig) - 1);
    });
    this.BTN_EAXRIGHT?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setEaxLevel(readEaxLevel(GameState.iniConfig) + 1);
    });

    this.BTN_DEFAULT?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.resetToDefaults();
    });

    this.BTN_BACK.addEventListener('click', (e) => {
      e.stopPropagation();
      void GameState.iniConfig.save();
      this.close();
    });
    this._button_b = this.BTN_BACK;

    this.BTN_CANCEL?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cancelChanges();
      this.close();
    });
    this.selectedControl = this.LB_DESC;

    this.CB_FORCESOFTWARE.addEventListener('hover', () => this.setDescription(this.descForceSoftware));
    this.BTN_EAX?.addEventListener('hover', () => this.setDescription(this.descEax));
    this.BTN_EAXLEFT?.addEventListener('hover', () => this.setDescription(this.descEax));
    this.BTN_EAXRIGHT?.addEventListener('hover', () => this.setDescription(this.descEax));
  }

  setEaxLevel(level: number){
    const next = Math.min(MAX_EAX_LEVEL, Math.max(0, Math.floor(level)));
    GameState.iniConfig.setProperty(INI_EAX, next);
    this.applyOptions();
  }

  /** Default: the highest EAX level and hardware sound. */
  resetToDefaults(){
    GameState.iniConfig.setProperty(INI_EAX, MAX_EAX_LEVEL);
    this.CB_FORCESOFTWARE.setValue(0);
  }

  /** Put back the options the menu opened with. */
  cancelChanges(){
    GameState.iniConfig.setProperty(INI_EAX, this.openedWith.eax);
    GameState.iniConfig.setProperty(INI_FORCE_SOFTWARE, this.openedWith.forceSoftware);
    this.CB_FORCESOFTWARE.value = this.openedWith.forceSoftware;
    this.applyOptions();
  }

  /** Push the INI's sound options to the audio engine and the controls. */
  protected applyOptions(){
    AudioEngine.ForceSoftware = isForceSoftware(GameState.iniConfig);
    AudioEngine.EAXLevel = readEaxLevel(GameState.iniConfig);
    AudioEngine.GetAudioEngine()?.applyForceSoftware();
    this.updateEaxControls();
  }

  /** The EAX level name, its arrows at the ends of the range, all greyed out under software sound. */
  updateEaxControls(){
    const level = readEaxLevel(GameState.iniConfig);
    const enabled = !isForceSoftware(GameState.iniConfig);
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
    this.openedWith = {
      eax: readEaxLevel(GameState.iniConfig),
      forceSoftware: isForceSoftware(GameState.iniConfig) ? 1 : 0,
    };
    this.CB_FORCESOFTWARE.value = this.openedWith.forceSoftware;
    this.updateEaxControls();
    this.setDescription(this.descForceSoftware);
  }

}
