import type { PadControlGlyph } from "@engine/gui/GameMenu";
import { GameMenu } from "@engine/gui";
import type { GUIButton, GUILabel } from "@engine/gui";
import { fewerCredits, moreCredits } from "@engine/games/creditSteps";
import { giveCreditsTo, otherPlayers } from "@engine/multiplayer/multiplayerRole";
import { GameState } from "@engine/runtime/GameState";

const FIRST_AMOUNT = 100;

/**
 * MenuSendCredits class.
 *
 * Asks in a multiplayer game how many credits to hand to another player, in
 * the box that Pazaak asks for a wager with.
 *
 * @file MenuSendCredits.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuSendCredits extends GameMenu {

  LBL_WAGERVAL: GUILabel;
  LBL_TITLE: GUILabel;
  LBL_MAXIMUM: GUILabel;
  BTN_LESS: GUIButton;
  BTN_MORE: GUIButton;
  BTN_QUIT: GUIButton;
  BTN_WAGER: GUIButton;

  private player = 0;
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
      this.send();
    });
    this.BTN_LESS.addEventListener('click', (e) => {
      e.stopPropagation();
      this.pick(fewerCredits(this.amount, this.credits));
    });
    this.BTN_MORE.addEventListener('click', (e) => {
      e.stopPropagation();
      this.pick(moreCredits(this.amount, this.credits));
    });
  }

  private get credits(): number {
    return GameState.PartyManager.Gold;
  }

  openFor(player: number): void {
    this.player = player;
    this.amount = FIRST_AMOUNT;
    this.open();
  }

  show(): void {
    super.show();
    const name = otherPlayers().find(({ id }) => id === this.player)?.name ?? '';
    this.LBL_TITLE?.setText(`Credits to ${name}`);
    this.BTN_WAGER.setText('Give');
    this.BTN_QUIT.setText('Cancel');
    this.pick(this.amount);
  }

  private pick(amount: number): void {
    this.amount = Math.max(1, Math.min(amount, this.credits));
    this.LBL_WAGERVAL.setText(String(this.amount));
    this.LBL_MAXIMUM.setText(`Your credits: ${this.credits}`);
  }

  private send(): void {
    const { player, amount } = this;
    this.close();
    giveCreditsTo(player, amount);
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
