import { GameState } from "@engine/runtime/GameState";
import type { GuiSolidQuad } from "@engine/gui/GuiDrawState";
import type { GUILabel, GUIListBox } from "@engine/gui";
import { InGameDialog as K1_InGameDialog } from "@engine/games/kotor/menu/InGameDialog";
import * as THREE from "three";

/**
 * InGameDialog class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file InGameDialog.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** The letterbox bars as plain draw data. */
const LETTERBOX_SOLID: GuiSolidQuad = { color: { r: 0, g: 0, b: 0 }, opacity: 1, minX: -0.5, maxX: 0.5, minY: -0.5, maxY: 0.5 };

export class InGameDialog extends K1_InGameDialog {

  declare LBL_MESSAGE: GUILabel;
  declare LB_REPLIES: GUIListBox;

  constructor(){
    super();
    this.gui_resref = 'dialog_p';
    this.background = '';
    this.voidFill = false;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      this.LBL_MESSAGE.setText('');
      this.LBL_MESSAGE.setTextColor(this.LBL_MESSAGE.defaultColor.r, this.LBL_MESSAGE.defaultColor.g, this.LBL_MESSAGE.defaultColor.b);

      this.LB_REPLIES.extent.left = -(GameState.ResolutionManager.getViewportWidth()/2) + this.LB_REPLIES.extent.width/2 + 16;
      this.LB_REPLIES.extent.top = (GameState.ResolutionManager.getViewportHeight()/2) - this.LB_REPLIES.extent.height/2;
      this.LB_REPLIES.calculatePosition();
      this.LB_REPLIES.calculateBox();
      this.LB_REPLIES.padding = 5;
      this.LB_REPLIES.onClicked = (_entry: any, _control: any, index: number) => {
        if (index < 0) return;
        GameState.CutsceneManager.selectReplyAtIndex(index);
      }

      let geometry = new THREE.PlaneGeometry( 1, 1, 1 );
      let material = new THREE.MeshBasicMaterial( {color: 0x000000, side: THREE.DoubleSide} );
      this.topBar = new THREE.Mesh( geometry, material );
      this.bottomBar = new THREE.Mesh( geometry, material );

      // Renderer-neutral: a solid black unit quad (scaled to the bar).
      this.topBar.userData.guiSolid = this.bottomBar.userData.guiSolid = LETTERBOX_SOLID;

      this.resetLetterBox();

      this.tGuiPanel.widget.add(this.topBar);
      this.tGuiPanel.widget.add(this.bottomBar);
      resolve();
    });
  }
  
}
