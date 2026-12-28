import { EngineMode } from "@engine/enums/engine/EngineMode";
import { LoadScreen } from "@engine/games/kotor/menu/LoadScreen";
import { GameState } from "@engine/runtime/GameState";

/**
 * InGameWaitScreen class.
 *
 * Keeps the look of the load screen over an area that is loaded, until the
 * other players of a multiplayer game have loaded it too. Guests see it while
 * the host is still loading, before they can begin themselves.
 *
 * @file InGameWaitScreen.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class InGameWaitScreen extends LoadScreen {

  /** The picture is still being read. */
  #isComing = false;

  /** Shows the load screen of an area that someone else is loading. */
  async await(area: string, notice: string): Promise<void> {
    if(this.isVisible() || this.#isComing) return;
    this.#isComing = true;
    await this.setLoadBackground(`load_${area.toLowerCase()}`);
    if(!this.#isComing) return;
    this.#isComing = false;
    this.LBL_LOADING?.setText('');
    this.setHintMessage(notice.replace(/[<>]/g, ''));
    this.engineMode = GameState.Mode;
    this.open();
  }

  /** What is not shown yet stays away; the real load screen takes over from what is. */
  handOver(): void {
    this.#isComing = false;
  }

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
    this.#isComing = false;
    if(this.manager.activeMenus.includes(this)) this.close();
    else if(this.isVisible()) this.hide();
  }
}
