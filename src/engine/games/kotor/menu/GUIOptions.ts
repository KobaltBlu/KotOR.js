import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton, GUISlider, GUICheckBox } from "@engine/gui";
import type { GFFObject } from "@core/resource/GFFObject";
import {
  filterGuiControls, findGuiControl, getGuiControlExtent, setGuiControlExtent, setGuiControlTag,
  setGuiControlText, setGuiMoveTo,
} from "@engine/gui/guiLayoutEdit";
import { GUI_MOVETO_NONE_ID } from "@engine/gui/guiControlSchema";
import { TouchHudMode, getTouchHudMode, setTouchHudMode } from "@engine/games/mobile-hud/touch-hud-setting";
import { SPACE_MENUS_DEFAULT, getSpaceMenus, setSpaceMenus } from "@engine/gui/spaceMenuSetting";
import {
  GUI_SCALE_DEFAULT, applyGUIScale, getGUIScale, guiScaleToSlider, setGUIScale, sliderToGUIScale,
} from "@engine/gui/guiScaleSetting";

/** Controls kept from the graphics options layout this menu is derived from. */
const KEEP_CONTROLS = new Set([
  'LBL_TITLE', 'SLI_GAMMA', 'LBL_GAMMA', 'LB_DESC', 'BTN_DEFAULT', 'BTN_BACK', 'CB_SHADOWS', 'CB_GRASS',
]);

/** Space between the scale slider and the touch HUD checkbox below it. */
const TOUCH_HUD_GAP = 16;
/** Space between stacked checkboxes. */
const CHECKBOX_GAP = 8;

const TITLE_TEXT = 'GUI Options';
const DESC_GUI_SCALE = 'Scales the in-game interface. 1.00x is the default size; '
  + 'the range is 0.50x to 2.00x. HUD elements stay pinned to their screen edges.';
const TOUCH_HUD_TEXT = 'Touch HUD';
const DESC_TOUCH_HUD = 'Large on-screen buttons for playing with a touch screen. When off, the original HUD is used.';
const SPACE_MENUS_TEXT = 'Space Menus';
const DESC_SPACE_MENUS = 'Stars drift through the fog behind the menus, with a jump to lightspeed as each one opens. '
  + 'When off, the menus show the fog alone.';

/**
 * GUIOptions class.
 *
 * Code-only menu (no .gui of its own): reuses the graphics options layout,
 * keeping only the title, description, default/back buttons, a slider that
 * sets the in-game interface scale and checkboxes for the touch HUD and
 * space menus.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file GUIOptions.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GUIOptions extends GameMenu {

  LBL_TITLE: GUILabel;
  SLI_GUISCALE: GUISlider;
  LBL_GUISCALE: GUILabel;
  CB_TOUCHHUD: GUICheckBox;
  CB_SPACEMENUS: GUICheckBox;
  LB_DESC: GUIListBox;
  BTN_DEFAULT: GUIButton;
  BTN_BACK: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'optgraphics';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  /** Extra layout controls a subclass keeps (e.g. TSL divider bars). */
  protected keepControl(tag: string): boolean {
    return KEEP_CONTROLS.has(tag);
  }

  protected onMenuGFFLoaded(gff: GFFObject): void {
    filterGuiControls(gff, (tag) => this.keepControl(tag));

    const title = findGuiControl(gff, 'LBL_TITLE');
    if(title) setGuiControlText(title, TITLE_TEXT);

    const slider = findGuiControl(gff, 'SLI_GAMMA');
    if(slider) setGuiControlTag(slider, 'SLI_GUISCALE');

    const label = findGuiControl(gff, 'LBL_GAMMA');
    if(label){
      setGuiControlTag(label, 'LBL_GUISCALE');
      setGuiControlText(label, this.formatScaleLabel(getGUIScale()));
    }

    const touch = findGuiControl(gff, 'CB_SHADOWS');
    if(touch){
      setGuiControlTag(touch, 'CB_TOUCHHUD');
      setGuiControlText(touch, TOUCH_HUD_TEXT);
      const touchId = touch.getFieldByLabel('ID')?.getValue();
      if(slider){
        const sliderExtent = getGuiControlExtent(slider);
        setGuiControlExtent(touch, { top: sliderExtent.top + sliderExtent.height + TOUCH_HUD_GAP });
        const sliderId = slider.getFieldByLabel('ID')?.getValue();
        if(typeof touchId === 'number') setGuiMoveTo(slider, 'DOWN', touchId);
        setGuiMoveTo(touch, 'UP', typeof sliderId === 'number' ? sliderId : GUI_MOVETO_NONE_ID);
      }
    }

    // Space menus sits under the touch HUD, the last control before Default.
    const space = findGuiControl(gff, 'CB_GRASS');
    if(space){
      setGuiControlTag(space, 'CB_SPACEMENUS');
      setGuiControlText(space, SPACE_MENUS_TEXT);
      if(touch){
        const touchExtent = getGuiControlExtent(touch);
        setGuiControlExtent(space, {
          left: touchExtent.left, width: touchExtent.width, height: touchExtent.height,
          top: touchExtent.top + touchExtent.height + CHECKBOX_GAP,
        });
      }
    }

    const last = space ?? touch;
    const lastId = last?.getFieldByLabel('ID')?.getValue();
    if(touch && space){
      const touchId = touch.getFieldByLabel('ID')?.getValue();
      if(typeof lastId === 'number') setGuiMoveTo(touch, 'DOWN', lastId);
      setGuiMoveTo(space, 'UP', typeof touchId === 'number' ? touchId : GUI_MOVETO_NONE_ID);
    }
    if(last){
      const defaultBtn = findGuiControl(gff, 'BTN_DEFAULT');
      const defaultId = defaultBtn?.getFieldByLabel('ID')?.getValue();
      setGuiMoveTo(last, 'DOWN', typeof defaultId === 'number' ? defaultId : GUI_MOVETO_NONE_ID);
      if(defaultBtn && typeof lastId === 'number') setGuiMoveTo(defaultBtn, 'UP', lastId);
    }
  }

  protected formatScaleLabel(scale: number): string {
    return `Interface Scale: ${scale.toFixed(2)}x`;
  }

  protected setDescription(text: string) {
    this.LB_DESC?.setItem(text);
  }

  /** Slider moved: snap, save, update the label and apply to the HUD. */
  protected onScaleSliderChanged(value: number) {
    const scale = setGUIScale(sliderToGUIScale(value));
    this.LBL_GUISCALE?.setText(this.formatScaleLabel(scale));
    applyGUIScale(scale);
  }

  protected setScaleValue(scale: number) {
    this.SLI_GUISCALE?.setValue(guiScaleToSlider(scale));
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

      this.BTN_DEFAULT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setScaleValue(GUI_SCALE_DEFAULT);
        this.CB_TOUCHHUD?.setValue(0);
        this.CB_SPACEMENUS?.setValue(SPACE_MENUS_DEFAULT ? 1 : 0);
      });

      if(this.CB_TOUCHHUD){
        this.CB_TOUCHHUD.onValueChanged = (value: number) => {
          setTouchHudMode(value ? TouchHudMode.On : TouchHudMode.Off);
        };
        this.CB_TOUCHHUD.addEventListener('hover', () => this.setDescription(DESC_TOUCH_HUD));
      }

      if(this.CB_SPACEMENUS){
        this.CB_SPACEMENUS.onValueChanged = (value: number) => setSpaceMenus(!!value);
        this.CB_SPACEMENUS.addEventListener('hover', () => this.setDescription(DESC_SPACE_MENUS));
      }

      this.SLI_GUISCALE.onValueChanged = (value: number) => this.onScaleSliderChanged(value);
      this.setScaleValue(getGUIScale());

      this.SLI_GUISCALE.addEventListener('hover', () => this.setDescription(DESC_GUI_SCALE));
      this.LBL_GUISCALE.addEventListener('hover', () => this.setDescription(DESC_GUI_SCALE));

      resolve();
    });
  }

  show() {
    super.show();
    this.setScaleValue(getGUIScale());
    this.CB_TOUCHHUD?.setValue(getTouchHudMode() === TouchHudMode.On ? 1 : 0);
    this.CB_SPACEMENUS?.setValue(getSpaceMenus() ? 1 : 0);
    this.setDescription(DESC_GUI_SCALE);
  }

  close(){
    super.close();
    GameState.iniConfig.save();
  }

}
