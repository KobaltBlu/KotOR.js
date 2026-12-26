import type { GUILabel } from "@engine/gui";
import { InGameComputerCam as K1_InGameComputerCam } from "@engine/games/kotor/menu/InGameComputerCam";

/**
 * InGameComputerCam class.
 *
 * TSL layout resref `computercam_p` (ctor).
 *
 * @file InGameComputerCam.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class InGameComputerCam extends K1_InGameComputerCam {

  declare LBL_RETURN: GUILabel;

  constructor(){
    super();
    this.gui_resref = 'computercam_p';
    this.background = '';
    this.voidFill = false;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.bindReturnClick();
      this.resolveLiveFeedLabel();
      this.anchorMessageLabels();
      resolve();
    });
  }

  /** The "return to interface" message is the one that comes and goes here. */
  setLiveFeedVisible(visible: boolean) {
    if(visible) this.LBL_RETURN?.show();
    else this.LBL_RETURN?.hide();
  }

}
