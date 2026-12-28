import type { GUILabel, GUIListBox, GUIButton, GUIControl } from "@engine/gui";
import { MenuMessages as K1_MenuMessages } from "@engine/games/kotor/menu/MenuMessages";
import { GameState } from "@engine/runtime/GameState";
import { TSL_TEXT_PALETTE } from "@engine/gui/guiTextPalette";
import { FeedbackMessageEntry } from "@engine/world/FeedbackMessageEntry";
import { FeebackMessageColor } from "@engine/enums/engine/FeedbackMessageColor";
import type { IEffectIconListItem } from "@engine/interface/module/IEffectIconListItem";

enum MessageType {
  DIALOG = 1,
  FEEDBACK = 2,
  COMBAT = 3,
  EFFECTS = 4
}

/**
 * MenuMessages class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuMessages.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuMessages extends K1_MenuMessages {

  declare LBL_BAR6: GUILabel;
  declare LB_MESSAGES: GUIListBox;
  declare LBL_MESSAGES: GUILabel;
  declare LB_DIALOG: GUIListBox;
  declare LBL_BAR1: GUILabel;
  declare LBL_BAR2: GUILabel;
  declare LBL_BAR3: GUILabel;
  declare LBL_BAR4: GUILabel;
  declare LBL_BAR5: GUILabel;
  declare BTN_DIALOG: GUIButton;
  declare BTN_FEEDBACK: GUIButton;
  declare LBL_FILTER: GUILabel;
  declare BTN_EXIT: GUIButton;
  declare BTN_COMBAT: GUIButton;
  declare BTN_EFFECTS: GUIButton;
  declare LB_COMBAT: GUIListBox;
  declare LB_EFFECTS_GOOD: GUIListBox;
  declare LB_EFFECTS_BAD: GUIListBox;
  declare LBL_EFFECTS_GOOD: GUILabel;
  declare LBL_EFFECTS_BAD: GUILabel;

  messageType: MessageType = MessageType.DIALOG;
  protected hsModeCheat = ['y', 'up', 'a', 'y'] as const;

  constructor(){
    super();
    this.gui_resref = 'messages_p';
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

      this.BTN_DIALOG.addEventListener('click', (e) => {
        e.stopPropagation();
        this.messageType = MessageType.DIALOG;
        this.updateListVisibility();
      });

      this.BTN_FEEDBACK.addEventListener('click', (e) => {
        e.stopPropagation();
        this.messageType = MessageType.FEEDBACK;
        this.updateListVisibility();
      });

      this.BTN_COMBAT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.messageType = MessageType.COMBAT;
        this.updateListVisibility();
      });

      this.BTN_EFFECTS.addEventListener('click', (e) => {
        e.stopPropagation();
        this.messageType = MessageType.EFFECTS;
        this.updateListVisibility();
      });

      resolve();
    });
  }

  /** Opened from the journal it lies over it, and neither coming nor going counts as the menu's. */
  protected hasMenuSounds(): boolean {
    return super.hasMenuSounds() && !this.manager.activeMenus?.includes(this.manager.MenuJournal);
  }

  /** TSL adds the combat log and the two effect lists. */
  protected messageLists(): GUIListBox[] {
    return [...super.messageLists(), this.LB_COMBAT, this.LB_EFFECTS_GOOD, this.LB_EFFECTS_BAD];
  }

  /** The effect lists follow the cursor; the others take clicks. */
  protected selectsOnClick(list: GUIListBox): boolean {
    return list !== this.LB_EFFECTS_GOOD && list !== this.LB_EFFECTS_BAD;
  }

  show() {
    super.show();
    this.fillCombatList();
    this.fillEffectLists();
    this.updateListVisibility();
  }

  /** The party leader's combat log, newest selected. */
  protected fillCombatList(){
    const entries = GameState.PartyManager.CombatMessages.map((cm) => {
      const entry = new FeedbackMessageEntry();
      entry.message = cm.msg;
      entry.color = cm.color;
      entry.type = cm.type;
      return entry;
    });
    this.LB_COMBAT.setItems(entries);
    if(entries.length) this.LB_COMBAT.setSelectedControl(entries.length - 1, false);
  }

  /** The names of the effects on the character in control, helpful and harmful apart. */
  protected fillEffectLists(){
    const good: FeedbackMessageEntry[] = [];
    const bad: FeedbackMessageEntry[] = [];
    const creature = GameState.PartyManager.party[0];
    const effectIcons = GameState.TwoDAManager.datatables.get('effecticon');
    for(const icon of (creature?.effectIconList ?? []) as IEffectIconListItem[]){
      const strref = parseInt(effectIcons?.rows?.[icon.id]?.namestrref);
      if(isNaN(strref) || strref <= 0) continue;
      const entry = new FeedbackMessageEntry();
      entry.message = GameState.TLKManager.GetStringById(strref)?.Value ?? '';
      entry.color = FeebackMessageColor.INFO;
      (icon.good ? good : bad).push(entry);
    }
    this.LB_EFFECTS_GOOD.setItems(good);
    this.LB_EFFECTS_BAD.setItems(bad);
    if(good.length) this.LB_EFFECTS_GOOD.setSelectedControl(0, false);
    if(bad.length) this.LB_EFFECTS_BAD.setSelectedControl(0, false);
  }

  /** The filter in use is lit; the others stay teal. */
  protected colourFilterButtons(){
    const p = TSL_TEXT_PALETTE;
    const buttons = [this.BTN_DIALOG, this.BTN_FEEDBACK, this.BTN_COMBAT, this.BTN_EFFECTS];
    buttons.forEach((btn, i) => {
      const c = i === this.messageType - MessageType.DIALOG ? p.highlight : p.standard;
      btn?.setTextColor(c.r, c.g, c.b);
    });
  }

  updateListVisibility(){
    this.colourFilterButtons();
    this.LBL_EFFECTS_BAD.hide();
    this.LB_EFFECTS_BAD.hide();
    this.LBL_EFFECTS_GOOD.hide();
    this.LB_EFFECTS_GOOD.hide();
    this.LB_COMBAT.hide();
    this.LB_DIALOG.hide();
    this.LB_MESSAGES.hide();

    switch(this.messageType){
      case MessageType.DIALOG:
        this.LB_DIALOG.show();
      break;
      case MessageType.FEEDBACK:
        this.LB_MESSAGES.show();
      break;
      case MessageType.COMBAT:
        this.LB_COMBAT.show();
      break;
      default:
        this.LBL_EFFECTS_BAD.show();
        this.LB_EFFECTS_BAD.show();
        this.LBL_EFFECTS_GOOD.show();
        this.LB_EFFECTS_GOOD.show();
      break;
    }


  }
  

  triggerControllerXPress() {
    this.noteCheatPress('x');
  }

  triggerControllerYPress() {
    super.triggerControllerYPress();
    this.noteCheatPress('y');
  }

  /** The Filter label carries the symbol, where the console layout puts it. */
  protected padFilterControl(): GUIControl | undefined {
    return this.LBL_FILTER;
  }

  protected stepPadFilter(step: number) {
    const buttons = [this.BTN_DIALOG, this.BTN_FEEDBACK, this.BTN_COMBAT, this.BTN_EFFECTS];
    this.padStepButtons(buttons, this.messageType - MessageType.DIALOG, step);
  }

}
