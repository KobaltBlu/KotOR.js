import { GameMenu } from "@engine/gui";
import type { GUILabel, GUIButton, GUIControl } from "@engine/gui";
import { STATUS_ROW_COUNT, StatusRow, type StatusSummaryRow } from "@engine/rules/StatusSummary";

/** Icon and description control names for each status row (null: not in this game's layout). */
const ROW_CONTROLS: ReadonlyArray<[string, string]> = [
  ['LBL_JOURNAL', 'LBL_JOURNAL_DESC'],
  ['LBL_CREDITS', 'LBL_CREDITS_DESC'],
  ['LBL_XP', 'LBL_XP_DESC'],
  ['LBL_STEALTH', 'LBL_STEALTH_DESC'],
  ['LBL_DARKSIDE', 'LBL_DARKSIDE_DESC'],
  ['LBL_LIGHTSIDE', 'LBL_LIGHTSIDE_DESC'],
  ['LBL_NETSHIFT', 'LBL_NETSHIFT_DESC'],
  ['LBL_RECEIVED', 'LBL_RECEIVED_DESC'],
  ['LBL_LOST', 'LBL_LOST_DESC'],
  ['LBL_INFLUENCE_RECV', 'LBL_INFLUENCE_RECV_DESC'],
  ['LBL_INFLUENCE_LOST', 'LBL_INFLUENCE_LOST_DESC'],
  ['LBL_MAX_FP_GAINED', 'LBL_MAX_FP_GAINED_DESC'],
  ['LBL_MAX_FP_LOST', 'LBL_MAX_FP_LOST_DESC'],
];

/** From the top of one row to the next. */
const ROW_PITCH = 37;
/** The text column stops widening here. */
const TEXT_WIDTH_LIMIT = 440;

/** How the panel is fitted around its rows. */
export interface SummaryFit {
  firstTop: number;
  textWidth: number;
  textWidthStep: number;
  /** Space right of the text column. */
  right: number;
  /** The OK button's top, from the end of the rows. */
  buttonTop: number;
  /** The panel's bottom, from the end of the rows. */
  bottom: number;
}

interface Extent { top: number; left: number; width: number; height: number; }

/**
 * MenuStatusSummary class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuStatusSummary.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuStatusSummary extends GameMenu {

  LBL_JOURNAL: GUILabel;
  LBL_CREDITS: GUILabel;
  LBL_XP: GUILabel;
  LBL_DARKSIDE: GUILabel;
  LBL_LIGHTSIDE: GUILabel;
  LBL_RECEIVED: GUILabel;
  LBL_LOST: GUILabel;
  LBL_CREDITS_DESC: GUILabel;
  LBL_JOURNAL_DESC: GUILabel;
  LBL_XP_DESC: GUILabel;
  LBL_DARKSIDE_DESC: GUILabel;
  LBL_LIGHTSIDE_DESC: GUILabel;
  LBL_RECEIVED_DESC: GUILabel;
  LBL_LOST_DESC: GUILabel;
  LBL_STEALTH_DESC: GUILabel;
  LBL_STEALTH: GUILabel;
  BTN_OK: GUIButton;

  /** Called once the player dismisses the panel. */
  onClosed: () => void;

  private layout: {
    button: Extent;
    rows: Array<{ icon: Extent; desc: Extent; descText: string } | undefined>;
  };

  constructor(){
    super();
    this.gui_resref = 'statussummary';
    this.background = '';
    this.voidFill = false;
    this.isOverlayGUI = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    this.wireControls();
  }

  /** Wire the panel (shared by both games' layouts). */
  protected wireControls(){
    const copy = (c: GUIControl): Extent => ({
      top: c.extent.top, left: c.extent.left, width: c.extent.width, height: c.extent.height,
    });
    this.layout = {
      button: copy(this.BTN_OK),
      rows: ROW_CONTROLS.map(([icon, desc]) => {
        const iconControl = this.rowControl(icon);
        const descControl = this.rowControl(desc);
        if(!iconControl || !descControl) return undefined;
        return { icon: copy(iconControl), desc: copy(descControl), descText: descControl.getText?.() ?? '' };
      }),
    };

    // The summary sits in the middle of the screen, whatever offset the layout gives it.
    this.tGuiPanel.extent.top = 0;
    this.tGuiPanel.extent.left = 0;

    this.BTN_OK.addEventListener('click', (e) => {
      e.stopPropagation();
      this.close();
      this.onClosed?.();
    });
    this._button_a = this.BTN_OK;
    this._button_b = this.BTN_OK;
    this.selectedControl = this.BTN_OK;
  }

  private rowControl(name: string): GUIControl | undefined {
    return (this as any)[name] as GUIControl | undefined;
  }

  protected summaryFit(): SummaryFit {
    return { firstTop: 10, textWidth: 150, textWidthStep: 20, right: 10, buttonTop: -7, bottom: 25 };
  }

  /** How many lines a row's text takes at this width. */
  protected lineCountAt(desc: GUIControl, width: number): number {
    desc.extent.width = width;
    desc.updateTextGeometry(desc.text.text);
    return desc.guiFont?.builtLines?.length ?? 0;
  }

  /** The text column's width with this row in it: wide enough for one line, up to a limit. */
  protected fitText(_row: StatusRow, desc: GUIControl, width: number): number {
    if(!desc.getText()) return width;
    while(width < TEXT_WIDTH_LIMIT && this.lineCountAt(desc, width) > 1){
      width += this.summaryFit().textWidthStep;
    }
    return width;
  }

  protected rowTextHeight(_row: StatusRow, _desc: GUIControl, layoutHeight: number): number {
    return layoutHeight;
  }

  protected rowPitch(_row: StatusRow, _textHeight: number): number {
    return ROW_PITCH;
  }

  /**
   * Show only the rows with something to report, stacked from the top of the
   * panel, then fit the panel around them and the OK button.
   * @param netLight - the net alignment change was towards the light side.
   */
  setRows(rows: StatusSummaryRow[], netLight = false){
    if(!this.layout) return;
    const shown = new Map(rows.map((r) => [r.row as number, r]));
    const fit = this.summaryFit();
    let y = fit.firstTop;
    let textWidth = fit.textWidth;

    // The net change wears the icon of the side it went to.
    const side = this.rowControl(ROW_CONTROLS[netLight ? StatusRow.LIGHT_SIDE : StatusRow.DARK_SIDE][0]);
    const sideIcon = side?.getFillTextureName();
    if(shown.has(StatusRow.NET_SHIFT) && sideIcon){
      void this.rowControl(ROW_CONTROLS[StatusRow.NET_SHIFT][0])?.setFillTextureName(sideIcon);
    }

    for(let i = 0; i < STATUS_ROW_COUNT; i++){
      const saved = this.layout.rows[i];
      if(!saved) continue;
      const [iconName, descName] = ROW_CONTROLS[i];
      const icon = this.rowControl(iconName);
      const desc = this.rowControl(descName);
      const row = shown.get(i);
      if(!row){
        icon.hide();
        desc.hide();
        continue;
      }
      desc.setText(row.text ?? saved.descText);
      desc.extent.width = saved.desc.width;
      textWidth = this.fitText(i, desc, textWidth);
      desc.extent.width = textWidth;
      desc.updateTextGeometry(desc.text.text);
      icon.extent.top = y;
      desc.extent.top = y - 1;
      desc.extent.height = this.rowTextHeight(i, desc, saved.desc.height);
      desc.resizeControl();
      desc.placeText();
      icon.show();
      desc.show();
      y += this.rowPitch(i, desc.extent.height);
    }

    // Child extents are laid out against the menu's size: shrink both the
    // panel and the menu to the rows and the button.
    const button = this.layout.button;
    const textLeft = this.layout.rows.find(Boolean).desc.left;
    const width = textLeft + textWidth + fit.right;
    const height = y + fit.bottom;
    this.BTN_OK.extent.top = y + fit.buttonTop;
    this.BTN_OK.extent.left = Math.trunc((width - button.width) / 2);
    this.tGuiPanel.extent.width = width;
    this.tGuiPanel.extent.height = height;
    this.width = width;
    this.height = height;
    this.tGuiPanel.resizeControl?.();
    this.recalculatePosition();
  }

  show(){
    super.show();
    this.recalculatePosition();
  }

}
