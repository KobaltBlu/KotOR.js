import type { GFFObject } from "@core/resource/GFFObject";
import type { GFFStruct } from "@core/resource/GFFStruct";
import { GFFObject as GFF } from "@core/resource/GFFObject";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { GameMenu } from "@engine/gui";
import type { GUIButton, GUILabel, GUIListBox } from "@engine/gui";
import { GUI_MOVETO_NONE_ID } from "@engine/gui/guiControlSchema";
import {
  cloneGuiControl, filterGuiControls, findGuiControl, getGuiControlExtent, getGuiControlsField, getMaxGuiControlId,
  setGuiControlExtent, setGuiControlId, setGuiControlTag, setGuiControlText, setGuiMoveTo,
} from "@engine/gui/guiLayoutEdit";
import { guiTextPalette } from "@engine/gui/guiTextPalette";
import { ResourceLoader } from "@engine/loaders";
import { Lobby } from "@engine/multiplayer/lobby/Lobby";
import { hasPlayerName, MAX_NAME, setPlayerName } from "@engine/multiplayer/lobby/lobbySettings";
import { lobbyRows } from "@engine/multiplayer/lobby/lobbyRows";
import type { LobbyRow, LobbyScreen } from "@engine/multiplayer/lobby/lobbyRows";

const LIST_TAG = 'LB_ROWS';
const ROW_HEIGHT = 40;
const TITLE = 'Multiplayer';

/**
 * MenuMultiplayer class.
 *
 * Code-only menu to host or join a game and to run the lobby. Built on the
 * feedback options, with the movie list's rows in place of the checkboxes: on
 * the left what can be done and who is in, beside it what the pointed-at row
 * does, or what was said.
 *
 * @file MenuMultiplayer.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuMultiplayer extends GameMenu implements LobbyScreen {

  LBL_TITLE: GUILabel;
  LB_ROWS: GUIListBox;
  LB_DESC: GUIListBox;
  BTN_BACK: GUIButton;

  /** The GUI whose list supplies the rows. */
  rowsGui = 'titlemovie';
  /** The guest whose own page is open. */
  playerId?: number;
  otherWays = false;
  /** Something else to pick from, in place of the lobby. */
  private page?: { title: string; rows: () => LobbyRow[] };
  private rowsProto?: GFFStruct;
  private rows: LobbyRow[] = [];

  constructor(){
    super();
    this.gui_resref = 'optfeedback';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  async loadMenu(): Promise<GameMenu> {
    this.rowsProto = findGuiControl(new GFF(await ResourceLoader.loadResource(ResourceTypes.gui, this.rowsGui)), 'LB_MOVIES');
    return super.loadMenu();
  }

  protected onMenuGFFLoaded(gff: GFFObject): void {
    const controls = getGuiControlsField(gff);
    const options = findGuiControl(gff, 'LB_OPTIONS');
    const title = findGuiControl(gff, 'LBL_TITLE');
    if(!controls || !options || !this.rowsProto) return;
    if(title) setGuiControlText(title, TITLE);

    const list = cloneGuiControl(this.rowsProto);
    const extent = getGuiControlExtent(options);
    const before = getGuiControlExtent(list);
    setGuiControlTag(list, LIST_TAG);
    setGuiControlId(list, getMaxGuiControlId(gff) + 1);
    for(const label of ['Obj_Parent', 'Obj_ParentID']) list.getFieldByLabel(label)?.setValue(options.getFieldByLabel(label)?.getValue());
    setGuiControlExtent(list, extent);
    const bar = list.getFieldByLabel('SCROLLBAR')?.getChildStructs()[0];
    if(bar){
      const shift = extent.left + extent.width - before.left - before.width;
      setGuiControlExtent(bar, { left: getGuiControlExtent(bar).left + shift, top: extent.top, height: extent.height });
    }
    const row = list.getFieldByLabel('PROTOITEM')?.getChildStructs()[0];
    if(row) setGuiControlExtent(row, { width: getGuiControlExtent(row).width + extent.width - before.width, height: ROW_HEIGHT });
    filterGuiControls(gff, (tag) => tag !== 'LB_OPTIONS' && tag !== 'BTN_DEFAULT');
    controls.addChildStruct(list);
    for(const control of controls.getChildStructs()){
      for(const dir of ['UP', 'DOWN', 'LEFT', 'RIGHT'] as const) setGuiMoveTo(control, dir, GUI_MOVETO_NONE_ID);
    }
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    this.BTN_BACK.addEventListener('click', (e) => {
      e.stopPropagation();
      if(this.playerId !== undefined) this.openPlayer(undefined);
      else if(this.otherWays && !this.page && !Lobby.isActive && !Lobby.busy) this.showOtherWays(false);
      else this.close();
    });
    this._button_b = this.BTN_BACK;
    const list = this.LB_ROWS;
    list.protoItem.extent.height = ROW_HEIGHT;
    const { r, g, b } = list.defaultColor;
    list.setTextColor(r, g, b);
    list.protoItem.setTextColor(r, g, b);
    list.onSelected = (row: LobbyRow) => this.describe(row);
    list.onClicked = (row?: LobbyRow) => row?.act?.();
  }

  openPlayer(playerId: number | undefined): void {
    this.playerId = playerId;
    this.refresh(0);
  }

  showOtherWays(shown: boolean): void {
    this.otherWays = shown;
    this.refresh(0);
  }

  /** Shows these rows until the player goes back. A function is asked again whenever something changes, and closes the page with an empty list. */
  openPage(title: string, rows: LobbyRow[] | (() => LobbyRow[])): void {
    this.page = { title, rows: Array.isArray(rows) ? () => rows : rows };
    super.open();
  }

  open(): void {
    this.page = undefined;
    super.open();
  }

  ask(title: string, value: string, maxLength: number, onDone: (text: string) => void): void {
    this.manager.MenuTextEntry.ask(title, value, maxLength, (text) => { onDone(text); this.refresh(); });
  }

  /** Draws the rows again, keeping the player's place. */
  refresh(select = this.LB_ROWS.selectionIndex): void {
    if(!this.bVisible) return;
    this.rows = this.page?.rows() ?? lobbyRows(this);
    if(this.page && !this.rows.length){
      this.close();
      return;
    }
    this.LB_ROWS.setItems(this.rows);
    this.LB_ROWS.setSelectedControl(Math.min(Math.max(select, 0), this.rows.length - 1));
    this.describe(this.rows[this.LB_ROWS.selectionIndex]);
  }

  private describe(row?: LobbyRow): void {
    const { r, g, b } = guiTextPalette().highlight;
    this.LB_DESC.mutate((tx) => {
      tx.clear();
      if(row?.help) tx.add(row.help);
      if(this.page || !Lobby.isActive || !Lobby.lines.length) return;
      tx.add('Messages')?.setTextColor?.(r, g, b);
      tx.add([...Lobby.lines].reverse().join('\n'));
    });
  }

  show() {
    super.show();
    this.playerId = undefined;
    this.otherWays = false;
    this.LBL_TITLE.setText(this.page?.title ?? TITLE);
    Lobby.onChanged = () => {
      this.refresh();
      this.openLobby();
    };
    this.selectedControl = this.LB_ROWS;
    this.refresh(0);
    this.openLobby();
    if(!this.page && !hasPlayerName()) this.askName();
  }

  /** Nobody plays with others without a name. */
  private askName(): void {
    this.manager.MenuTextEntry.ask('Choose your player name', '', MAX_NAME, (name) => {
      setPlayerName(name);
      if(hasPlayerName()) this.refresh();
      else this.askName();
    }, () => this.close());
  }

  /** Players who are together before a game have a screen of their own. */
  private openLobby(): void {
    const isWanted = () => this.bVisible && !this.page && Lobby.hasRoom;
    if(isWanted()) void this.manager.openLobby(isWanted);
  }

  hide() {
    super.hide();
    Lobby.onChanged = undefined;
  }
}
