import { GameState } from "@engine/runtime/GameState";
import { AutoPauseState } from "@engine/enums/engine/AutoPauseState";
import { MiniGameType } from "@engine/enums/engine/MiniGameType";
import type { GUILabel, GUIButton } from "@engine/gui";
import { InGamePause as K1_InGamePause } from "@engine/games/kotor/menu/InGamePause";
import { XboxPause } from "@engine/games/xbox-hud/XboxPause";
import { screenTextScale } from "@engine/gui/screenTextScale";

/** SetPauseReason TLK ids (TSL). */
const TLK_PAUSE_GENERIC = 0x5e4;
const TLK_PAUSE_ENEMY = 0xbe5c;
const TLK_PAUSE_END_ROUND = 0xa5c0;
const TLK_PAUSE_ACTION_MENU = 0xa5f2;
const TLK_PAUSE_NEW_TARGET = 0xa5f1;
const TLK_PAUSE_PARTY_KILLED = 0xa59d;
const TLK_PAUSE_REASON10 = 0xbe5e;
const TLK_PAUSE_MINE = 0xbe5f;
/** TSL rewrites LBL_PRESS when shown. */
const TLK_PRESS_CONTINUE = 0x21477;
const TLK_PRESS_FORFEIT = 136309;
const TLK_PRESS_UNPAUSE = 136318;

/**
 * InGamePause class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file InGamePause.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class InGamePause extends K1_InGamePause {

  declare LBL_PAUSEREASON: GUILabel;
  declare LBL_PRESS: GUILabel;
  declare BTN_UNPAUSE: GUIButton;
  /** The console banner, shown instead of this one while the Xbox HUD is up. */
  xbox?: XboxPause;

  constructor(){
    super();
    this.gui_resref = 'pause_p';
    this.background = '';
    this.voidFill = false;
    // Overlay only — do not SetEngineMode(INGAME). Minigame Escape pause must
    // keep Mode==MINIGAME so FollowerCamera stays on camerahook.
    this.isOverlayGUI = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      this.BTN_UNPAUSE.addEventListener('click', (e) => {
        GameState.AutoPauseManager.Unpause();
      });
      resolve();
    }).then(() => this.loadXboxBanner());
  }

  async loadXboxBanner(){
    try{
      const xbox = new XboxPause('pause_x');
      xbox.manager = this.manager;
      await xbox.load();
      if(xbox.loaded) this.xbox = xbox;
    }catch(e){
      console.error('XboxPause', e);
    }
  }

  setPauseReason(reason: AutoPauseState | number){
    super.setPauseReason(reason);
    const text = (strRef: number) => GameState.TLKManager.GetStringById(strRef)?.Value ?? '';
    this.xbox?.setText(
      text(this.getPauseStrRef(reason)),
      this.shouldShowPressLabel(reason) ? text(this.getPressStrRef()) : undefined,
    );
  }

  /** Show whichever banner matches the HUD in use. */
  syncXboxBanner(){
    const xbox = this.xbox;
    const useXbox = !!xbox && this.bVisible && XboxPause.wanted();
    if(this.tGuiPanel?.widget) this.tGuiPanel.widget.visible = !useXbox;
    if(!xbox) return;
    if(useXbox && !xbox.bVisible) xbox.show();
    else if(!useXbox && xbox.bVisible) xbox.hide();
  }

  show(){
    super.show();
    this.syncXboxBanner();
  }

  hide(){
    super.hide();
    this.syncXboxBanner();
  }

  resize(){
    super.resize();
    if(this.xbox?.bVisible) this.xbox.resize();
  }

  /** The second line: how to go on, or in a race how to give up. */
  protected getPressStrRef(): number {
    const miniGame = GameState.module?.area?.miniGame;
    if(!miniGame) return TLK_PRESS_CONTINUE;
    return miniGame.type === MiniGameType.SWOOPRACE ? TLK_PRESS_FORFEIT : TLK_PRESS_UNPAUSE;
  }

  protected shouldShowPressLabel(reason: AutoPauseState | number): boolean {
    return !!GameState.module?.area?.miniGame || super.shouldShowPressLabel(reason);
  }

  protected getPauseStrRef(reason: AutoPauseState | number): number {
    if(GameState.module?.area?.miniGame) return TLK_PAUSE_GENERIC;
    switch(reason as number){
      case AutoPauseState.EnemySighted: return TLK_PAUSE_ENEMY;
      case AutoPauseState.CombatRoundEnd: return TLK_PAUSE_END_ROUND;
      case AutoPauseState.ActionMenuUsed: return TLK_PAUSE_ACTION_MENU;
      case AutoPauseState.NewTargetSelected: return TLK_PAUSE_NEW_TARGET;
      case AutoPauseState.PartyMemberKilled: return TLK_PAUSE_PARTY_KILLED;
      case AutoPauseState.ActionAddedToQueue: return TLK_PAUSE_REASON10;
      case AutoPauseState.MineSighted: return TLK_PAUSE_MINE;
      default: return TLK_PAUSE_GENERIC;
    }
  }

  protected applyPressLabelText(){
    const pressText = GameState.TLKManager.GetStringById(this.getPressStrRef())?.Value;
    if(pressText) this.LBL_PRESS?.setText(pressText);
  }

  recalculatePosition() {
    if(!this.tGuiPanel){ return; }
    this.setBannerScale(screenTextScale());
    if(this.centreInMiniGame()) return;
    this.tGuiPanel.extent.left =
      (this.viewWidth / 2) - (this.tGuiPanel.extent.width / 2) - 5;
    this.tGuiPanel.extent.top =
      (-this.viewHeight / 2) + (this.tGuiPanel.extent.height / 2) + this.bannerTop(45 * this.scale) / this.scale;
    this.tGuiPanel.recalculate();
  }

  update(delta: number = 0) {
    super.update(delta);
    this.recalculatePosition();
    this.syncXboxBanner();
    if(this.xbox?.bVisible) this.xbox.update(delta);
  }

}
