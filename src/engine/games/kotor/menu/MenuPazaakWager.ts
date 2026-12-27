import { TRADE_MESSAGE_COLOR } from "@engine/games/tsl/messageColors";
import type { PadControlGlyph } from "@engine/gui/GameMenu";
import { Mouse } from "@engine/controls/Mouse";
import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUILabel, GUIButton } from "@engine/gui";

/** TLK 32321: "Max wager" label prefix */
const TLK_MAX_WAGER = 32321;
/** TLK 38600: "Your credits" label prefix */
const TLK_YOUR_CREDITS = 38600;
/** TLK 42424: "Quit Pazaak?" confirmation */
const TLK_QUIT_PAZAAK_CONFIRM = 42424;

/** Seconds a wager button is held before it repeats, and between repeats. */
const WAGER_REPEAT_DELAY = 0.5;
const WAGER_REPEAT_INTERVAL = 1 / 15;

/**
 * MenuPazaakWager class.
 *
 * Handles the wager selection popup for the Pazaak minigame.
 *
 * @file MenuPazaakWager.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuPazaakWager extends GameMenu {

  LBL_BG: GUILabel;
  LBL_WAGERVAL: GUILabel;
  LBL_TITLE: GUILabel;
  LBL_MAXIMUM: GUILabel;
  BTN_LESS: GUIButton;
  BTN_MORE: GUIButton;
  BTN_QUIT: GUIButton;
  BTN_WAGER: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'pazaakwager';
    this.background = '';
    this.voidFill = false;
    this.isOverlayGUI = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      /**
       * BTN_QUIT: Show "Quit Pazaak?" confirmation.
       */
      this.BTN_QUIT.addEventListener('click', () => {
        this.handleQuitClicked();
      });

      /**
       * BTN_WAGER: Confirm the wager
       */
      this.BTN_WAGER.addEventListener('click', () => {
        this.handleWagerClicked();
      });

      /**
       * BTN_LESS / BTN_MORE: a press changes the wager by one, and holding the
       * button keeps changing it. Pad clicks carry no mouse event.
       */
      for(const [button, amount] of [[this.BTN_LESS, -1], [this.BTN_MORE, 1]] as const){
        button.addEventListener('mouseDown', () => {
          this.heldAmount = amount;
          this.repeatTimer = WAGER_REPEAT_DELAY;
          this.changeWager(amount);
        });
        button.addEventListener('mouseUp', () => { this.heldAmount = 0; });
        button.addEventListener('click', (event: unknown, mouseEvent?: unknown) => {
          if(!mouseEvent) this.changeWager(amount);
        });
      }

      resolve();
    });
  }

  /** The held button's change to the wager, 0 when neither is held. */
  private heldAmount = 0;
  private repeatTimer = 0;

  private changeWager(amount: number){
    const before = GameState.PazaakManager.Wager;
    if(amount > 0){
      GameState.PazaakManager.IncreaseWager(amount);
    }else{
      GameState.PazaakManager.DecreaseWager(-amount);
    }
    if(GameState.PazaakManager.Wager !== before){
      GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
    }
    this.rebuild();
  }

  update(delta: number){
    super.update(delta);
    if(!this.heldAmount) return;
    if(!Mouse.leftDown){
      this.heldAmount = 0;
      return;
    }
    this.repeatTimer -= delta;
    while(this.repeatTimer <= 0){
      this.repeatTimer += WAGER_REPEAT_INTERVAL;
      this.changeWager(this.heldAmount);
    }
  }

  /**
   * Handle BTN_QUIT - show confirmation then cancel if confirmed.
   */
  private handleQuitClicked(){
    GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_click');
    GameState.MenuManager.InGameConfirm.setMessageColors?.(TRADE_MESSAGE_COLOR);
    GameState.MenuManager.InGameConfirm.showConfirmDialog(
      TLK_QUIT_PAZAAK_CONFIRM,
      () => {
        GameState.PazaakManager.CancelPazaak();
      },
      () => { /* cancel - do nothing */ }
    );
  }

  /**
   * Handle BTN_WAGER - confirm wager, close popup, stay on setup.
   */
  private handleWagerClicked(){
    GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_click');
    GameState.PazaakManager.WagerPlaced = true;
    this.close();
  }

  private getPlayerGold(): number {
    return GameState.PartyManager?.Gold ?? 0;
  }

  show() {
    super.show();
    this.heldAmount = 0;
    this.rebuild();
  }

  /**
   * Update the wager text and maximum text.
   */
  rebuild(){
    const pm = GameState.PazaakManager;
    const playerGold = this.getPlayerGold();
    const maxWager = Math.min(pm.MaxWager, playerGold);

    pm.Wager = Math.max(pm.MinWager, Math.min(pm.Wager, maxWager));

    this.LBL_WAGERVAL.setText(pm.Wager.toString());

    const tlkMax = GameState.TLKManager?.GetStringById?.(TLK_MAX_WAGER)?.Value ?? 'Max wager';
    const tlkCredits = GameState.TLKManager?.GetStringById?.(TLK_YOUR_CREDITS)?.Value ?? 'Your credits';
    this.LBL_MAXIMUM.setText(`${tlkMax} ${maxWager}\n${tlkCredits} ${playerGold}`);
  }

  /** Left / right change the wager, A and Start place it, B and Back quit. */
  triggerControllerDLeftPress() {
    this.BTN_LESS?.click();
  }

  triggerControllerDRightPress() {
    this.BTN_MORE?.click();
  }

  triggerControllerDDownPress() {
    this.BTN_LESS?.click();
  }

  triggerControllerDUpPress() {
    this.BTN_MORE?.click();
  }

  triggerControllerAPress() {
    this.BTN_WAGER?.click();
  }

  triggerControllerStartPress() {
    this.BTN_WAGER?.click();
  }

  triggerControllerBPress() {
    this.BTN_QUIT?.click();
  }


  /** Pad button symbols drawn on this menu's controls. */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    this.addPadGlyph(glyphs, 'dpad_left', this.BTN_LESS);
    this.addPadGlyph(glyphs, 'dpad_right', this.BTN_MORE);
    this.addPadGlyph(glyphs, 'a', this.BTN_WAGER);
    this.addPadGlyph(glyphs, 'b', this.BTN_QUIT);
    return glyphs;
  }

}
