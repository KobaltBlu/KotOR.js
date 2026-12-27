import type { PadControlGlyph } from "@engine/gui/GameMenu";
import { PazaakTurnMode } from "@core/enums/minigames/PazaakTurnMode";
import { PazaakHandSlots } from "@core/enums/minigames/PazaakHandSlots";
import { PazaakTableSlots } from "@core/enums/minigames/PazaakTableSlots";
import { PazaakTutorial } from "@engine/minigames/PazaakTutorial";
import { sharedPazaak } from "@engine/multiplayer/multiplayerRole";
import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUILabel, GUIButton, GUIControl } from "@engine/gui";
import { PazaakTurnState } from "@core/enums/minigames/PazaakTurnState";
import { PazaakCards } from "@core/enums/minigames/PazaakCards";
import { isFlippablePazaakCard } from "@engine/minigames/pazaakRules";
import { guiTextPalette, K1_TEXT_PALETTE, rgbArgs } from "@engine/gui/guiTextPalette";

/** "Forfeit the game?" confirmation. */
export const TLK_FORFEIT_PAZAAK_CONFIRM = 0xa5b9;

/**
 * MenuPazaakGame class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuPazaakGame.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuPazaakGame extends GameMenu {

  LBL_NPCSIDEDECK: GUILabel;
  LBL_PLRSIDEDECK: GUILabel;
  BTN_NPC0: GUIButton;
  BTN_NPC3: GUIButton;
  BTN_NPC6: GUIButton;
  BTN_PLR0: GUIButton;
  BTN_PLR3: GUIButton;
  BTN_PLR6: GUIButton;
  BTN_PLR7: GUIButton;
  BTN_PLR4: GUIButton;
  BTN_PLR1: GUIButton;
  BTN_NPC7: GUIButton;
  BTN_NPC4: GUIButton;
  BTN_NPC1: GUIButton;
  BTN_PLR5: GUIButton;
  BTN_PLR2: GUIButton;
  BTN_PLR8: GUIButton;
  BTN_NPC8: GUIButton;
  BTN_NPC5: GUIButton;
  BTN_NPC2: GUIButton;
  BTN_NPCSIDE2: GUIButton;
  BTN_NPCSIDE0: GUIButton;
  BTN_PLRSIDE2: GUIButton;
  BTN_PLRSIDE0: GUIButton;
  BTN_NPCSIDE3: GUIButton;
  BTN_NPCSIDE1: GUIButton;
  BTN_PLRSIDE3: GUIButton;
  BTN_PLRSIDE1: GUIButton;
  LBL_NPC0: GUILabel;
  LBL_NPC3: GUILabel;
  LBL_NPC6: GUILabel;
  LBL_PLR0: GUILabel;
  LBL_PLR3: GUILabel;
  LBL_PLR6: GUILabel;
  LBL_NPC1: GUILabel;
  LBL_NPC4: GUILabel;
  LBL_NPC7: GUILabel;
  LBL_PLR1: GUILabel;
  LBL_PLR4: GUILabel;
  LBL_PLR7: GUILabel;
  LBL_NPC2: GUILabel;
  LBL_NPC8: GUILabel;
  LBL_NPC5: GUILabel;
  LBL_PLR2: GUILabel;
  LBL_PLR5: GUILabel;
  LBL_PLR8: GUILabel;
  LBL_PLRSIDE0: GUILabel;
  LBL_PLRSIDE2: GUILabel;
  LBL_NPCSIDE0: GUILabel;
  LBL_NPCSIDE2: GUILabel;
  LBL_PLRSIDE1: GUILabel;
  LBL_PLRSIDE3: GUILabel;
  LBL_NPCSIDE1: GUILabel;
  LBL_NPCSIDE3: GUILabel;
  LBL_PLRNAME: GUILabel;
  LBL_NPCNAME: GUILabel;
  LBL_PLRTOTAL: GUILabel;
  LBL_NPCTOTAL: GUILabel;
  LBL_PLRSCORE0: GUILabel;
  LBL_PLRSCORE1: GUILabel;
  LBL_PLRSCORE2: GUILabel;
  LBL_NPCSCORE2: GUILabel;
  LBL_NPCSCORE1: GUILabel;
  LBL_NPCSCORE0: GUILabel;
  LBL_PLRTURN: GUILabel;
  LBL_NPCTURN: GUILabel;
  BTN_XTEXT: GUIButton;
  BTN_YTEXT: GUIButton;
  BTN_FLIP0: GUIButton;
  LBL_FLIPLEGEND: GUILabel;
  LBL_FLIPICON: GUILabel;
  BTN_FLIP1: GUIButton;
  BTN_FLIP2: GUIButton;
  BTN_FLIP3: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'pazaakgame';
    this.background = '1600x1200pazaak';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      /**
       * Flip hand cards
       */
      this.BTN_FLIP0.addEventListener('click', () => {
        if(this.noClicks() || GameState.PazaakManager.Tables[0].handCardPlayed){
          return;
        }
        this.flipHandCard(0, 0);
      });

      this.BTN_FLIP1.addEventListener('click', () => {
        if(this.noClicks() || GameState.PazaakManager.Tables[0].handCardPlayed){
          return;
        }
        this.flipHandCard(0, 1);
      });

      this.BTN_FLIP2.addEventListener('click', () => {
        if(this.noClicks() || GameState.PazaakManager.Tables[0].handCardPlayed){
          return;
        }
        this.flipHandCard(0, 2);
      });

      this.BTN_FLIP3.addEventListener('click', () => {
        if(this.noClicks() || GameState.PazaakManager.Tables[0].handCardPlayed){
          return;
        }
        this.flipHandCard(0, 3);
      });

      /**
       * Play hand cards
       */
      this.BTN_PLRSIDE0.swapBorderAndHighlightOnHover = false;
      this.BTN_PLRSIDE0.addEventListener('click', () => {
        if(this.noClicks() || GameState.PazaakManager.Tables[0].handCardPlayed){
          return;
        }
        this.playHandCard(0, 0);
      });

      this.BTN_PLRSIDE1.swapBorderAndHighlightOnHover = false;
      this.BTN_PLRSIDE1.addEventListener('click', () => {
        if(this.noClicks() || GameState.PazaakManager.Tables[0].handCardPlayed){
          return;
        }
        this.playHandCard(0, 1);
      }); 

      this.BTN_PLRSIDE2.swapBorderAndHighlightOnHover = false;
      this.BTN_PLRSIDE2.addEventListener('click', () => {
        if(this.noClicks() || GameState.PazaakManager.Tables[0].handCardPlayed){
          return;
        }
        this.playHandCard(0, 2);
      });

      this.BTN_PLRSIDE3.swapBorderAndHighlightOnHover = false;
      this.BTN_PLRSIDE3.addEventListener('click', () => {
        if(this.noClicks() || GameState.PazaakManager.Tables[0].handCardPlayed){
          return;
        }
        this.playHandCard(0, 3);
      });

      this.BTN_NPCSIDE0.swapBorderAndHighlightOnHover = false;
      this.BTN_NPCSIDE1.swapBorderAndHighlightOnHover = false;
      this.BTN_NPCSIDE2.swapBorderAndHighlightOnHover = false;
      this.BTN_NPCSIDE3.swapBorderAndHighlightOnHover = false;
      
      /**
       * End turn (Continue) and Stand
       */
      this.getEndTurnButton()?.addEventListener('click', () => {
        if(this.noClicks()){
          return;
        }
        // Tutorial: warn if tutorial + total > 15.
        const total = GameState.PazaakManager.Tables[PazaakTurnMode.PLAYER].points;
        if(PazaakTutorial.enabled && total > 15){
          GameState.PazaakManager.queueTutorialHelp(PazaakTutorial.beginContinueHighWarn());
          return;
        }
        GameState.PazaakManager.AddEndTurnAction(PazaakTurnMode.PLAYER);
      });

      this.getStandButton()?.addEventListener('click', () => {
        if(sharedPazaak()?.leave()){
          return;
        }
        if(this.noClicks()){
          return;
        }
        // Tutorial: warn if tutorial + total < 14.
        const total = GameState.PazaakManager.Tables[PazaakTurnMode.PLAYER].points;
        if(PazaakTutorial.enabled && total < 14){
          GameState.PazaakManager.queueTutorialHelp(PazaakTutorial.beginStandLowWarn());
          return;
        }
        GameState.PazaakManager.AddStandAction(PazaakTurnMode.PLAYER);
      });

      resolve();
    });
  }

  /** Texture for the opponent's face-down hand cards. */
  get cardBackTexture(): string {
    return GameState.PazaakManager.Config.textures[0]?.file ?? 'lbl_cardback';
  }

  /** X ends the turn and Y stands, in both games. */
  getEndTurnButton(): GUIButton | undefined {
    return this.BTN_XTEXT;
  }

  getStandButton(): GUIButton | undefined {
    return this.BTN_YTEXT;
  }

  /**
   * Ask to forfeit; confirming ends the match as a loss of the wager.
   */
  confirmForfeit(){
    if(sharedPazaak()?.leave()){
      return;
    }
    GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_click');
    const forfeit = () => { GameState.PazaakManager.AddForfeitAction(); };
    const question = sharedPazaak()?.quitQuestion();
    if(question){
      GameState.MenuManager.InGameConfirm.showConfirmString(question, forfeit, () => {});
      return;
    }
    GameState.MenuManager.InGameConfirm.showConfirmDialog(TLK_FORFEIT_PAZAAK_CONFIRM, forfeit, () => {});
  }

  /**
   * Whether the hand card can be flipped between + and -.
   */
  isFlippableHandCard(cardId: number): boolean {
    return isFlippablePazaakCard(cardId, false);
  }

  /**
   * Flip a hand card
   * @param tableIndex - The index of the table
   * @param cardIndex - The index of the card
   */
  flipHandCard(tableIndex: number, cardIndex: number){
    const flipped = GameState.PazaakManager.Tables[tableIndex].flipCards.get(cardIndex);
    GameState.PazaakManager.Tables[tableIndex].flipCards.set(cardIndex, !flipped);
  }

  /**
   * Play a hand card
   * @param tableIndex - The index of the table
   * @param cardIndex - The index of the card
   */
  playHandCard(tableIndex: number, cardIndex: number){
    // A slot whose card was played in an earlier set is empty: nothing to play.
    const handCard = GameState.PazaakManager.Tables[tableIndex].handCards.get(cardIndex);
    if(handCard == undefined || handCard == PazaakCards.INVALID){
      return;
    }
    const flipped = GameState.PazaakManager.Tables[tableIndex].flipCards.get(cardIndex);
    // Tutorial: warn if tutorial + total < 13.
    if(tableIndex === PazaakTurnMode.PLAYER && PazaakTutorial.enabled){
      const total = GameState.PazaakManager.Tables[tableIndex].points;
      if(total < 13){
        GameState.PazaakManager.queueTutorialHelp(
          PazaakTutorial.beginPlaySideLowWarn(cardIndex)
        );
        return;
      }
    }
    GameState.PazaakManager.AddPlayHandCardAction(tableIndex, cardIndex, flipped);
  }

  getTableCardButton(tableIndex: number, cardIndex: number){
    if(tableIndex == PazaakTurnMode.PLAYER){
      return this.getControlByName(`BTN_PLR${cardIndex}`);
    }else{
      return this.getControlByName(`BTN_NPC${cardIndex}`);
    }
  }

  /**
   * Get the card label for a table
   * @param tableIndex - The index of the table
   * @param cardIndex - The index of the card
   * @returns The card label
   */
  getTableCardLabel(tableIndex: number, cardIndex: number){
    if(tableIndex == PazaakTurnMode.PLAYER){
      return this.getControlByName(`LBL_PLR${cardIndex}`);
    }else{
      return this.getControlByName(`LBL_NPC${cardIndex}`);
    }
  }

  getHandCardButton(tableIndex: number, cardIndex: number){
    if(tableIndex == PazaakTurnMode.PLAYER){
      return this.getControlByName(`BTN_PLRSIDE${cardIndex}`);
    }else{
      return this.getControlByName(`BTN_NPCSIDE${cardIndex}`);
    }
  }

  getHandCardLabel(tableIndex: number, cardIndex: number){
    if(tableIndex == PazaakTurnMode.PLAYER){
      return this.getControlByName(`LBL_PLRSIDE${cardIndex}`);
    }else{
      return this.getControlByName(`LBL_NPCSIDE${cardIndex}`);
    }
  }

  getHandCardFlipButton(tableIndex: number, cardIndex: number){
    if(tableIndex == PazaakTurnMode.PLAYER){
      return this.getControlByName(`BTN_FLIP${cardIndex}`);
    }else{
      return undefined;
    }
  }

  /**
   * Set the turn indicator
   * @param turn - The turn number
   */
  setTurnIndicator(turn: number){
    if(turn == 0){
      this.LBL_PLRTURN.show();
      this.LBL_NPCTURN.hide();
    }else{
      this.LBL_PLRTURN.hide();
      this.LBL_NPCTURN.show();
    }
  }

  /**
   * Set the win counter for a table
   * @param tableIndex - The index of the table
   * @param winCount - The number of wins
   * @param score - The score of the table
   */
  setTableWinCounter(tableIndex: number, winCount: number, score: number = 0){
    if(tableIndex == PazaakTurnMode.PLAYER){
      this.LBL_PLRTOTAL.setText(score.toString());
      for(let i = 0; i < 3; i++){
        this.setFillIfChanged(this.getControlByName(`LBL_PLRSCORE${i}`), i >= winCount ? 'lbl_winmark01' : 'lbl_winmark02');
      }
    }else{
      this.LBL_NPCTOTAL.setText(score.toString());
      for(let i = 0; i < 3; i++){
        this.setFillIfChanged(this.getControlByName(`LBL_NPCSCORE${i}`), i >= winCount ? 'lbl_winmark01' : 'lbl_winmark02');
      }
    }
  }

  /**
   * Check if the player can click
   * @returns True if the player can click, false otherwise
   */
  noClicks(){
    return (
      !!sharedPazaak()?.isBusy() ||
      GameState.PazaakManager.Actions.length > 0 || 
      GameState.PazaakManager.TurnMode != PazaakTurnMode.PLAYER
    );
  }

  open(){
    super.open();
    if(sharedPazaak()?.isShown()){
      return;
    }
    GameState.PazaakManager.BeginGame();
    // Show the one-time game start tutorial help.
    PazaakTutorial.setEnabled(!!GameState.PazaakManager.ShowTutorial);
    GameState.PazaakManager.queueTutorialHelp(PazaakTutorial.beginGameIfNeeded());
  }

  /**
   * Update the menu
   * @param delta - The delta time
   */
  update(delta: number){
    super.update(delta);
    if(!GameState.MenuManager.InGameConfirm.isVisible() && !sharedPazaak()?.isShown()){
      GameState.PazaakManager.ProcessActionQueue(delta);
    }
    this.rebuild();
  }

  /**
   * Card value labels sit on top of their card buttons, which come earlier in
   * the layout but would otherwise draw over the text. Draw the text at the
   * label's own layer so the value stays readable on the card.
   */
  setCardLabelText(label: GUIControl, text: string){
    if(!label){
      return;
    }
    label.setText(text, label.id);
  }

  /**
   * Rebuild the menu
   */
  rebuild(){
    this.setTurnIndicator(GameState.PazaakManager.TurnMode);

    const names = sharedPazaak()?.names();
    // Keep the layout's own text when the player has no name to show.
    const playerName = names?.[0] || GameState.PartyManager.Player?.getName?.() || GameState.PartyManager.Player?.name;
    if(playerName){
      this.LBL_PLRNAME?.setText(playerName);
    }
    const opponent = GameState.PazaakManager.Opponent;
    this.LBL_NPCNAME?.setText(names?.[1] ?? (opponent ? (opponent.getName() || '') : ''));

    this.updateTurnButton(this.getEndTurnButton(), GameState.PazaakManager.TurnState == PazaakTurnState.END_TURN);
    this.updateTurnButton(this.getStandButton(), GameState.PazaakManager.TurnState == PazaakTurnState.STAND);

    this.showWatching(!!sharedPazaak()?.isWatching());

    // The flip legend only shows while the hand holds a card that can flip.
    let hasFlippable = false;
    const playerTable = GameState.PazaakManager.Tables[PazaakTurnMode.PLAYER];
    for(let j = 0; j < PazaakHandSlots.MAX_SLOTS; j++){
      const cardId = playerTable.handCards.get(j);
      if(cardId != undefined && cardId >= 0 && this.isFlippableHandCard(cardId)){
        hasFlippable = true;
      }
    }
    this.setControlShown(this.LBL_FLIPICON, hasFlippable);
    this.setControlShown(this.LBL_FLIPLEGEND, hasFlippable);

    for(let i = 0; i < 2; i++){
      const table = GameState.PazaakManager.Tables[i];

      this.setTableWinCounter(i, table.winCount, table.points);

      /**
       * Update table card area
       */
      for(let j = 0; j < PazaakTableSlots.MAX_SLOTS; j++){
        const slot = table.cardArea.get(j);
        const tableCardButton = this.getTableCardButton(i, j);
        const tableCardLabel = this.getTableCardLabel(i, j);
        if(slot == undefined){
          tableCardButton.hide();
          tableCardLabel.hide();
          continue;
        };

        tableCardButton.show();
        tableCardButton.setFillTextureName(slot.textures[!slot.flipped ? 0 : 1]);

        tableCardLabel.show();
        this.setCardLabelText(tableCardLabel, slot.modifierLabel);
      }

      /**
       * Update player hand cards
       */
      for(let j = 0; j < PazaakHandSlots.MAX_SLOTS; j++){
        const slot = table.handCards.get(j);
        const handCardButton = this.getHandCardButton(i, j);
        const handCardLabel = this.getHandCardLabel(i, j);
        const handCardFlipButton = this.getHandCardFlipButton(i, j);
        const flipped = table.flipCards.get(j);
        const swapped = table.swapValueCards.get(j);
        if(slot == undefined || slot == -1){
          handCardButton.hide();
          handCardLabel.hide();
          if(handCardFlipButton){
            handCardFlipButton.hide();
          }
          continue;
        }

        const card = GameState.PazaakManager.Config.data.sideDeckCards[slot];

        if(i == PazaakTurnMode.PLAYER){
          handCardButton.setFillTextureName(card.textures[!flipped ? 0 : 1], false);
          handCardLabel.show();
          // Plus/minus cards read +N or -N depending on which way they are flipped.
          this.setCardLabelText(handCardLabel, GameState.PazaakManager.getHandCardLabelText(slot, !!flipped, !!swapped));
          handCardButton.disableSelection = this.noClicks() || table.handCardPlayed;
        }else{
          handCardButton.setFillTextureName(this.cardBackTexture, false);
          handCardLabel.hide();
          handCardLabel.setText('');
          handCardButton.disableSelection = true;
        }
        handCardButton.show();
        
        if(handCardFlipButton){
          if(this.isFlippableHandCard(slot)){
            handCardFlipButton.show();
            handCardFlipButton.disableSelection = this.noClicks() || table.handCardPlayed;
          }else{
            handCardFlipButton.hide();
          }
        }
      }
    }

  }
  

  /** X ends the turn, Y stands. */
  triggerControllerXPress() {
    this.BTN_XTEXT?.click();
  }

  triggerControllerYPress() {
    this.BTN_YTEXT?.click();
  }

  /** B, Back and Escape offer to forfeit the match. */
  triggerControllerBPress() {
    this.confirmForfeit();
  }

  /**
   * Pulse the button whose action the player just took, red on their own turn.
   */
  updateTurnButton(button: GUIButton | undefined, pulsing: boolean){
    if(!button){ return; }
    button.pulsing = pulsing;
    button.disableSelection = this.noClicks();
    const palette = guiTextPalette();
    if(pulsing && GameState.PazaakManager.TurnMode == PazaakTurnMode.PLAYER){
      button.defaultColor.setRGB(1, 0, 0);
      button.defaultHighlightColor.setRGB(1, 0, 0);
    }else if(pulsing){
      button.defaultColor.setRGB(...rgbArgs(palette.standard));
      button.defaultHighlightColor.setRGB(...rgbArgs(palette.standard));
    }else{
      button.defaultColor.setRGB(...rgbArgs(palette.standard));
      button.defaultHighlightColor.setRGB(...rgbArgs(palette === K1_TEXT_PALETTE ? { r: 1, g: 1, b: 0 } : palette.highlight));
    }
  }

  /** Swap a fill texture only when it differs, so rebuild() can run every frame. */
  setFillIfChanged(control: GUIControl | undefined, texture: string){
    if(control && control.getFillTextureName() !== texture){
      control.setFillTextureName(texture);
    }
  }

  /** The stand button's own text, while someone who only watches is offered to leave there. */
  private standText?: string;

  /** Only in multiplayer. */
  private showWatching(isWatching: boolean){
    const button = this.getStandButton();
    if(!button || (!isWatching && this.standText === undefined)){
      return;
    }
    if(isWatching){
      button.disableSelection = false;
    }
    if(isWatching === (this.standText !== undefined)){
      return;
    }
    if(isWatching){
      this.standText = button.text.text;
      button.setText('Leave');
    }else{
      button.setText(this.standText ?? '');
      this.standText = undefined;
    }
    this.setControlShown(this.getEndTurnButton(), !isWatching);
  }

  setControlShown(control: GUILabel | GUIButton | undefined, shown: boolean){
    if(!control){ return; }
    shown ? control.show() : control.hide();
  }


  /** Pad button symbols drawn on this menu's controls. */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    this.addPadGlyph(glyphs, 'x', this.BTN_XTEXT);
    this.addPadGlyph(glyphs, 'y', this.BTN_YTEXT);
    const forfeit = (this as any).BTN_FORFEITGAME as GUIButton | undefined;
    if(forfeit) this.addPadGlyph(glyphs, 'b', forfeit);
    return glyphs;
  }

}
