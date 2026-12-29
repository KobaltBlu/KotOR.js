import type { GUIListBox, GUILabel, GUIButton, GUIControl } from "@engine/gui";
import { MenuJournal as K1_MenuJournal } from "@engine/games/kotor/menu/MenuJournal";
import { GUIJournalItem } from "@engine/games/tsl/gui/GUIJournalItem";
import { GameState } from "@engine/runtime/GameState";
import type { JournalEntry } from "@engine/world/JournalEntry";
import { TSL_TEXT_PALETTE, type GUIRGB } from "@engine/gui/guiTextPalette";

enum JournalQuestMode {
  ACTIVE = 0,
  COMPLETED = 1,
}

const STRREF_ACTIVE_QUESTS_BY = 49145;
const STRREF_COMPLETED_QUESTS_BY = 49146;

/** Text colour of the sort button in use. */
const SORT_COLOR_SELECTED = { r: 1, g: 1, b: 0 };

/** TSL marks quests added or updated since the player last looked in orange. */
const NEW_QUEST_COLOUR: GUIRGB = { r: 0.95, g: 0.66, b: 0.3 };

enum JournalSort {
  RECIEVED = 0,
  NAME = 1,
  PRIORITY = 2,
  PLANET = 3,
}

/**
 * MenuJournal class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuJournal.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuJournal extends K1_MenuJournal {

  declare LB_ITEMS: GUIListBox;
  declare LBL_TITLE: GUILabel;
  declare LBL_ITEM_DESCRIPTION: GUIListBox;
  declare LBL_BAR1: GUILabel;
  declare LBL_BAR2: GUILabel;
  declare LBL_BAR3: GUILabel;
  declare LBL_BAR4: GUILabel;
  declare LBL_BAR5: GUILabel;
  declare BTN_SWAPTEXT: GUIButton;
  declare BTN_FILTER_TIME: GUIButton;
  declare BTN_FILTER_NAME: GUIButton;
  declare BTN_FILTER_PRIORITY: GUIButton;
  declare BTN_FILTER_PLANET: GUIButton;
  declare BTN_MESSAGES: GUIButton;
  declare BTN_EXIT: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'journal_p';
    this.background = 'blackfill';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {

      this.BTN_EXIT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
      this._button_b = this.BTN_EXIT;
      this._button_x = this.BTN_MESSAGES;

      this.BTN_MESSAGES.addEventListener('click', (e) => {
        e.stopPropagation();
        // It opens over the journal, which is there again when it closes.
        this.manager.MenuMessages.open();
      });

      this.LB_ITEMS.setProtoBuilder(GUIJournalItem);
      this.LB_ITEMS.onSelected = (item: JournalEntry, row: GUIControl) => {
        this.selected = item;
        this.leaveRow(row);
        if(!this.fillingList) this.noteSeen(item);
        this.UpdateSelected();
      };

      // The button names the list being shown; clicking it swaps to the other one.
      this.BTN_SWAPTEXT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.swapQuestList();
        this.updateList();
        this.UpdateLabels();
      });

      // The layout carries a priority button, but this game only sorts by
      // time, name and planet.
      this.BTN_FILTER_PRIORITY?.hide();

      for(const [sort, btn] of this.padSortOrder()){
        this.filterDefaultColors.set(btn, btn.text.color.clone());
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.sort = sort;
          this.updateList();
          this.UpdateLabels();
        });
      }

      resolve();
    });
  }

  private filterDefaultColors = new Map<GUIButton, { r: number, g: number, b: number }>();

  UpdateLabels(){
    this.BTN_SWAPTEXT.setText(GameState.TLKManager.GetStringById(
      this.mode === JournalQuestMode.ACTIVE ? STRREF_ACTIVE_QUESTS_BY : STRREF_COMPLETED_QUESTS_BY
    ).Value);
    for(const [sort, btn] of this.padSortOrder()){
      const c = sort === this.sort ? SORT_COLOR_SELECTED : (this.filterDefaultColors.get(btn) ?? SORT_COLOR_SELECTED);
      btn.setTextColor(c.r, c.g, c.b);
    }
  }

  protected newQuestColour(): GUIRGB {
    return NEW_QUEST_COLOUR;
  }

  private activeRow: GUIControl | undefined;

  /** A new quest's row goes back to the usual colours once the player moves off it. */
  private leaveRow(next: GUIControl | undefined){
    const left = this.activeRow;
    this.activeRow = next;
    if(!left || left === next || !(left.node as JournalEntry)?.isNew) return;
    const { selectBorder, highlight } = TSL_TEXT_PALETTE;
    left.setBorderColor(selectBorder.r, selectBorder.g, selectBorder.b);
    left.setHighlightColor(highlight.r, highlight.g, highlight.b);
  }

  /** The list coming up takes the sort of the one left. */
  protected swapQuestList(){
    const sort = this.sort;
    super.swapQuestList();
    this.sort = sort;
  }

  updateList(){
    // The rows are made again.
    this.activeRow = undefined;
    super.updateList();
  }


  /** Sort buttons in the order the d-pad steps through them. */
  protected padSortOrder(): [JournalSort, GUIButton][] {
    return [
      [JournalSort.RECIEVED, this.BTN_FILTER_TIME],
      [JournalSort.NAME, this.BTN_FILTER_NAME],
      [JournalSort.PLANET, this.BTN_FILTER_PLANET],
    ];
  }

  protected padSortControl(): GUIButton | undefined {
    return this.padSortOrder().find(([sort]) => sort === this.sort)?.[1];
  }

  protected stepPadSort(step: number) {
    const order = this.padSortOrder();
    const at = order.findIndex(([sort]) => sort === this.sort);
    this.padStepButtons(order.map(([, btn]) => btn), at, step);
  }

}
