import { InGameConfirm } from "@engine/games/kotor/menu/InGameConfirm";
import type { GFFObject } from "@core/resource/GFFObject";
import type { GUIButton, GUIControl } from "@engine/gui";
import { findGuiControl, getGuiControlExtent, setGuiControlExtent } from "@engine/gui/guiLayoutEdit";
import { recentChat } from "@engine/multiplayer/lobby/recentChat";

export interface WaitChoice {
  label: string;
  act(): void;
}

export interface WaitLook {
  message: string;
  main?: WaitChoice;
  /** Also what Escape and B do. */
  back?: WaitChoice;
}

/** Wide enough for a few words on one line. */
const BUTTON_WIDTH = 220;

/** The game reads <...> in its text as a token to fill in. */
const plain = (text: string): string => text.replace(/[<>]/g, '');

/**
 * InGameWaitBox class.
 *
 * Tells a player of a multiplayer game who they are waiting for. Unlike the
 * message box it stays until the waiting is over, and its text can change.
 *
 * @file InGameWaitBox.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class InGameWaitBox extends InGameConfirm {

  #look?: WaitLook;
  #drawn = '';

  protected onMenuGFFLoaded(gff: GFFObject): void {
    for(const tag of ['BTN_OK', 'BTN_CANCEL']){
      const button = findGuiControl(gff, tag);
      if(!button) continue;
      const { left, width } = getGuiControlExtent(button);
      setGuiControlExtent(button, { left: left - Math.round((BUTTON_WIDTH - width) / 2), width: BUTTON_WIDTH });
    }
  }

  async menuControlInitializer(skipInit: boolean = false) {
    // The message box closes on every press; this one doesn't.
    await super.menuControlInitializer(true);
    if(skipInit) return;
    const press = (button: GUIButton, choice: () => WaitChoice | undefined) => button.addEventListener('click', (e) => {
      e.stopPropagation();
      choice()?.act();
    });
    press(this.BTN_OK, () => this.#look?.main);
    press(this.BTN_CANCEL, () => this.#look?.back);
    this.tGuiPanel.extent.top = 0;
    this.tGuiPanel.extent.left = 0;
  }

  protected getBackControl(): GUIControl | undefined {
    return this.#look?.back ? this.BTN_CANCEL : this.#look?.main ? this.BTN_OK : undefined;
  }

  /** Both would take the same click. */
  #isBehindAnother(): boolean {
    return this.manager.activeModals.some((modal) => modal !== this && modal.isVisible() && modal.acceptsPadInput !== false);
  }

  /** Call every frame with what to show, or with nothing once the waiting is over. */
  tell(look?: WaitLook): void {
    this.#look = look;
    if(!look || this.#isBehindAnother()){
      if(this.isVisible()) this.close();
      return;
    }
    const message = plain([look.message, ...recentChat()].join('\n\n'));
    const drawn = [message, look.main?.label, look.back?.label].join('|');
    if(this.isVisible() && drawn === this.#drawn) return;
    this.#drawn = drawn;
    if(look.main) this.BTN_OK.setText(plain(look.main.label));
    if(look.back) this.BTN_CANCEL.setText(plain(look.back.label));
    this.showOk = !!look.main;
    this.showCancel = !!look.back;
    this.LB_MESSAGE.extent.top = 0;
    this.LB_MESSAGE.setItem(message);
    this.messageBoxHeight = this.LB_MESSAGE.children[0].textSize.y;
    this.LB_MESSAGE.extent.height = this.LB_MESSAGE.height = this.messageBoxHeight;
    this.LB_MESSAGE.resizeControl();
    this.resizeModal();
    // Not the first button, which a second press on Play would pick.
    this.selectedControl = this.getBackControl();
    if(this.isVisible()){
      this.recalculatePosition();
      this.LB_MESSAGE.updateList();
    }else{
      this.open();
    }
  }
}
