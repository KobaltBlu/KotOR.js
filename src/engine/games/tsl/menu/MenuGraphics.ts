import { GameState } from "@engine/runtime/GameState";
import type { GUILabel, GUISlider, GUIListBox, GUIButton, GUICheckBox } from "@engine/gui";
import { MenuGraphics as K1_MenuGraphics, GUI_OPTIONS_DESC } from "@engine/games/kotor/menu/MenuGraphics";
import type { GFFObject } from "@core/resource/GFFObject";
import type { GFFStruct } from "@core/resource/GFFStruct";
import { findGuiControl, getGuiControlExtent, setGuiControlExtent } from "@engine/gui/guiLayoutEdit";
import { INI_FORCE_SPEED, forceSpeedEffectEnabled } from "@engine/render/gpu/forceSpeedOption";
import { rgbArgs, TSL_TEXT_PALETTE, type GUIRGB } from "@engine/gui/guiTextPalette";
import { INI_BRIGHTNESS, sliderToBrightness } from "@engine/render/gpu/brightnessOption";

/**
 * The description shown for each graphics option.
 */
const TLK_DESC_GAMMA = 42310;
const TLK_DESC_RESOLUTION = 48707;
const TLK_DESC_SHADOWS = 48708;
const TLK_DESC_GRASS = 48709;
const TLK_DESC_ADVANCED = 48710;
/** The box has no text of its own in the game's files. */
const FORCE_SPEED_DESC = 'ON: The screen blurs while Force Speed is active.\n\nOFF: The screen does not blur.\n\nTurning this off may help the game run smoother.';
/** "The screen resolution can only be changed from the Main Menu." */
const TLK_RESOLUTION_MAIN_MENU_ONLY = 115761;
const rgbOf = ({ r, g, b }: GUIRGB): GUIRGB => ({ r, g, b });
/** Gap between the GUI Options button and the bottom of the settings box. */
const GUI_OPTIONS_BOX_INSET = 12;

/**
 * MenuGraphics class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuGraphics.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuGraphics extends K1_MenuGraphics {

  declare LBL_BAR4: GUILabel;
  declare LBL_TITLE: GUILabel;
  declare SLI_GAMMA: GUISlider;
  declare LBL_GAMMA: GUILabel;
  declare LB_DESC: GUIListBox;
  declare BTN_RESOLUTION: GUIButton;
  declare CB_SHADOWS: GUICheckBox;
  declare CB_GRASS: GUICheckBox;
  declare BTN_ADVANCED: GUIButton;
  CB_FORCESPEED: GUICheckBox;
  declare BTN_GUIOPTIONS: GUIButton;
  declare LBL_BAR1: GUILabel;
  declare LBL_BAR2: GUILabel;
  declare LBL_BAR3: GUILabel;
  declare BTN_BACK: GUIButton;
  declare BTN_DEFAULT: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'optgraphics_p';
    this.background = 'blackfill';
    this.voidFill = true;
  }

  /**
   * TSL stacks Screen Resolution directly above Advanced Options, so the
   * button goes at the bottom of the settings box, in the checkbox column.
   */
  protected placeGuiOptionsButton(gff: GFFObject, button: GFFStruct, advanced: GFFStruct): GFFStruct {
    const box = findGuiControl(gff, 'LBL_BAR4');
    const column = findGuiControl(gff, 'CB_GRASS');
    const resolution = findGuiControl(gff, 'BTN_RESOLUTION');
    if(!box || !column || !resolution) return super.placeGuiOptionsButton(gff, button, advanced);
    const boxExtent = getGuiControlExtent(box);
    const columnExtent = getGuiControlExtent(column);
    const height = getGuiControlExtent(advanced).height;
    setGuiControlExtent(button, {
      left: columnExtent.left,
      width: columnExtent.width,
      top: boxExtent.top + boxExtent.height - height - GUI_OPTIONS_BOX_INSET,
    });
    return resolution;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    this.BTN_DEFAULT?.growToText(3);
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
        if(GameState.module){
          this.manager.InGameConfirm.fromStringRef(TLK_RESOLUTION_MAIN_MENU_ONLY);
          return;
        }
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

      this.CB_FORCESPEED?.attachINIProperty(INI_FORCE_SPEED);
      // The effect is drawn with the frame buffer, so turning it on turns that on too.
      this.CB_FORCESPEED?.addEventListener('click', () => {
        if(this.CB_FORCESPEED.value) GameState.iniConfig.setProperty('Graphics Options.Frame Buffer', 1);
      });
      this.CB_FORCESPEED?.addEventListener('hover', () => this.setDescriptionText(FORCE_SPEED_DESC));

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
    this.CB_FORCESPEED?.setValue(forceSpeedEffectEnabled(GameState.iniConfig));
    this.setDescription(TLK_DESC_GAMMA);
    this.updateResolutionButton();
  }

  /** The resolution button's own colours, kept while it is greyed. */
  private resolutionColors?: { border: GUIRGB, highlight: GUIRGB, text: GUIRGB };

  /** During play the resolution can't be changed, so its button is grey. */
  private updateResolutionButton() {
    const button = this.BTN_RESOLUTION;
    const own = this.resolutionColors ??= {
      border: rgbOf(button.border.color), highlight: rgbOf(button.highlight.color), text: rgbOf(button.defaultColor),
    };
    const { disabled, selectBorder } = TSL_TEXT_PALETTE;
    const colors = GameState.module ? { border: disabled, highlight: disabled, text: selectBorder } : own;
    button.setBorderColor(...rgbArgs(colors.border));
    button.setHighlightColor(...rgbArgs(colors.highlight));
    button.defaultColor.setRGB(...rgbArgs(colors.text));
    button.setTextColor(...rgbArgs(colors.text));
  }

  resetToDefaults(){
    super.resetToDefaults();
    this.CB_FORCESPEED?.setValue(1);
  }

  close(){
    super.close();
    GameState.iniConfig.save();
  }
  
}
