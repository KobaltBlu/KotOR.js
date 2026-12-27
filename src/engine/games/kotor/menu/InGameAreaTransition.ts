import { EngineMode } from "@engine/enums/engine/EngineMode";
import { GameMenu, GUIPanelCoordFlags, commitGuiTransform } from "@engine/gui";
import type { GUILabel } from "@engine/gui";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { GameState } from "@engine/runtime/GameState";

import { isDoor } from "@engine/module/guards/isDoor";
import { isTrigger } from "@engine/module/guards/isTrigger";
import { guiTextPalette, type GUIRGB } from "@engine/gui/guiTextPalette";

/** The icon and its backing, and the place name, in one state of the prompt. */
export interface TransitionPromptColours {
  icon: GUIRGB;
  text: GUIRGB;
}

const GREY: GUIRGB = { r: 0.5, g: 0.5, b: 0.5 };
const WHITE: GUIRGB = { r: 1, g: 1, b: 1 };

/**
 * The place name the prompt shows: "Dantooine - Courtyard" reads "Courtyard".
 * The first dash, the character after it and all before them are dropped.
 */
export function transitionPromptText(destination: string): string {
  const dash = destination.indexOf('-');
  return dash < 0 ? destination : destination.slice(dash + 2);
}

/**
 * InGameAreaTransition class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * UpdateAreaTransitionGUI /
 * HideAreaTransition (K1, K2).
 *
 * @file InGameAreaTransition.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class InGameAreaTransition extends GameMenu {

  engineMode: EngineMode = EngineMode.INGAME;
  /** Overlay so show does not force EngineMode via GameMenu.show. */
  isOverlayGUI = true;
  acceptsPadInput = false;
  /**
   * ctor: bit_flags = flags & ~DockDesignY | DockDesignX
   * (K1).
   */
  panelCoordFlags: number = GUIPanelCoordFlags.UseExtentOffset | GUIPanelCoordFlags.DockDesignX;

  LBL_ICON: GUILabel;
  LBL_TEXTBG: GUILabel;
  LBL_DESCRIPTION: GUILabel;

  /** Object currently driving the destination label. */
  transitionObject: GameObject;

  private underBark = false;

  constructor(){
    super();
    // Laid out against the screen edges, not a centred 800x600 panel.
    this.scaleToViewport = false;
    this.scaleWithText = true;
    this.gui_resref = 'areatransition';
    this.background = '';
    this.voidFill = false;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      resolve();
    });
  }

  SetDescription(text = '') {
    this.LBL_DESCRIPTION.setText(text);
  }

  /**
   * SetTransitionObject.
   * Pass undefined / falsy to clear (OBJECT_INVALID / 0x7F000000).
   */
  setTransitionObject(object: GameObject | undefined){
    if(!object){
      this.transitionObject = undefined;
      return;
    }

    if(isDoor(object) || isTrigger(object)){
      if(this.transitionObject !== object){
        this.transitionObject = object;
        this.SetDescription(transitionPromptText(object.getTransitionDestin()));
      }
    }
  }

  unsetTransitionObject(object: GameObject){
    if(this.transitionObject == object){
      this.transitionObject = undefined;
    }
  }

  /**
   * UpdateAreaTransitionGUI.
   * Show when a candidate object is set and TransPending is clear; otherwise hide
   * (keeping the panel during TransPending).
   */
  updateAreaTransitionGUI(){
    const area = GameState.module?.area;
    // : require module/area/server area and sw_gui_status == 1 (in-game).
    if(!area || GameState.Mode !== EngineMode.INGAME){
      this.hideAreaTransition();
      return;
    }

    if(!this.transitionObject){
      this.hideAreaTransition();
      return;
    }

    if(area.transPending){
      // : PanelExists → SendPanelToBack; do not RemovePanel.
      return;
    }

    if(!this.isVisible()){
      this.show();
    }
    this.colourPrompt();
    this.placeUnderBark();
  }

  /** The prompt sits right under a line someone is calling out, or else at its own height. */
  private placeUnderBark(){
    if(!this.tGuiPanel) return;
    const top = this.manager?.InGameBark?.getScreenBottom();
    if(top === undefined){
      if(this.underBark) this.recalculatePosition();
      this.underBark = false;
      return;
    }
    this.underBark = true;
    const height = this.tGuiPanel.extent.height * this.scale;
    const y = Math.trunc(GameState.ResolutionManager.getViewportHeight() / 2 - top - height / 2);
    if(this.tGuiPanel.widget.position.y === y) return;
    this.tGuiPanel.widget.position.y = y;
    commitGuiTransform(this.tGuiPanel.widget);
    this.tGuiPanel.updateScale();
  }

  /** The prompt's colours when the party can go through, and greyed out when it can't. */
  protected promptColours(canTravel: boolean): TransitionPromptColours {
    return canTravel
      ? { icon: WHITE, text: guiTextPalette().standard }
      : { icon: GREY, text: GREY };
  }

  /** What the prompt was last coloured for. */
  private colouredFor?: boolean;

  private colourPrompt(){
    const canTravel = GameState.PartyManager.CanPartyTravel();
    if(canTravel === this.colouredFor) return;
    const { icon, text } = this.promptColours(canTravel);
    this.colouredFor = canTravel;
    this.LBL_TEXTBG.setBorderColor(icon.r, icon.g, icon.b);
    this.LBL_ICON.setBorderColor(icon.r, icon.g, icon.b);
    this.LBL_DESCRIPTION.setTextColor(text.r, text.g, text.b);
  }

  /**
   * HideAreaTransition.
   * While TransPending, leave the panel up (SendPanelToBack). Otherwise clear the
   * transition object and RemovePanel.
   */
  hideAreaTransition(){
    const area = GameState.module?.area;
    if(area?.transPending){
      return;
    }
    this.transitionObject = undefined;
    if(this.isVisible()){
      this.hide();
    }
  }
  
}
