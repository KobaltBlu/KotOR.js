import type { PadControlGlyph } from "@engine/gui/GameMenu";
import { PazaakCards } from "@core/enums/minigames/PazaakCards";
import { PazaakSideDeckSlots } from "@core/enums/minigames/PazaakSideDeckSlots";
import { PazaakTutorial } from "@engine/minigames/PazaakTutorial";
import { sharedPazaak } from "@engine/multiplayer/multiplayerRole";
import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUIControl } from "@engine/gui";
import type { GUILabel, GUIButton } from "@engine/gui";

const MSG_CONFIRM_SIDE_DECK = 32322;
const TLK_QUIT_PAZAAK_CONFIRM = 42424;
const MSG_YOU_WIN = 32334;
const MSG_TIED = 32338;
const MSG_YOU_LOSE = 32335;

/**
 * MenuPazaakSetup class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuPazaakSetup.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuPazaakSetup extends GameMenu {

  LBL_TITLE: GUILabel;
  BTN_AVAIL00: GUIButton;
  BTN_AVAIL01: GUIButton;
  BTN_AVAIL02: GUIButton;
  BTN_AVAIL03: GUIButton;
  BTN_AVAIL04: GUIButton;
  BTN_AVAIL05: GUIButton;
  BTN_AVAIL15: GUIButton;
  BTN_AVAIL14: GUIButton;
  BTN_AVAIL13: GUIButton;
  BTN_AVAIL12: GUIButton;
  BTN_AVAIL11: GUIButton;
  BTN_AVAIL10: GUIButton;
  BTN_AVAIL24: GUIButton;
  BTN_AVAIL23: GUIButton;
  BTN_AVAIL25: GUIButton;
  BTN_AVAIL22: GUIButton;
  BTN_AVAIL21: GUIButton;
  BTN_AVAIL20: GUIButton;
  BTN_CHOSEN8: GUIButton;
  BTN_CHOSEN6: GUIButton;
  BTN_CHOSEN4: GUIButton;
  BTN_CHOSEN2: GUIButton;
  BTN_CHOSEN9: GUIButton;
  BTN_CHOSEN0: GUIButton;
  BTN_CHOSEN7: GUIButton;
  BTN_CHOSEN5: GUIButton;
  BTN_CHOSEN3: GUIButton;
  BTN_CHOSEN1: GUIButton;
  LBL_AVAIL00: GUILabel;
  LBL_AVAIL01: GUILabel;
  LBL_AVAIL02: GUILabel;
  LBL_AVAIL03: GUILabel;
  LBL_AVAIL04: GUILabel;
  LBL_AVAIL05: GUILabel;
  LBL_AVAIL10: GUILabel;
  LBL_AVAIL11: GUILabel;
  LBL_AVAIL12: GUILabel;
  LBL_AVAIL13: GUILabel;
  LBL_AVAIL14: GUILabel;
  LBL_AVAIL15: GUILabel;
  LBL_AVAIL20: GUILabel;
  LBL_AVAIL21: GUILabel;
  LBL_AVAIL22: GUILabel;
  LBL_AVAIL23: GUILabel;
  LBL_AVAIL24: GUILabel;
  LBL_AVAIL25: GUILabel;
  LBL_CHOSEN0: GUILabel;
  LBL_CHOSEN2: GUILabel;
  LBL_CHOSEN4: GUILabel;
  LBL_CHOSEN6: GUILabel;
  LBL_CHOSEN8: GUILabel;
  LBL_CHOSEN1: GUILabel;
  LBL_CHOSEN3: GUILabel;
  LBL_CHOSEN5: GUILabel;
  LBL_CHOSEN7: GUILabel;
  LBL_CHOSEN9: GUILabel;
  LBL_AVAILNUM05: GUILabel;
  LBL_AVAILNUM15: GUILabel;
  LBL_AVAILNUM25: GUILabel;
  LBL_AVAILNUM24: GUILabel;
  LBL_AVAILNUM14: GUILabel;
  LBL_AVAILNUM04: GUILabel;
  LBL_AVAILNUM03: GUILabel;
  LBL_AVAILNUM13: GUILabel;
  LBL_AVAILNUM23: GUILabel;
  LBL_AVAILNUM22: GUILabel;
  LBL_AVAILNUM12: GUILabel;
  LBL_AVAILNUM02: GUILabel;
  LBL_AVAILNUM01: GUILabel;
  LBL_AVAILNUM11: GUILabel;
  LBL_AVAILNUM21: GUILabel;
  LBL_AVAILNUM20: GUILabel;
  LBL_AVAILNUM10: GUILabel;
  LBL_AVAILNUM00: GUILabel;
  LBL_RTEXT: GUILabel;
  LBL_LTEXT: GUILabel;
  BTN_YTEXT: GUIButton;
  BTN_ATEXT: GUIButton;

  selectedCard: PazaakCards = PazaakCards.INVALID;
  selectedSideCard: PazaakSideDeckSlots = PazaakSideDeckSlots.INVALID;

  knownCards: Map<number, boolean> = new Map();

  /** Face-down card art for empty side deck slots, from the game's pazaak config. */
  get cardBackTexture(): string {
    return GameState.PazaakManager.Config.textures[0]?.file ?? 'lbl_cardback';
  }

  constructor(){
    super();
    this.gui_resref = 'pazaaksetup';
    this.background = '1600x1200pazaak';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      /**
       * Begin the game
       */
      this.BTN_ATEXT.addEventListener('click', () => {
        // The match can only start with all ten side deck slots filled, and
        // the player confirms the side deck first.
        if(!GameState.PazaakManager.IsSideDeckComplete()){
          return;
        }
        GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_click');
        GameState.MenuManager.InGameConfirm.showConfirmDialog(
          MSG_CONFIRM_SIDE_DECK,
          () => {
            this.close();
            if(sharedPazaak()?.ready()){
              return;
            }
            GameState.MenuManager.MenuPazaakGame.open();
          },
          () => {}
        );
      });

      /**
       * Add card to the side deck
       */
      // TSL's layout has no Y button.
      this.BTN_YTEXT?.addEventListener('click', () => {
        console.log('BTN_YTEXT');
      });
      this.BTN_YTEXT?.hide();

      /**
       * Available cards
       */
      for(let i = 0; i < PazaakCards.MAX_CARDS; i++){
        if(GameState.PazaakManager.Cards.get(i)){
          const button = this.getCardButton(i);
          if(!button){
            continue;
          }
          button.swapBorderAndHighlightOnHover = false;
          button.addEventListener('click', () => {
            // Loading a save replaces the cards.
            const card = GameState.PazaakManager.Cards.get(i);
            if(!card){
              return;
            }
            this.selectedCard = i;
            console.log(`PazaakSetup: Selected card ${i}, count: ${card.count}`);
            if(card.count <= 0){
              return;
            }
            for(let j = 0; j < PazaakSideDeckSlots.MAX_SLOTS; j++){
              const sideCard = GameState.PazaakManager.PlayerSideDeck.get(j);
              if(sideCard != PazaakCards.INVALID){
                continue;
              }
              GameState.PazaakManager.MoveCardToSideDeck(card.card, j);
              this.rebuild();
              break;
            }
          });
        }
      }

      /**
       * Side deck cards
       */
      for(let i = 0; i < PazaakSideDeckSlots.MAX_SLOTS; i++){
        const button = this.getSideCardButton(i);
        if(!button){
          continue;
        }
        button.swapBorderAndHighlightOnHover = false;
        button.addEventListener('click', () => {
          const card = GameState.PazaakManager.PlayerSideDeck.get(i);
          this.selectedSideCard = i;
          console.log(`PazaakSetup: Side card ${i} - ${card}`);
          if(card != PazaakCards.INVALID){
            GameState.PazaakManager.MoveSideDeckCardToMainDeck(i);
            this.rebuild();
          }
        });
      }

      resolve();
    });
  }

  open(){
    super.open();
    // MaxWager<=0 skips wager UI (tutorial / mute-credits games).
    if(GameState.PazaakManager.MaxWager > 0){
      GameState.MenuManager.MenuPazaakWager.open();
    }
    // Show the side deck setup tutorial help.
    PazaakTutorial.setEnabled(!!GameState.PazaakManager.ShowTutorial);
    GameState.PazaakManager.queueTutorialHelp(PazaakTutorial.beginSetup());
    this.knownCards.clear();
    for(let i = 0; i < PazaakCards.MAX_CARDS; i++){
      const card = GameState.PazaakManager.Cards.get(i);
      if(card && card.count > 0){
        this.knownCards.set(i, true);
      }else{
        this.knownCards.set(i, false);
      }
    }
    for(let i = 0; i < PazaakSideDeckSlots.MAX_SLOTS; i++){
      const card = GameState.PazaakManager.PlayerSideDeck.get(i);
      if(card !== undefined && card != PazaakCards.INVALID){
        this.knownCards.set(card, true);
      }
    }
    this.rebuild();
  }

  getCardButton(cardIndex: PazaakCards){
    const rowIndex = Math.floor(cardIndex / 6);
    const columnIndex = cardIndex % 6;
    const buttonTag = `BTN_AVAIL${rowIndex}${columnIndex}`;
    return (this as any)[buttonTag] as GUIButton;
  }

  getCardLabel(cardIndex: PazaakCards){
    const rowIndex = Math.floor(cardIndex / 6);
    const columnIndex = cardIndex % 6;
    const labelTag = `LBL_AVAIL${rowIndex}${columnIndex}`;
    return (this as any)[labelTag] as GUIControl;
  }

  getCardCountLabel(cardIndex: PazaakCards){
    const rowIndex = Math.floor(cardIndex / 6);
    const columnIndex = cardIndex % 6;
    const labelTag = `LBL_AVAILNUM${rowIndex}${columnIndex}`;
    return (this as any)[labelTag] as GUIControl;
  }

  getSideCardButton(cardIndex: PazaakCards){
    const buttonTag = `BTN_CHOSEN${cardIndex}`;
    return (this as any)[buttonTag] as GUIButton;
  }

  getSideCardLabel(cardIndex: PazaakCards){
    const labelTag = `LBL_CHOSEN${cardIndex}`;
    return (this as any)[labelTag] as GUIControl;
  }

  setCardCount(cardIndex: PazaakCards, count: number){
    const rowIndex = Math.floor(cardIndex / 6);
    const columnIndex = cardIndex % 6;
    const labelTag = `LBL_AVAILNUM${rowIndex}${columnIndex}`;
    const label = (this as any)[labelTag] as GUIControl;
    // K1's layout only has slots for its own cards; TSL-only cards have no count label.
    if(!label){
      return;
    }
    label.setText(count.toString());
  }

  rebuild(){
    if(this.BTN_ATEXT){
      this.BTN_ATEXT.disableSelection = !GameState.PazaakManager.IsSideDeckComplete();
    }
    for(let i = 0; i < PazaakCards.MAX_CARDS; i++){
      const card = GameState.PazaakManager.Cards.get(i);
      if(card){
        this.setCardCount(i, card.count);
      }

      const bCardAvailable = card.count > 0;
      const bCardKnown = this.knownCards.get(i);

      const button = this.getCardButton(i);
      if(button){
        button.swapBorderAndHighlightOnHover = false;
        button.disableSelection = !bCardAvailable;
        bCardAvailable || bCardKnown ? button.show() : button.hide();
      }
      const label = this.getCardCountLabel(i);
      if(label){
        bCardAvailable || bCardKnown ? label.show() : label.hide();
      }
      const label2 = this.getCardLabel(i);
      if(label2){
        bCardAvailable || bCardKnown ? label2.show() : label2.hide();
      }
    }

    for(let i = 0; i < PazaakSideDeckSlots.MAX_SLOTS; i++){
      const card = GameState.PazaakManager.PlayerSideDeck.get(i);
      const button = this.getSideCardButton(i);
      const label = this.getSideCardLabel(i);
      if(!button || !label){
        continue;
      }
      button.swapBorderAndHighlightOnHover = false;
      // Card art comes from the game's pazaak config: K1 and TSL name their
      // card textures differently (lbl_card* vs pcards_*_p).
      const cfg = typeof card === 'number' && card != PazaakCards.INVALID
        ? GameState.PazaakManager.Config.data.sideDeckCards[card]
        : undefined;
      if(cfg){
        button.setFillTextureName(cfg.textures[0], false);
        label.setText(cfg.modifierLabel);
      }else{
        label.setText('');
        button.setFillTextureName(this.cardBackTexture, false);
      }
    }
  }

  /** Last pad focus in each card area, so LB / RB return to it. */
  private padAvailableFocus: GUIControl | undefined;
  private padChosenFocus: GUIControl | undefined;

  private padArea(control: GUIControl | undefined): 'available' | 'chosen' | undefined {
    const name = control?.name || '';
    if(name.startsWith('BTN_AVAIL')) return 'available';
    if(name.startsWith('BTN_CHOSEN')) return 'chosen';
    return undefined;
  }

  /** Move pad focus into a card area, back to where it last was. */
  private focusPadArea(area: 'available' | 'chosen'){
    const current = this.getPadFocus();
    const currentArea = this.padArea(current);
    if(currentArea === area) return;
    if(currentArea === 'available') this.padAvailableFocus = current;
    if(currentArea === 'chosen') this.padChosenFocus = current;
    let target = area === 'available' ? this.padAvailableFocus : this.padChosenFocus;
    if(!target || !this.isPadFocusable(target)){
      target = this.getPadFocusables().find((c) => this.padArea(c) === area);
    }
    if(target){
      this.setPadFocus(target);
      GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
    }
  }

  /** LB: available cards. */
  triggerControllerBumperLPress() {
    this.focusPadArea('available');
  }

  /** RB: chosen side deck. */
  triggerControllerBumperRPress() {
    this.focusPadArea('chosen');
  }

  /** Y empties the side deck back into the available cards. */
  triggerControllerYPress() {
    let changed = false;
    for(let i = 0; i < PazaakSideDeckSlots.MAX_SLOTS; i++){
      if(GameState.PazaakManager.PlayerSideDeck.get(i) != PazaakCards.INVALID){
        GameState.PazaakManager.MoveSideDeckCardToMainDeck(i);
        changed = true;
      }
    }
    if(changed){
      GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_click');
      this.rebuild();
    }
  }

  /** Start begins the game. */
  triggerControllerStartPress() {
    this.BTN_ATEXT?.click();
  }

  /** B and Back ask to quit Pazaak. */
  triggerControllerBPress() {
    GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_click');
    GameState.MenuManager.InGameConfirm.showConfirmDialog(
      TLK_QUIT_PAZAAK_CONFIRM,
      () => { GameState.PazaakManager.CancelPazaak(); },
      () => {}
    );
  }


  /** Pad button symbols drawn on this menu's controls. */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    this.addPadGlyph(glyphs, 'start', this.BTN_ATEXT);
    return glyphs;
  }

}
