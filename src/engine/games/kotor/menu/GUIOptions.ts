import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton, GUISlider, GUICheckBox } from "@engine/gui";
import type { GFFObject } from "@core/resource/GFFObject";
import type { GFFStruct } from "@core/resource/GFFStruct";
import {
  cloneGuiControl, filterGuiControls, findGuiControl, getGuiControlExtent, getGuiControlsField, getMaxGuiControlId,
  setGuiControlExtent, setGuiControlId, setGuiControlTag, setGuiControlText, setGuiMoveTo,
} from "@engine/gui/guiLayoutEdit";
import { GUI_MOVETO_NONE_ID } from "@engine/gui/guiControlSchema";
import { TouchHudMode, getTouchHudMode, setTouchHudMode } from "@engine/games/mobile-hud/touchHudOption";
import { SPACE_MENUS_DEFAULT, getSpaceMenus, setSpaceMenus } from "@engine/gui/spaceMenuOption";
import { getMenuScaling, menuScalingDefault, setMenuScaling } from "@engine/gui/menuScalingOption";
import { SHARP_TEXT_DEFAULT, getSharpText, setSharpText } from "@engine/gui/sharpTextOption";
import { SKIP_INTRO_DEFAULT, getSkipIntro, setSkipIntro } from "@engine/runtime/skipIntroOption";
import {
  GUI_SCALE_DEFAULT, GUI_SCALE_MAX, GUI_SCALE_MIN, GUI_SCALE_STEP, applyGUIScale, getGUIScale, guiScaleToSlider, setGUIScale, sliderToGUIScale,
} from "@engine/gui/guiScaleOption";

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
const DESC_SPACE_MENUS = 'Stars drift through the fog behind the menus. '
  + 'When off, the menus show the fog alone.';
const SKIP_INTRO_TEXT = 'Skip Intro';
const DESC_SKIP_INTRO = 'Starts the game at the main menu, without the opening logo movies and the legal screen.';
const SHARP_TEXT_TEXT = 'Sharp Text';
const DESC_SHARP_TEXT = 'Draws enlarged text with modern fonts in the same style, so letters stay crisp instead of blurring. '
  + 'Text at its original size does not change.';
const MENU_SCALING_TEXT = 'Scale Menus';
const DESC_MENU_SCALING = 'Menus grow to fill the height of the screen. When off, they keep their original size.';

/**
 * GUIOptions class.
 *
 * Code-only menu (no .gui of its own): reuses the graphics options layout,
 * keeping only the title, description, default/back buttons, a slider that
 * sets the in-game interface scale and checkboxes for the touch HUD, space
 * menus, skipping the intro, sharp text and menu
 * scaling.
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
  CB_SKIPINTRO: GUICheckBox;
  CB_SHARPTEXT: GUICheckBox;
  CB_SCALEMENUS: GUICheckBox;
  LB_DESC: GUIListBox;
  BTN_DEFAULT: GUIButton;
  BTN_BACK: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'optgraphics';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  /** Checkboxes a subclass adds under the shared ones, as [tag, text]. */
  protected extraCheckboxes(): [string, string][] {
    return [];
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

    // Space menus, skip intro, sharp text and scale menus stack under the touch HUD, above Default.
    const space = findGuiControl(gff, 'CB_GRASS');
    let skip: GFFStruct | undefined;
    let sharp: GFFStruct | undefined;
    let scaling: GFFStruct | undefined;
    const extras: GFFStruct[] = [];
    if(space){
      for(const [tag, text] of this.extraCheckboxes()){
        const extra = cloneGuiControl(space);
        setGuiControlId(extra, getMaxGuiControlId(gff) + 1);
        setGuiControlTag(extra, tag);
        setGuiControlText(extra, text);
        getGuiControlsField(gff)?.addChildStruct(extra);
        extras.push(extra);
      }
      // The rest are copies of the space checkbox, made before it is renamed.
      scaling = cloneGuiControl(space);
      setGuiControlId(scaling, getMaxGuiControlId(gff) + 1);
      setGuiControlTag(scaling, 'CB_SCALEMENUS');
      setGuiControlText(scaling, MENU_SCALING_TEXT);
      getGuiControlsField(gff)?.addChildStruct(scaling);
      sharp = cloneGuiControl(space);
      setGuiControlId(sharp, getMaxGuiControlId(gff) + 1);
      setGuiControlTag(sharp, 'CB_SHARPTEXT');
      setGuiControlText(sharp, SHARP_TEXT_TEXT);
      getGuiControlsField(gff)?.addChildStruct(sharp);
      skip = cloneGuiControl(space);
      setGuiControlId(skip, getMaxGuiControlId(gff) + 1);
      setGuiControlTag(skip, 'CB_SKIPINTRO');
      setGuiControlText(skip, SKIP_INTRO_TEXT);
      getGuiControlsField(gff)?.addChildStruct(skip);
      setGuiControlTag(space, 'CB_SPACEMENUS');
      setGuiControlText(space, SPACE_MENUS_TEXT);
    }

    const stack = [touch, space, skip, sharp, scaling, ...extras].filter((c): c is GFFStruct => !!c);
    const idOf = (c?: GFFStruct) => {
      const id = c?.getFieldByLabel('ID')?.getValue();
      return typeof id === 'number' ? id : GUI_MOVETO_NONE_ID;
    };
    for(let i = 1; i < stack.length; i++){
      const above = getGuiControlExtent(stack[i - 1]);
      setGuiControlExtent(stack[i], {
        left: above.left, width: above.width, height: above.height,
        top: above.top + above.height + CHECKBOX_GAP,
      });
      setGuiMoveTo(stack[i - 1], 'DOWN', idOf(stack[i]));
      setGuiMoveTo(stack[i], 'UP', idOf(stack[i - 1]));
    }
    const last = stack[stack.length - 1];
    if(last){
      const defaultBtn = findGuiControl(gff, 'BTN_DEFAULT');
      setGuiMoveTo(last, 'DOWN', idOf(defaultBtn));
      if(defaultBtn) setGuiMoveTo(defaultBtn, 'UP', idOf(last));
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
        this.CB_SKIPINTRO?.setValue(SKIP_INTRO_DEFAULT ? 1 : 0);
        this.CB_SHARPTEXT?.setValue(SHARP_TEXT_DEFAULT ? 1 : 0);
        this.CB_SCALEMENUS?.setValue(menuScalingDefault() ? 1 : 0);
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

      if(this.CB_SKIPINTRO){
        this.CB_SKIPINTRO.onValueChanged = (value: number) => setSkipIntro(!!value);
        this.CB_SKIPINTRO.addEventListener('hover', () => this.setDescription(DESC_SKIP_INTRO));
      }

      if(this.CB_SHARPTEXT){
        this.CB_SHARPTEXT.onValueChanged = (value: number) => setSharpText(!!value);
        this.CB_SHARPTEXT.addEventListener('hover', () => this.setDescription(DESC_SHARP_TEXT));
      }

      if(this.CB_SCALEMENUS){
        this.CB_SCALEMENUS.onValueChanged = (value: number) => setMenuScaling(!!value);
        this.CB_SCALEMENUS.addEventListener('hover', () => this.setDescription(DESC_MENU_SCALING));
      }

      this.SLI_GUISCALE.maxValue = Math.round((GUI_SCALE_MAX - GUI_SCALE_MIN) / GUI_SCALE_STEP);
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
    this.CB_SKIPINTRO?.setValue(getSkipIntro() ? 1 : 0);
    this.CB_SHARPTEXT?.setValue(getSharpText() ? 1 : 0);
    this.CB_SCALEMENUS?.setValue(getMenuScaling() ? 1 : 0);
    this.setDescription(DESC_GUI_SCALE);
  }

  close(){
    super.close();
    GameState.iniConfig.save();
  }

}
