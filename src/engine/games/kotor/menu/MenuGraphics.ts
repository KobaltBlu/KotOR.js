import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton, GUISlider, GUICheckBox } from "@engine/gui";
import type { GFFObject } from "@core/resource/GFFObject";
import type { GFFStruct } from "@core/resource/GFFStruct";
import {
  cloneGuiControl, findGuiControl, getGuiControlExtent, getGuiControlsField, getMaxGuiControlId,
  insertGuiMoveToAbove, setGuiControlExtent, setGuiControlId, setGuiControlTag, setGuiControlText,
} from "@engine/gui/guiLayoutEdit";
import { DEFAULT_BRIGHTNESS, INI_BRIGHTNESS, brightnessToSlider, readBrightness, sliderToBrightness } from "@engine/render/gpu/brightnessOption";

/**
 * The description shown for each graphics option.
 */
const TLK_DESC_GAMMA = 42310;
const TLK_DESC_RESOLUTION = 47967;
const TLK_DESC_SHADOWS = 47951;
const TLK_DESC_GRASS = 47955;
const TLK_DESC_ADVANCED = 49070;

/** Code-only button (not in the .gui) that opens the GUI Options menu. */
export const GUI_OPTIONS_BUTTON_TEXT = 'GUI Options';
export const GUI_OPTIONS_DESC = 'Adjust the size of the in-game interface.';
/** Vertical gap between the GUI Options button and the Advanced button. */
const GUI_OPTIONS_BUTTON_GAP = 13;

/**
 * MenuGraphics class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuGraphics.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuGraphics extends GameMenu {

  LBL_TITLE: GUILabel;
  SLI_GAMMA: GUISlider;
  LBL_GAMMA: GUILabel;
  LB_DESC: GUIListBox;
  BTN_DEFAULT: GUIButton;
  BTN_BACK: GUIButton;
  BTN_RESOLUTION: GUIButton;
  CB_SHADOWS: GUICheckBox;
  CB_GRASS: GUICheckBox;
  BTN_ADVANCED: GUIButton;
  BTN_GUIOPTIONS: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'optgraphics';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  /** Add BTN_GUIOPTIONS, styled like BTN_ADVANCED. */
  protected onMenuGFFLoaded(gff: GFFObject): void {
    const advanced = findGuiControl(gff, 'BTN_ADVANCED');
    const controls = getGuiControlsField(gff);
    if(!advanced || !controls) return;

    const button = cloneGuiControl(advanced);
    setGuiControlTag(button, 'BTN_GUIOPTIONS');
    setGuiControlId(button, getMaxGuiControlId(gff) + 1);
    setGuiControlText(button, GUI_OPTIONS_BUTTON_TEXT);
    const below = this.placeGuiOptionsButton(gff, button, advanced);
    controls.addChildStruct(button);
    insertGuiMoveToAbove(gff, button, below);
  }

  /**
   * Position BTN_GUIOPTIONS; returns the control it sits above in the pad
   * order. K1: one row above Advanced Options.
   */
  protected placeGuiOptionsButton(_gff: GFFObject, button: GFFStruct, advanced: GFFStruct): GFFStruct {
    const extent = getGuiControlExtent(advanced);
    setGuiControlExtent(button, { top: extent.top - extent.height - GUI_OPTIONS_BUTTON_GAP });
    return advanced;
  }

  protected setDescriptionText(text: string) {
    this.LB_DESC?.setItem(text);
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
    return new Promise<void>((resolve, reject) => {
      
      this.BTN_BACK.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
      this._button_b = this.BTN_BACK;

      this.BTN_ADVANCED.addEventListener('click', (e) => {
        this.manager.MenuGraphicsAdvanced.open();
      });

      this.BTN_GUIOPTIONS?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.GUIOptions.open();
      });

      // The renderer reads the brightness from the INI every frame.
      this.SLI_GAMMA.onValueChanged = (value: number) => {
        GameState.iniConfig.setProperty(INI_BRIGHTNESS, sliderToBrightness(Number(value)));
      };

      this.BTN_DEFAULT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.resetToDefaults();
      });

      this.BTN_RESOLUTION.addEventListener('click', (e) => {
        this.manager.MenuResolutions.open();
      });

      // The box writes the INI as it changes; the area view reads it every frame.
      this.CB_GRASS.attachINIProperty('Graphics Options.Grass');

      this.CB_SHADOWS.onValueChanged = (value: any) => {
        GameState.userShadowsEnabled = !!Number(value);
        // Without shadows there are no soft ones either.
        if(!Number(value)) GameState.iniConfig.setProperty('Graphics Options.Soft Shadows', 0);
      };
      this.CB_SHADOWS.attachINIProperty('Graphics Options.Shadows');

      this.SLI_GAMMA.addEventListener('hover', () => this.setDescription(TLK_DESC_GAMMA));
      this.LBL_GAMMA.addEventListener('hover', () => this.setDescription(TLK_DESC_GAMMA));
      this.BTN_RESOLUTION.addEventListener('hover', () => this.setDescription(TLK_DESC_RESOLUTION));
      this.CB_SHADOWS.addEventListener('hover', () => this.setDescription(TLK_DESC_SHADOWS));
      this.CB_GRASS.addEventListener('hover', () => this.setDescription(TLK_DESC_GRASS));
      this.BTN_ADVANCED.addEventListener('hover', () => this.setDescription(TLK_DESC_ADVANCED));
      this.BTN_GUIOPTIONS?.addEventListener('hover', () => this.setDescriptionText(GUI_OPTIONS_DESC));

      resolve();
    });
  }

  show() {
    super.show();
    this.SLI_GAMMA?.setValue(brightnessToSlider(readBrightness(GameState.iniConfig)));
    this.setDescription(TLK_DESC_GAMMA);
  }

  /** Default: the default brightness with shadows and grass on. */
  resetToDefaults(){
    this.SLI_GAMMA.setValue(brightnessToSlider(DEFAULT_BRIGHTNESS));
    this.CB_SHADOWS.setValue(1);
    this.CB_GRASS.setValue(1);
  }

  close(){
    super.close();
    GameState.iniConfig.save();
  }
  
}
