import { EngineMode } from "@engine/enums/engine/EngineMode";
import { LoadScreen } from "@engine/games/kotor/menu/LoadScreen";
import { GameState } from "@engine/runtime/GameState";

/**
 * InGameWaitScreen class.
 *
 * Keeps the look of the load screen over an area that is loaded, until the
 * other players of a multiplayer game have loaded it too.
 *
 * @file InGameWaitScreen.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class InGameWaitScreen extends LoadScreen {

  /** Takes over from the load screen, which has just closed. */
  cover(): void {
    const { LoadScreen: before } = this.manager;
    const picture = before.tGuiPanel.getFillTexture();
    if(picture) this.tGuiPanel.setFillTexture(picture);
    this.LBL_LOADING?.setText(before.LBL_LOADING?.getText() ?? '');
    this.setHintMessage(before.LBL_HINT.getText() ?? '');
    // The game goes on behind it, where it waits by itself.
    this.engineMode = GameState.Mode;
    if(GameState.Mode === EngineMode.DIALOG){
      // A conversation that has begun must not be opened anew when this closes.
      this.show();
      this.setRenderOrderBias(this.manager.GUI_MODAL_BASE - 2 * this.manager.GUI_LAYER_STRIDE);
    }else{
      this.open();
    }
    this.setProgress(100);
  }

  uncover(): void {
    if(this.manager.activeMenus.includes(this)) this.close();
    else if(this.isVisible()) this.hide();
  }
}
