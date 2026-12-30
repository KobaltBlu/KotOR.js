import { EngineMode } from "@engine/enums/engine/EngineMode";
import { GameMenu } from "@engine/gui";
import type { GUILabel } from "@engine/gui";
import { GameState } from "@engine/runtime/GameState";
import { Anchor } from "@core/enums/gui/Anchor";

/**
 * InGameComputerCam class.
 *
 * — placeable-cam overlay during
 * computer ConversationType==1 + CameraAngle==6. Enter (and a click on
 * LBL_RETURN) skips the line, then returns to the computer interface;
 * SetLiveFeedMessageVisible toggles the live-feed label.
 *
 * @file InGameComputerCam.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class InGameComputerCam extends GameMenu {

  engineMode: EngineMode = EngineMode.DIALOG;
  LBL_RETURN: GUILabel;
  /** Optional live-feed caption from layout (name varies; resolved at init). */
  LBL_LIVEFEED: GUILabel | undefined;

  constructor(){
    super();
    // Laid out against the screen edges, not a centred 800x600 panel.
    this.scaleToViewport = false;
    this.scaleWithText = true;
    this.gui_resref = 'computercamera';
    this.background = '';
    this.voidFill = false;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    this.LBL_RETURN?.setTextOutline(true);
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.bindReturnClick();
      this.resolveLiveFeedLabel();
      this.anchorMessageLabels();
      resolve();
    });
  }

  /**
   * The camera feed fills the screen, so the message sits at the bottom
   * centre of the viewport (keeping its layout gap from the bottom edge)
   * rather than inside a centred 640x480 panel.
   */
  protected anchorMessageLabels() {
    for(const label of [this.LBL_RETURN, this.LBL_LIVEFEED]){
      if(label) label.anchor = Anchor.BottomCenter;
    }
  }

  protected bindReturnClick() {
    if(!this.LBL_RETURN){ return; }
    this.LBL_RETURN.addEventListener('click', () => {
      // The press that skipped the line must not also leave the feed when it is let go.
      const cutscene = GameState.CutsceneManager;
      if(!cutscene || cutscene.isListening || cutscene.replySelectLocked) return;
      cutscene.returnToComputer();
    });
  }

  /** A / Start do what Enter does: skip the line, then return to the interface. */
  triggerControllerAPress() {
    GameState.CutsceneManager?.playerAccept();
  }

  triggerControllerStartPress() {
    this.triggerControllerAPress();
  }

  protected resolveLiveFeedLabel() {
    // Prefer an explicit live-feed control if the layout names one.
    const named =
      this.getControlByName?.('LBL_MESSAGE') ||
      this.getControlByName?.('LBL_LIVEFEED') ||
      this.getControlByName?.('LBL_LIVE_FEED');
    if(named && named !== this.LBL_RETURN){
      this.LBL_LIVEFEED = named as GUILabel;
      return;
    }
    // Fallback: first non-Return label child on the panel.
    const children = this.tGuiPanel?.children || [];
    for(let i = 0; i < children.length; i++){
      const child = children[i] as GUILabel;
      if(child && child !== this.LBL_RETURN && (child as any).setText){
        this.LBL_LIVEFEED = child;
        return;
      }
    }
  }

  /** Whether the shot's message shows; TSL hides it for CamVidEffect -2 and 10. */
  setLiveFeedVisible(visible: boolean) {
    if(!this.LBL_LIVEFEED){ return; }
    if(visible){
      this.LBL_LIVEFEED.show?.();
    }else{
      this.LBL_LIVEFEED.hide?.();
    }
  }

}
