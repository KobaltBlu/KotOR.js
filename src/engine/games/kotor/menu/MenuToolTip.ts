import { GameMenu } from "@engine/gui";
import type { GUIControl, GUILabel } from "@engine/gui";
import type { GUIFont } from "@engine/gui/GUIFont";
import { GUIControlAlignment } from "@core/enums/gui/GUIControlAlignment";
import { GameState } from "@engine/runtime/GameState";

/** The widest a tooltip's text gets, and how much narrower each try is. */
const TEXT_WIDTH = 400;
const TEXT_WIDTH_STEP = 10;
/** Added to the text's size for the frame around it. */
const FRAME = 8;
/** From the mouse to the tooltip's corner. */
const MOUSE_OFFSET = 15;

/** The box for a tooltip: as narrow as it goes without needing more lines than at full width. */
export function toolTipSize(font: GUIFont, text: string): { width: number; height: number } {
  const lines = (width: number) => {
    font.buildGeometry(null, text, GUIControlAlignment.HorizontalCenter, width);
    return font.builtLines.length;
  };
  const count = lines(TEXT_WIDTH);
  let width = TEXT_WIDTH;
  do{ width -= TEXT_WIDTH_STEP; }while(width >= 1 && lines(width) === count);
  if(width < 1) width = TEXT_WIDTH;
  const height = count * font.lineStep + (font.height < 16 ? 1 : 0);
  return { width: width + TEXT_WIDTH_STEP + FRAME, height: height + FRAME };
}

/** Where a box `size` long starts: by the mouse, or just inside the far edge of the screen. */
export function toolTipStart(mouse: number, size: number, screen: number): number {
  const start = mouse + MOUSE_OFFSET;
  return Math.max(0, start + size >= screen ? screen - size - 2 : start);
}

/**
 * MenuToolTip class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuToolTip.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuToolTip extends GameMenu {

  tooltip: GUILabel;

  constructor(){
    super();
    // Laid out against the screen edges, not a centred 800x600 panel.
    this.scaleToViewport = false;
    this.scaleWithText = true;
    this.gui_resref = 'tooltip8x6';
    this.background = '';
    this.voidFill = false;
    this.isOverlayGUI = true;
    this.acceptsPadInput = false;
  }

  /** The game has a tooltip for each of its own screen widths, and one for any other. */
  protected layoutForWidth(width: number): string {
    switch(width){
      case 1600: return 'tooltip16x12';
      case 1280: return 'tooltip12x9';
      case 1024: return 'tooltip10x8';
      case 800: return 'tooltip8x6';
      default: return 'tooltip6x4';
    }
  }

  async loadMenu() {
    this.gui_resref = this.layoutForWidth(GameState.ResolutionManager.getViewportWidth());
    return super.loadMenu();
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      this.addEventListener('resize', () => {
        this.width = this.viewWidth;
        this.height = this.viewHeight;
        this.tGuiPanel.extent.width = this.width;
        this.tGuiPanel.extent.height = this.height;
        this.recalculatePosition();
      });
      resolve();
    });
  }

  currentControl: GUIControl;
  /** Where the mouse was when the tooltip came up. */
  private mouseX = 0;
  private mouseY = 0;

  showToolTip(text: string, x: number = 0, y: number = 0, control: GUIControl) {
    if(this.isVisible()) return;
    this.currentControl = control;
    if(this.layOutText(text, x, y)) this.show();
  }

  /** New text for the tooltip on show, if it is this control's. */
  changeText(text: string, control: GUIControl) {
    if(!this.isVisible() || this.currentControl !== control) return;
    this.layOutText(text, this.mouseX, this.mouseY);
  }

  /** Fit the box to the text beside the mouse; false while its font is still loading. */
  private layOutText(text: string, x: number, y: number): boolean {
    this.mouseX = x;
    this.mouseY = y;
    this.applyViewportScale();
    x /= this.scale;
    y /= this.scale;
    this.width = this.viewWidth;
    this.height = this.viewHeight;
    this.tGuiPanel.extent.width = this.width;
    this.tGuiPanel.extent.height = this.height;
    this.recalculatePosition();
    if(!this.tooltip.guiFont) return false;
    const { width, height } = toolTipSize(this.tooltip.guiFont, text);
    this.tooltip.extent.width = width;
    this.tooltip.extent.height = height;
    this.tooltip.extent.left = toolTipStart(x, width, this.width);
    this.tooltip.extent.top = toolTipStart(y, height, this.height);
    this.tooltip.resizeControl();
    this.tooltip.setText(text);
    this.recalculatePosition();
    return true;
  }

  show() {
    super.show();
    this.width = this.viewWidth;
    this.height = this.viewHeight;
    this.tGuiPanel.extent.width = this.width;
    this.tGuiPanel.extent.height = this.height;
    this.recalculatePosition();
  }

  hideToolTip() {
    this.hide();
  }
  
}
