import type { PadControlGlyph } from "@engine/gui/GameMenu";
import { GameMenu } from "@engine/gui";
import type { GUIButton, GUILabel } from "@engine/gui";
import { Mouse } from "@engine/controls/Mouse";
import { fewerCredits, fewerItems, moreCredits, moreItems } from "@engine/games/amountSteps";
import type { Step } from "@engine/games/amountSteps";

export interface AmountQuestion {
  title: string;
  /** What the largest amount is called, such as "You have". */
  have: string;
  most: () => number;
  first: number;
  /** One when left out. */
  least?: number;
  isCredits?: boolean;
  /** On the button that takes the amount. */
  confirm: string;
  onPicked: (amount: number) => void;
}

/**
 * MenuAmount class.
 *
 * Asks in a multiplayer game how many credits or items to hand over, in the
 * box that Pazaak asks for a wager with.
 *
 * @file MenuAmount.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuAmount extends GameMenu {

  LBL_BG: GUILabel;
  LBL_WAGERVAL: GUILabel;
  LBL_TITLE: GUILabel;
  LBL_MAXIMUM: GUILabel;
  BTN_LESS: GUIButton;
  BTN_MORE: GUIButton;
  BTN_QUIT: GUIButton;
  BTN_WAGER: GUIButton;

  private question?: AmountQuestion;
  private amount = 0;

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
    // Its shade is only as large as the box's layout, which shows over a full screen.
    this.tGuiPanel.hideFill();
    this.BTN_QUIT.addEventListener('click', (e) => {
      e.stopPropagation();
      this.close();
    });
    this.BTN_WAGER.addEventListener('click', (e) => {
      e.stopPropagation();
      this.confirm();
    });
    this.BTN_LESS.addEventListener('click', (e) => {
      e.stopPropagation();
      this.step(fewerCredits, fewerItems);
    });
    this.BTN_MORE.addEventListener('click', (e) => {
      e.stopPropagation();
      this.step(moreCredits, moreItems);
    });
    this.addEventListener('keydown', (e: KeyboardEvent) => {
      const button = e.code === 'Enter' || e.code === 'NumpadEnter' ? this.BTN_WAGER
        : e.code === 'ArrowRight' || e.code === 'ArrowUp' ? this.BTN_MORE
        : e.code === 'ArrowLeft' || e.code === 'ArrowDown' ? this.BTN_LESS : undefined;
      if(!button) return;
      e.preventDefault();
      button.click();
    });
  }

  isAsking(question: AmountQuestion | undefined): boolean {
    return !!question && this.question === question && this.isVisible();
  }

  ask(question: AmountQuestion): void {
    this.question = question;
    this.amount = question.first;
    this.open();
  }

  /** Shift takes items ten at a time. */
  private step(credits: Step, items: (by: number) => Step): void {
    if(!this.question) return;
    const next = this.question.isCredits ? credits : items(Mouse.shiftKey ? 10 : 1);
    this.pick(next(this.amount, this.question.most(), this.question.least ?? 1));
  }

  show(): void {
    super.show();
    this.LBL_TITLE?.setText(this.question?.title ?? '');
    this.BTN_WAGER.setText(this.question?.confirm ?? '');
    this.BTN_QUIT.setText('Cancel');
    this.pick(this.amount);
  }

  private pick(amount: number): void {
    const most = this.question?.most() ?? 0;
    this.amount = Math.max(this.question?.least ?? 1, Math.min(amount, most));
    this.LBL_WAGERVAL.setText(String(this.amount));
    this.LBL_MAXIMUM.setText(`${this.question?.have}: ${most}`);
  }

  private confirm(): void {
    const { question, amount } = this;
    this.close();
    question?.onPicked(amount);
  }

  triggerControllerDLeftPress() {
    this.BTN_LESS?.click();
  }

  triggerControllerDRightPress() {
    this.BTN_MORE?.click();
  }

  triggerControllerAPress() {
    this.BTN_WAGER?.click();
  }

  triggerControllerBPress() {
    this.BTN_QUIT?.click();
  }

  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    this.addPadGlyph(glyphs, 'dpad_left', this.BTN_LESS);
    this.addPadGlyph(glyphs, 'dpad_right', this.BTN_MORE);
    this.addPadGlyph(glyphs, 'a', this.BTN_WAGER);
    this.addPadGlyph(glyphs, 'b', this.BTN_QUIT);
    return glyphs;
  }
}
