import type { GUILabel, GUIButton } from "@engine/gui";
import { MenuPazaakGame as K1_MenuPazaakGame } from "@engine/games/kotor/menu/MenuPazaakGame";
import { GameState } from "@engine/runtime/GameState";
import { PazaakTurnMode } from "@core/enums/minigames/PazaakTurnMode";
import { PazaakHandSlots } from "@core/enums/minigames/PazaakHandSlots";
import { PazaakTutorial } from "@engine/minigames/pazaak-tutorial";
import { PazaakCards } from "@core/enums/minigames/PazaakCards";
import { isFlippablePazaakCard, pazaakTurnButtons } from "@engine/minigames/pazaak-rules";

/** Turn lights: the side whose turn it is is lit. */
const TEX_TURN_ON = 'pz_playerliteon';
const TEX_TURN_OFF = 'pz_playerliteoff';
/** Set win marks. */
const TEX_ROUND_WON = 'pz_rounds_on';

/**
 * MenuPazaakGame class (TSL).
 *
 * Restores K1 FLIP/play/stand wiring (skipInit must be false), then adds
 * the CHANGE buttons for the ±1/±2 card and the FORFEIT button.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuPazaakGame.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuPazaakGame extends K1_MenuPazaakGame {

  declare LBL_NPCSIDEDECK: GUILabel;
  declare LBL_PLRSIDEDECK: GUILabel;
  declare BTN_NPC0: GUIButton;
  declare BTN_NPC3: GUIButton;
  declare BTN_NPC6: GUIButton;
  declare BTN_PLR0: GUIButton;
  declare BTN_PLR3: GUIButton;
  declare BTN_PLR6: GUIButton;
  declare BTN_PLR7: GUIButton;
  declare BTN_PLR4: GUIButton;
  declare BTN_PLR1: GUIButton;
  declare BTN_NPC7: GUIButton;
  declare BTN_NPC4: GUIButton;
  declare BTN_NPC1: GUIButton;
  declare BTN_PLR5: GUIButton;
  declare BTN_PLR2: GUIButton;
  declare BTN_PLR8: GUIButton;
  declare BTN_NPC8: GUIButton;
  declare BTN_NPC5: GUIButton;
  declare BTN_NPC2: GUIButton;
  declare BTN_NPCSIDE2: GUIButton;
  declare BTN_NPCSIDE0: GUIButton;
  declare BTN_PLRSIDE2: GUIButton;
  declare BTN_PLRSIDE0: GUIButton;
  declare BTN_NPCSIDE3: GUIButton;
  declare BTN_NPCSIDE1: GUIButton;
  declare BTN_PLRSIDE3: GUIButton;
  declare BTN_PLRSIDE1: GUIButton;
  declare LBL_NPC0: GUILabel;
  declare LBL_NPC3: GUILabel;
  declare LBL_NPC6: GUILabel;
  declare LBL_PLR0: GUILabel;
  declare LBL_PLR3: GUILabel;
  declare LBL_PLR6: GUILabel;
  declare LBL_NPC1: GUILabel;
  declare LBL_NPC4: GUILabel;
  declare LBL_NPC7: GUILabel;
  declare LBL_PLR1: GUILabel;
  declare LBL_PLR4: GUILabel;
  declare LBL_PLR7: GUILabel;
  declare LBL_NPC2: GUILabel;
  declare LBL_NPC8: GUILabel;
  declare LBL_NPC5: GUILabel;
  declare LBL_PLR2: GUILabel;
  declare LBL_PLR5: GUILabel;
  declare LBL_PLR8: GUILabel;
  declare LBL_PLRSIDE0: GUILabel;
  declare LBL_PLRSIDE2: GUILabel;
  declare LBL_NPCSIDE0: GUILabel;
  declare LBL_NPCSIDE2: GUILabel;
  declare LBL_PLRSIDE1: GUILabel;
  declare LBL_PLRSIDE3: GUILabel;
  declare LBL_NPCSIDE1: GUILabel;
  declare LBL_NPCSIDE3: GUILabel;
  declare LBL_PLRNAME: GUILabel;
  declare LBL_NPCNAME: GUILabel;
  declare LBL_PLRTOTAL: GUILabel;
  declare LBL_NPCTOTAL: GUILabel;
  declare LBL_PLRSCORE0: GUILabel;
  declare LBL_PLRSCORE1: GUILabel;
  declare LBL_PLRSCORE2: GUILabel;
  declare LBL_NPCSCORE2: GUILabel;
  declare LBL_NPCSCORE1: GUILabel;
  declare LBL_NPCSCORE0: GUILabel;
  declare LBL_PLRTURN: GUILabel;
  declare LBL_NPCTURN: GUILabel;
  declare BTN_XTEXT: GUIButton;
  declare BTN_YTEXT: GUIButton;
  declare BTN_FLIP0: GUIButton;
  declare BTN_CHANGE0: GUIButton;
  declare BTN_CHANGE1: GUIButton;
  declare BTN_CHANGE2: GUIButton;
  declare BTN_CHANGE3: GUIButton;
  declare LBL_FLIPLEGEND: GUILabel;
  declare LBL_CHANGELEGEND: GUILabel;
  declare LBL_FLIPICON: GUILabel;
  declare LBL_CHANGEICON: GUILabel;
  declare BTN_FLIP1: GUIButton;
  declare BTN_FLIP2: GUIButton;
  declare BTN_FLIP3: GUIButton;
  declare BTN_FORFEITGAME: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'pazaakgame_p';
    this.background = 'blackfill';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    // Must run K1 listeners (FLIP / play / stand); previous skipInit=true left TSL unwired.
    await super.menuControlInitializer(false);
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      for(let i = 0; i < PazaakHandSlots.MAX_SLOTS; i++){
        const btn = this.getHandCardChangeButton(i);
        if(!btn){ continue; }
        const handIndex = i;
        btn.addEventListener('click', () => {
          if(this.noClicks() || GameState.PazaakManager.Tables[0].handCardPlayed){
            return;
          }
          this.changeHandCard(PazaakTurnMode.PLAYER, handIndex);
        });
      }

      this.BTN_FORFEITGAME?.addEventListener('click', () => {
        this.confirmForfeit();
      });

      // Remember the layout's unlit win mark so it can be restored each match.
      this.roundOffTexture = this.LBL_PLRSCORE0?.getFillTextureName?.() || this.roundOffTexture;

      resolve();
    });
  }

  roundOffTexture = 'pz_rounds_off';

  /** TSL: X is Stand and Y is Continue (end turn). */
  getEndTurnButton(): GUIButton | undefined {
    return this[pazaakTurnButtons(true).endTurn];
  }

  getStandButton(): GUIButton | undefined {
    return this[pazaakTurnButtons(true).stand];
  }

  /** Plus/minus cards, the Tie Breaker and the ±1/±2 card can all flip. */
  isFlippableHandCard(cardId: number): boolean {
    return isFlippablePazaakCard(cardId, true);
  }

  /** Both turn lights stay visible; the active side's is lit. */
  setTurnIndicator(turn: number){
    this.LBL_PLRTURN?.show();
    this.LBL_NPCTURN?.show();
    this.setFillIfChanged(this.LBL_PLRTURN, turn == PazaakTurnMode.PLAYER ? TEX_TURN_ON : TEX_TURN_OFF);
    this.setFillIfChanged(this.LBL_NPCTURN, turn == PazaakTurnMode.PLAYER ? TEX_TURN_OFF : TEX_TURN_ON);
  }

  setTableWinCounter(tableIndex: number, winCount: number, score: number = 0){
    const prefix = tableIndex == PazaakTurnMode.PLAYER ? 'PLR' : 'NPC';
    (tableIndex == PazaakTurnMode.PLAYER ? this.LBL_PLRTOTAL : this.LBL_NPCTOTAL)?.setText(score.toString());
    for(let i = 0; i < 3; i++){
      this.setFillIfChanged(this.getControlByName(`LBL_${prefix}SCORE${i}`), i >= winCount ? this.roundOffTexture : TEX_ROUND_WON);
    }
  }

  /**
   * Toggle the ±1/±2 card between magnitude 1 and 2.
   */
  changeHandCard(tableIndex: number, cardIndex: number){
    const swapped = GameState.PazaakManager.Tables[tableIndex].swapValueCards.get(cardIndex);
    GameState.PazaakManager.Tables[tableIndex].swapValueCards.set(cardIndex, !swapped);
  }

  getHandCardChangeButton(cardIndex: number){
    return this.getControlByName(`BTN_CHANGE${cardIndex}`) as GUIButton | undefined;
  }

  playHandCard(tableIndex: number, cardIndex: number){
    const table = GameState.PazaakManager.Tables[tableIndex];
    const flipped = !!table.flipCards.get(cardIndex);
    const swapped = !!table.swapValueCards.get(cardIndex);
    // Tutorial: warn if tutorial + total < 13.
    if(tableIndex === PazaakTurnMode.PLAYER && PazaakTutorial.enabled){
      if(table.points < 13){
        GameState.PazaakManager.queueTutorialHelp(
          PazaakTutorial.beginPlaySideLowWarn(cardIndex)
        );
        return;
      }
    }
    GameState.PazaakManager.AddPlayHandCardAction(tableIndex, cardIndex, flipped, swapped);
  }

  rebuild(){
    super.rebuild();

    // The change legend only shows while the hand holds the ±1/±2 card.
    let hasChangeCard = false;

    for(let j = 0; j < PazaakHandSlots.MAX_SLOTS; j++){
      const table = GameState.PazaakManager.Tables[PazaakTurnMode.PLAYER];
      const slot = table.handCards.get(j);
      const changeBtn = this.getHandCardChangeButton(j);
      const handCardLabel = this.getHandCardLabel(PazaakTurnMode.PLAYER, j);
      if(slot == undefined || slot == -1){
        changeBtn?.hide();
        continue;
      }
      if(slot === PazaakCards.PLUS_MINUS_1_OR_2){
        hasChangeCard = true;
      }
      const card = GameState.PazaakManager.Config.data.sideDeckCards[slot];
      const flipped = !!table.flipCards.get(j);
      const swapped = !!table.swapValueCards.get(j);
      if(handCardLabel){
        handCardLabel.setText(
          GameState.PazaakManager.getHandCardLabelText(slot, flipped, swapped)
        );
      }
      if(changeBtn){
        // Only the ±1/±2 card (negateModifier in config) can CHANGE.
        if(slot === PazaakCards.PLUS_MINUS_1_OR_2){
          changeBtn.show();
          changeBtn.disableSelection = this.noClicks() || table.handCardPlayed;
        }else{
          changeBtn.hide();
        }
      }
    }
    this.setControlShown(this.LBL_CHANGEICON, hasChangeCard);
    this.setControlShown(this.LBL_CHANGELEGEND, hasChangeCard);
  }

  hide(): void {
    super.hide();
  }

}
