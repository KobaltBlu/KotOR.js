import { GameMenu, commitGuiTransform } from "@engine/gui";
import type { GUILabel } from "@engine/gui";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { GameState } from "@engine/runtime/GameState";
import { Vector3 } from "@math";

/** Below the bar a conversation draws across the top. */
const TOP = 134;
/** On the frame of a computer's screen, above its text. */
const COMPUTER_TOP = 10;
const LEFT = 10;
const PADDING = 14;

/**
 * InGameTalkNotice class.
 *
 * Says over a multiplayer conversation who is being waited for, in the box
 * that lines spoken in passing appear in.
 *
 * @file InGameTalkNotice.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class InGameTalkNotice extends GameMenu {

  engineMode: EngineMode = EngineMode.DIALOG;
  LBL_BARKTEXT: GUILabel;
  isOverlayGUI = true;
  acceptsPadInput = false;
  private notice = '';
  /** The height it was placed at and the size of the window then. */
  private place = '';

  constructor(){
    super();
    this.scaleToViewport = false;
    this.gui_resref = 'barkbubble';
    this.background = '';
    this.voidFill = false;
  }

  /** Shows this text, or nothing when it is empty. */
  tell(notice: string): void {
    const top = this.manager.InGameComputer?.isVisible() ? COMPUTER_TOP : TOP;
    const { ResolutionManager } = GameState;
    const [width, height] = [ResolutionManager.getViewportWidth(), ResolutionManager.getViewportHeight()];
    const place = [top, width, height].join();
    if(notice === this.notice && place === this.place && this.isVisible() === !!notice) return;
    this.notice = notice;
    this.place = place;
    if(!notice){
      this.hide();
      return;
    }
    // Shown without joining the open menus, so the replies under it still take the clicks.
    this.show();
    // Over a computer's backdrop, under anything that pops up.
    this.setRenderOrderBias(this.manager.GUI_MODAL_BASE - this.manager.GUI_LAYER_STRIDE);
    this.LBL_BARKTEXT.setText(notice);
    const size = new Vector3();
    this.LBL_BARKTEXT.text.geometry.boundingBox?.getSize(size);
    this.tGuiPanel.extent.height = Math.ceil(size.y) + PADDING;
    this.tGuiPanel.resizeControl();
    this.tGuiPanel.widget.position.x = -width / 2 + this.tGuiPanel.extent.width / 2 + LEFT;
    this.tGuiPanel.widget.position.y = height / 2 - this.tGuiPanel.extent.height / 2 - top;
    commitGuiTransform(this.tGuiPanel.widget);
    this.LBL_BARKTEXT.setText(notice);
  }
}
