import type { GUILabel, GUIButton, GUIControl } from "@engine/gui";
import { MenuStatusSummary as K1_MenuStatusSummary, type SummaryFit } from "@engine/games/kotor/menu/MenuStatusSummary";
import { StatusRow } from "@engine/rules/StatusSummary";

const TEXT_HEIGHT = 31;
/** The list of items received gets at least this width, and as many lines as it needs. */
const ITEMS_TEXT_WIDTH = 450;

/**
 * MenuStatusSummary class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuStatusSummary.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuStatusSummary extends K1_MenuStatusSummary {

  declare LBL_JOURNAL: GUILabel;
  declare LBL_CREDITS: GUILabel;
  declare LBL_XP: GUILabel;
  declare LBL_DARKSIDE: GUILabel;
  declare LBL_LIGHTSIDE: GUILabel;
  declare LBL_RECEIVED: GUILabel;
  declare LBL_LOST: GUILabel;
  declare LBL_CREDITS_DESC: GUILabel;
  declare LBL_JOURNAL_DESC: GUILabel;
  declare LBL_XP_DESC: GUILabel;
  declare LBL_DARKSIDE_DESC: GUILabel;
  declare LBL_LIGHTSIDE_DESC: GUILabel;
  declare LBL_RECEIVED_DESC: GUILabel;
  declare LBL_LOST_DESC: GUILabel;
  declare LBL_STEALTH_DESC: GUILabel;
  declare LBL_STEALTH: GUILabel;
  declare LBL_NETSHIFT_DESC: GUILabel;
  declare LBL_NETSHIFT: GUILabel;
  declare LBL_INFLUENCE_RECV_DESC: GUILabel;
  declare LBL_INFLUENCE_RECV: GUILabel;
  declare LBL_INFLUENCE_LOST_DESC: GUILabel;
  declare LBL_INFLUENCE_LOST: GUILabel;
  declare LBL_MAX_FP_GAINED_DESC: GUILabel;
  declare LBL_MAX_FP_GAINED: GUILabel;
  declare LBL_MAX_FP_LOST_DESC: GUILabel;
  declare LBL_MAX_FP_LOST: GUILabel;
  declare BTN_OK: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'statussummary_p';
    this.background = '';
    this.voidFill = false;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    if(skipInit) return;
    this.wireControls();
  }

  protected summaryFit(): SummaryFit {
    return { firstTop: 18, textWidth: 225, textWidthStep: 30, right: 30, buttonTop: 0, bottom: this.BTN_OK.extent.height + 20 };
  }

  protected fitText(row: StatusRow, desc: GUIControl, width: number): number {
    if(!desc.getText()) return width;
    // The narrowest the text goes without taking another line than the layout gives it.
    let narrow = desc.extent.width;
    const lines = this.lineCountAt(desc, narrow);
    while(narrow > 10 && this.lineCountAt(desc, narrow - 10) === lines) narrow -= 10;
    width = Math.max(width, narrow);
    if(row === StatusRow.ITEM_RECEIVED) return Math.max(width, ITEMS_TEXT_WIDTH);
    return super.fitText(row, desc, width);
  }

  protected rowTextHeight(row: StatusRow, desc: GUIControl): number {
    return row === StatusRow.ITEM_RECEIVED ? desc.getIdealHeight() : TEXT_HEIGHT;
  }

  protected rowPitch(row: StatusRow, textHeight: number): number {
    const pitch = super.rowPitch(row, textHeight);
    return row === StatusRow.ITEM_RECEIVED ? Math.max(pitch, textHeight) : pitch;
  }

}
