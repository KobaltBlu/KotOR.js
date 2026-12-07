import { GameState } from "@engine/runtime/GameState";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { ResolutionManager } from "@engine/managers/ResolutionManager";
import { GameMenu, commitGuiTransform } from "@engine/gui";
import type { GUILabel } from "@engine/gui";
import { xboxPausePlacement, type XboxPauseRect } from "@engine/games/xbox-hud/xbox-pause-layout";

/**
 * XboxPause class.
 *
 * The console pause banner (TSL `pause_x`), shown in place of the PC banner
 * while the Xbox HUD is up. It keeps the spot the console layout gives it,
 * scaled with the HUD: top of the screen, right of centre.
 *
 * @file XboxPause.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class XboxPause extends GameMenu {
  loaded = false;
  /** The banner's rect on the 640x480 console screen. */
  layoutRect: XboxPauseRect = { left: 0, top: 0, width: 0, height: 0 };

  LBL_PAUSEREASON: GUILabel;
  LBL_PRESS: GUILabel;

  constructor(resref: string){
    super();
    this.gui_resref = resref;
    this.background = '';
    this.voidFill = false;
    this.scaleToViewport = true;
    this.isOverlayGUI = true;
    this.acceptsPadInput = false;
    this.userCanClose = false;
    this.engineMode = EngineMode.INGAME;
  }

  async menuControlInitializer(skipInit: boolean = false){
    await super.menuControlInitializer();
    if(skipInit) return;
    const e = this.tGuiPanel.extent;
    this.layoutRect = { left: e.left, top: e.top, width: e.width, height: e.height };
    this.loaded = true;
  }

  /**
   * Reason line, and the press line when it shows. The panel fits the lines
   * it shows, as the PC banner does, with its top edge kept in place.
   */
  setText(reason: string, press: string | undefined){
    const reasonLbl = this.LBL_PAUSEREASON;
    const pressLbl = this.LBL_PRESS;
    const panel = this.tGuiPanel;
    if(!reasonLbl || !panel) return;
    reasonLbl.setText(reason);
    const reasonHeight = reasonLbl.getIdealHeight?.() || reasonLbl.extent.height;
    reasonLbl.setExtentHeight(reasonHeight);
    let bottom = reasonLbl.extent.top + reasonHeight;
    if(press !== undefined && pressLbl){
      pressLbl.setText(press);
      pressLbl.show();
      const pressHeight = pressLbl.getIdealHeight?.() || pressLbl.extent.height;
      const pressTop = reasonLbl.extent.top + 2 + reasonHeight;
      pressLbl.setExtentTop(pressTop);
      pressLbl.setExtentHeight(pressHeight);
      bottom = pressTop + pressHeight;
    }else{
      pressLbl?.hide();
    }
    const height = bottom + 5;
    panel.setExtentHeight?.(height);
    panel.extent.height = height;
    // The labels are placed against the menu's size, and the frame is drawn
    // to the panel's: both follow the new height.
    this.height = height;
    panel.resizeControl();
    reasonLbl.placeText();
    pressLbl?.placeText();
    this.recalculatePosition();
  }

  show(){
    super.show();
    this.tGuiPanel.pulsing = true;
    if(this.LBL_PAUSEREASON) this.LBL_PAUSEREASON.pulsing = true;
    if(this.LBL_PRESS) this.LBL_PRESS.pulsing = true;
    this.recalculatePosition();
  }

  applyViewportScale(): boolean {
    if(!this.tGuiPanel?.widget) return false;
    const { scale } = xboxPausePlacement(this.layoutRect, ResolutionManager.getViewportWidth(), ResolutionManager.getViewportHeight());
    if(scale === this.scale) return false;
    this.scale = scale;
    this.tGuiPanel.widget.scale.set(scale, scale, 1.0);
    commitGuiTransform(this.tGuiPanel.widget);
    return true;
  }

  resize(){
    this.applyViewportScale();
    this.recalculatePosition();
  }

  recalculatePosition(){
    if(!this.tGuiPanel?.widget) return;
    this.tGuiPanel.recalculate();
    const rect = { ...this.layoutRect, height: this.tGuiPanel.extent.height || this.layoutRect.height };
    const at = xboxPausePlacement(rect, ResolutionManager.getViewportWidth(), ResolutionManager.getViewportHeight());
    this.tGuiPanel.widget.position.x = Math.round(at.x);
    this.tGuiPanel.widget.position.y = Math.round(at.y);
    commitGuiTransform(this.tGuiPanel.widget);
    this.tGuiPanel.updateBounds?.();
  }

  /** Whether the Xbox HUD is up, so this banner stands in for the PC one. */
  static wanted(): boolean {
    return !!GameState.MenuManager?.InGameOverlay?.xboxHud?.active;
  }
}
