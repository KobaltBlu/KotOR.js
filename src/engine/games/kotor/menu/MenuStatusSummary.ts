import { GameMenu } from "@engine/gui";
import type { GUILabel, GUIButton, GUIControl } from "@engine/gui";
import { STATUS_ROW_COUNT, type StatusSummaryRow } from "@engine/rules/statusSummary";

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

/** Space between rows, and around the OK button. */
const ROW_GAP = 4;
const BUTTON_GAP = 16;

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
    panel: Extent;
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
      panel: copy(this.tGuiPanel),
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

  /**
   * Show only the rows with something to report, stacked from the top of the
   * panel, then fit the panel around them and the OK button.
   */
  setRows(rows: StatusSummaryRow[]){
    if(!this.layout) return;
    const shown = new Map(rows.map((r) => [r.row as number, r]));
    const firstTop = Math.min(...this.layout.rows.filter(Boolean).map((r) => r.icon.top));
    let y = firstTop;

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
      const textHeight = desc.getIdealHeight?.() ?? 0;
      const descHeight = Math.max(saved.icon.height, textHeight);
      icon.extent.top = y;
      desc.extent.top = y;
      desc.extent.height = descHeight;
      desc.resizeControl?.();
      desc.placeText?.();
      icon.show();
      desc.show();
      y += Math.max(saved.icon.height, descHeight) + ROW_GAP;
    }

    // Child extents are laid out against the menu's size: shrink both the
    // panel and the menu to the rows and the button.
    const panel = this.layout.panel;
    const button = this.layout.button;
    this.BTN_OK.extent.top = y + BUTTON_GAP - ROW_GAP;
    const height = Math.min(panel.height, this.BTN_OK.extent.top + button.height + firstTop);
    this.tGuiPanel.extent.height = height;
    this.height = height;
    this.tGuiPanel.resizeControl?.();
    this.recalculatePosition();
  }

  show(){
    super.show();
    this.recalculatePosition();
  }

}
