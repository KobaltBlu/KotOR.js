import type { PadControlGlyph } from "@engine/gui/GameMenu";
import { GameState } from "@engine/runtime/GameState";
import { JournalEntry } from "@engine/world/JournalEntry";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton, GUIControl } from "@engine/gui";
import type { GUIRGB } from "@engine/gui/guiTextPalette";

enum JournalSort {
  RECIEVED = 0,
  NAME = 1,
  PRIORITY = 2,
  PLANET = 3,
}

enum JournalQuestMode {
  ACTIVE = 0,
  COMPLETED = 1,
}

const STRREF_BY_RECIEVED  = 32173;
const STRREF_BY_NAME      = 32174;
const STRREF_BY_PRIORITY  = 32175;
const STRREF_BY_PLANET    = 32176;

const STRREF_MODE_ACTIVE    = 32178;
const STRREF_MODE_COMPLETED = 32177;
const STRREF_SORT           = 42566;

/** KotOR marks quests added or updated since the player last looked in purple. */
const NEW_QUEST_COLOUR: GUIRGB = { r: 0.95, g: 0, b: 0.85 };
const NEW_QUEST_BORDER_ALPHA = 0.5;

/**
 * MenuJournal class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuJournal.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuJournal extends GameMenu {

  LB_ITEMS: GUIListBox;
  LBL_TITLE: GUILabel;
  LBL_ITEM_DESCRIPTION: GUIListBox;
  BTN_QUESTITEMS: GUIButton;
  BTN_SWAPTEXT: GUIButton;
  BTN_SORT: GUIButton;
  BTN_EXIT: GUIButton;

  selected: JournalEntry;
  mode: JournalQuestMode = JournalQuestMode.ACTIVE;
  /** Active and completed quests each keep their own sort. */
  private listSorts: JournalSort[] = [JournalSort.RECIEVED, JournalSort.RECIEVED];
  /** New quests the player has looked at; they stop being new on swap or close. */
  private seenNew = new Set<JournalEntry>();
  protected fillingList = false;

  /** The sort of the list on show. Changing it is remembered in the save. */
  get sort(): JournalSort {
    return this.listSorts[this.mode] ?? JournalSort.RECIEVED;
  }

  set sort(value: JournalSort) {
    this.listSorts[this.mode] = value;
    GameState.JournalManager.SortOrder = value;
  }

  constructor(){
    super();
    this.gui_resref = 'journal';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    this.childMenu = this.manager.MenuTop;
    return new Promise<void>((resolve, reject) => {
      this.BTN_EXIT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
      this._button_b = this.BTN_EXIT;

      this.LB_ITEMS.setSelectOnLeftClick(true);
      this.LB_ITEMS.onSelected = (item: JournalEntry) => {
        this.selected = item;
        if(!this.fillingList) this.noteSeen(item);
        this.UpdateSelected();
      }

      this.BTN_SORT.addEventListener('click', (e) => {
        e.stopPropagation();
        switch(this.sort){
          case JournalSort.RECIEVED:
            this.sort = JournalSort.NAME;
            this.updateList();
          break;
          case JournalSort.NAME:
            this.sort = JournalSort.PRIORITY;
            this.updateList();
          break;
          case JournalSort.PRIORITY:
            this.sort = JournalSort.PLANET;
            this.updateList();
          break;
          case JournalSort.PLANET:
            this.sort = JournalSort.RECIEVED;
            this.updateList();
          break;
        }
        this.UpdateLabels();
      });

      this.BTN_SWAPTEXT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.swapQuestList();
        this.updateList();
        // The sort button keeps its words until it is next pressed.
        this.updateListLabels();
      });

      // Quest items open over the journal.
      this.BTN_QUESTITEMS?.addEventListener('click', (e) => {
        e.stopPropagation();
        GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_click');
        this.manager.MenuQuestItem?.open?.();
      });
      this._button_x = this.BTN_QUESTITEMS;

      resolve();
    });
  }

  /** Closing the journal closes the quest items over it, and new quests looked at stop being new. */
  hide(){
    if(this.manager?.MenuQuestItem?.isVisible?.()){
      this.manager.MenuQuestItem.close();
    }
    this.clearSeenNew();
    super.hide();
  }

  /**
   * Switch between active and completed quests. The list coming up keeps its
   * own sort, but the saved one, which the title names, is that of the list left.
   */
  protected swapQuestList(){
    this.clearSeenNew();
    const left = this.sort;
    this.mode = this.mode === JournalQuestMode.ACTIVE ? JournalQuestMode.COMPLETED : JournalQuestMode.ACTIVE;
    GameState.JournalManager.SortOrder = left;
  }

  protected noteSeen(entry: JournalEntry){
    if(entry?.isNew) this.seenNew.add(entry);
  }

  protected clearSeenNew(){
    this.seenNew.forEach((entry) => entry.isNew = false);
    this.seenNew.clear();
  }

  /** Border and highlight of a quest added or updated since the player last looked. */
  protected newQuestColour(): GUIRGB {
    return NEW_QUEST_COLOUR;
  }

  /** A quest's text, after its planet's name when the quest belongs to one. */
  getEntryDescription(entry: JournalEntry): string {
    const text = entry.getEntryText();
    const planetId = (entry.category?.planet_id ?? -1) | 0;
    if(planetId < 0) return text;
    const strref = parseInt(GameState.TwoDAManager.datatables.get('planetary')?.rows?.[planetId]?.name);
    if(isNaN(strref) || strref < 0) return text;
    const planet = GameState.TLKManager.GetStringById(strref)?.Value ?? '';
    return `${planet}:\n${text}`;
  }

  UpdateSelected(){
    this.LBL_ITEM_DESCRIPTION.setItem(this.selected ? this.getEntryDescription(this.selected) : null);
  }

  GetQuestModeBTNLabel(): string {
    switch(this.mode){
      case JournalQuestMode.ACTIVE:
        return GameState.TLKManager.GetStringById(STRREF_MODE_COMPLETED).Value;
      case JournalQuestMode.COMPLETED:
        return GameState.TLKManager.GetStringById(STRREF_MODE_ACTIVE).Value;
    }
  }

  /** "Sort" and the order the button changes to. */
  GetSortModeBTNLabel(): string {
    let next = STRREF_BY_RECIEVED;
    switch(this.sort){
      case JournalSort.RECIEVED: next = STRREF_BY_NAME; break;
      case JournalSort.NAME: next = STRREF_BY_PRIORITY; break;
      case JournalSort.PRIORITY: next = STRREF_BY_PLANET; break;
      case JournalSort.PLANET: next = STRREF_BY_RECIEVED; break;
    }
    const tlk = GameState.TLKManager;
    return `${tlk.GetStringById(STRREF_SORT).Value} ${tlk.GetStringById(next).Value}`;
  }

  GetMenuTitle(): string {
    let questModeLabel = (
      this.mode == JournalQuestMode.ACTIVE ? GameState.TLKManager.GetStringById(STRREF_MODE_ACTIVE).Value :
      this.mode == JournalQuestMode.COMPLETED ? GameState.TLKManager.GetStringById(STRREF_MODE_COMPLETED).Value : ''
    );
    const sort = GameState.JournalManager.SortOrder as JournalSort;
    let sortModeLabel = (
      sort == JournalSort.RECIEVED ? GameState.TLKManager.GetStringById(STRREF_BY_RECIEVED).Value :
      sort == JournalSort.NAME ? GameState.TLKManager.GetStringById(STRREF_BY_NAME).Value :
      sort == JournalSort.PRIORITY ? GameState.TLKManager.GetStringById(STRREF_BY_PRIORITY).Value :
      sort == JournalSort.PLANET ? GameState.TLKManager.GetStringById(STRREF_BY_PLANET).Value : ''
    );

    return `${questModeLabel} - ${sortModeLabel}`;
  }

  UpdateLabels(){
    this.BTN_SORT.setText(this.GetSortModeBTNLabel());
    this.updateListLabels();
  }

  private updateListLabels(){
    this.BTN_SWAPTEXT.setText(this.GetQuestModeBTNLabel());
    this.LBL_TITLE.setText(this.GetMenuTitle());
  }

  show() {
    super.show();
    this.manager.MenuTop.LBLH_JOU.onHoverIn();

    // A quest added or updated since the last look puts the list back in received order.
    const journal = GameState.JournalManager;
    if(journal.ResetSortOnOpen){
      journal.SortOrder = JournalSort.RECIEVED;
      journal.ResetSortOnOpen = false;
    }
    this.sort = journal.SortOrder as JournalSort;

    this.updateList();
    this.UpdateLabels();
  }

  updateList(){
    const entries = this.getFilteredEntries();
    this.selected = undefined;
    this.fillingList = true;
    try{
      this.LB_ITEMS.setItems(entries, {
        selectIndex: entries.length ? 0 : -1,
      });
    }finally{
      this.fillingList = false;
    }
    this.markNewQuests();
    if(entries.length){
      this.selected = entries[0];
      this.noteSeen(this.selected);
      this.UpdateSelected();
    }else{
      this.LBL_ITEM_DESCRIPTION.setItem(null);
    }
  }

  /** Rows of quests added or updated since the player last looked stand out. */
  protected markNewQuests(){
    const c = this.newQuestColour();
    for(const row of this.LB_ITEMS.children as GUIControl[]){
      const entry = row?.node as JournalEntry;
      if(!entry?.isNew) continue;
      row.showBorder();
      row.enableBorder();
      row.setBorderColor(c.r, c.g, c.b);
      row.setHighlightColor(c.r, c.g, c.b);
      row.borderAlpha = NEW_QUEST_BORDER_ALPHA;
    }
  }

  getFilteredEntries(){
    // A quest whose current step ends it is on the completed list.
    const entries = GameState.JournalManager.Entries.slice().filter((entry) => {
      const complete = entry.isComplete();
      return this.mode === JournalQuestMode.COMPLETED ? complete : !complete;
    });

    return entries.sort((a, b) => this.compareEntries(a, b));
  }

  /**
   * Names run A to Z, capitals first. The other orders put the newest quest
   * first: on its own, among quests of one priority (lowest number first), or
   * among quests of one planet (highest planet first).
   */
  protected compareEntries(a: JournalEntry, b: JournalEntry): number {
    if(this.sort == JournalSort.NAME){
      const nameA = a.category?.name?.getTLKValue?.() ?? '';
      const nameB = b.category?.name?.getTLKValue?.() ?? '';
      return nameA < nameB ? -1 : nameA > nameB ? 1 : 0;
    }
    const newestFirst = GameState.JournalManager.compareReceived(b, a);
    if(this.sort == JournalSort.PRIORITY){
      return ((a.category?.priority ?? 0) - (b.category?.priority ?? 0)) || newestFirst;
    }
    if(this.sort == JournalSort.PLANET){
      return ((b.category?.planet_id ?? 0) - (a.category?.planet_id ?? 0)) || newestFirst;
    }
    return newestFirst;
  }

  triggerControllerBumperLPress() {
    this.manager.MenuTop.BTN_MSG.click();
  }

  triggerControllerBumperRPress() {
    this.manager.MenuTop.BTN_MAP.click();
  }
  

  /** A switches between active and completed quests. */
  triggerControllerAPress() {
    this.BTN_SWAPTEXT?.click();
  }

  /** D-pad up / down change the sort order. */
  triggerControllerDUpPress() {
    this.stepPadSort(-1);
  }

  triggerControllerDDownPress() {
    this.stepPadSort(1);
  }

  protected stepPadSort(_step: number) {
    this.BTN_SORT?.click();
  }

  /** Left stick moves through the quest list. */
  triggerControllerLStickYPress(positive = false) {
    this.padNavigate(positive ? 'down' : 'up');
  }


  /** Pad button symbols drawn on this menu's controls. */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    this.addPadGlyph(glyphs, 'a', this.BTN_SWAPTEXT);
    this.addPadGlyph(glyphs, 'dpad_vertical', this.padSortControl());
    return glyphs;
  }

  /** Control the d-pad sort steps through, for its button symbol. */
  protected padSortControl(): GUIButton | undefined {
    return this.BTN_SORT;
  }

}
