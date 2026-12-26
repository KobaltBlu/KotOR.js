import type { SWDifficulty } from "@engine/rules/SWDifficulty";
import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton, GUICheckBox } from "@engine/gui";
import { isAutoLevelUpNPCs } from "@engine/controls/gameplayOptions";

/**
 * The description shown for each gameplay option.
 */
const TLK_DESC_DIFFICULTY = 42265;
const TLK_DESC_LEVELUP = 42266;
const TLK_DESC_INVERTCAM = 48014;
const TLK_DESC_AUTOSAVE = 38038;
const TLK_DESC_REVERSE = 48213;
const TLK_DESC_DISABLEMOVE = 42484;
const TLK_DESC_MOUSE = 49071;
const TLK_DESC_KEYMAP = 49072;

/**
 * MenuGameplay class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuGameplay.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuGameplay extends GameMenu {

  CB_INVERTCAM: GUICheckBox;
  CB_LEVELUP: GUICheckBox;
  BTN_DIFFICULTY: GUIButton;
  BTN_DIFFLEFT: GUIButton;
  BTN_DIFFRIGHT: GUIButton;
  LBL_TITLE: GUILabel;
  LB_DESC: GUIListBox;
  CB_AUTOSAVE: GUICheckBox;
  CB_REVERSE: GUICheckBox;
  CB_DISABLEMOVE: GUICheckBox;
  BTN_BACK: GUIButton;
  BTN_DEFAULT: GUIButton;
  BTN_KEYMAP: GUIButton;
  BTN_MOUSE: GUIButton;

  difficultyList: SWDifficulty[] = [];
  selectedDifficulty: SWDifficulty;

  constructor(){
    super();
    this.gui_resref = 'optgameplay';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  protected setDescription(strRef: number) {
    this.LB_DESC?.setItem(
      GameState.TLKManager.GetStringById(strRef)?.Value
        || GameState.TLKManager.TLKStrings?.[strRef]?.Value
        || ''
    );
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      this.BTN_DIFFLEFT.addEventListener('click', (e) => {
        e.stopPropagation();
        let idx = this.difficultyList.indexOf(this.selectedDifficulty);
        if(idx == -1){ idx = 1; }
        idx -= 1;

        if(idx < 0){ 
          idx = 0; 
        }
        this.selectedDifficulty = this.difficultyList[idx];
        this.updateSelectedDifficulty();
      });

      this.BTN_DIFFRIGHT.addEventListener('click', (e) => {
        e.stopPropagation();
        let idx = this.difficultyList.indexOf(this.selectedDifficulty);
        if(idx == -1){ idx = 1; }
        idx += 1;

        if(idx >= this.difficultyList.length){ 
          idx = this.difficultyList.length - 1; 
        }
        this.selectedDifficulty = this.difficultyList[idx];
        this.updateSelectedDifficulty();
      });

      this.CB_LEVELUP.attachINIProperty('Game Options.Auto Level Up NPCs');
      // Turning it on levels the party members who are ready now.
      this.CB_LEVELUP.onValueChanged = () => {
        if(isAutoLevelUpNPCs(GameState.iniConfig)) GameState.PartyManager.AutoLevelUpNPCs();
      };
      this.CB_INVERTCAM.attachINIProperty('Game Options.Mouse Look');
      this.CB_AUTOSAVE.attachINIProperty('Game Options.AutoSave');
      this.CB_REVERSE.attachINIProperty('Game Options.Reverse Minigame YAxis');
      this.CB_DISABLEMOVE.attachINIProperty('Game Options.Combat Movement');

      this.BTN_BACK.addEventListener('click', (e) => {
        e.stopPropagation();
        GameState.SWRuleSet.currentDifficulty = this.difficultyList.indexOf(this.selectedDifficulty);
        GameState.iniConfig.setProperty('Game Options.Difficulty Level', GameState.SWRuleSet.currentDifficulty);
        void GameState.iniConfig.save();
        this.close();
      });
      this._button_b = this.BTN_BACK;

      this.BTN_DEFAULT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.resetToDefaults();
      });

      this.BTN_KEYMAP.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuKeyboardMapping.open();
      });

      this.BTN_MOUSE.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuMouse.open();
      });

      this.BTN_DIFFICULTY.addEventListener('hover', () => {
        this.setDescription(TLK_DESC_DIFFICULTY);
      });
      this.CB_LEVELUP.addEventListener('hover', () => {
        this.setDescription(TLK_DESC_LEVELUP);
      });
      this.CB_INVERTCAM.addEventListener('hover', () => {
        this.setDescription(TLK_DESC_INVERTCAM);
      });
      this.CB_AUTOSAVE.addEventListener('hover', () => {
        this.setDescription(TLK_DESC_AUTOSAVE);
      });
      this.CB_REVERSE.addEventListener('hover', () => {
        this.setDescription(TLK_DESC_REVERSE);
      });
      this.CB_DISABLEMOVE.addEventListener('hover', () => {
        this.setDescription(TLK_DESC_DISABLEMOVE);
      });
      this.BTN_MOUSE.addEventListener('hover', () => {
        this.setDescription(TLK_DESC_MOUSE);
      });
      this.BTN_KEYMAP.addEventListener('hover', () => {
        this.setDescription(TLK_DESC_KEYMAP);
      });

      resolve();
    });
  }

  show(){
    super.show();
    const difficultyTable = GameState.SWRuleSet.difficulty;
    this.difficultyList = [];

    for(let i = 0; i < difficultyTable.length; i++){
      const row = difficultyTable[i];
      if(row.name == -1){
        continue;
      }
      
      this.difficultyList.push(row);
    }

    const saved = Number(GameState.iniConfig.getProperty('Game Options.Difficulty Level'));
    const idx = Number.isFinite(saved)
      ? saved
      : (GameState.SWRuleSet.currentDifficulty ?? 1);
    this.selectedDifficulty =
      this.difficultyList[idx] ??
      this.difficultyList[1] ??
      this.difficultyList[0];
    if(this.selectedDifficulty){
      GameState.SWRuleSet.currentDifficulty = this.difficultyList.indexOf(this.selectedDifficulty);
    }
    this.updateSelectedDifficulty();
    this.setDescription(TLK_DESC_DIFFICULTY);
  }

  /** Left and right change the difficulty while it is picked. */
  protected stepDifficulty(button: GUIButton): boolean {
    if(this.getPadFocus() !== this.BTN_DIFFICULTY) return false;
    const before = this.selectedDifficulty;
    button.click();
    if(this.selectedDifficulty !== before) this.playGuiSound('gui_scroll');
    return true;
  }

  triggerControllerDLeftPress(){
    if(!this.stepDifficulty(this.BTN_DIFFLEFT)) super.triggerControllerDLeftPress();
  }

  triggerControllerDRightPress(){
    if(!this.stepDifficulty(this.BTN_DIFFRIGHT)) super.triggerControllerDRightPress();
  }

  /** Default: Normal difficulty, Autosave and Combat Movement on, the rest off. */
  resetToDefaults(){
    this.selectedDifficulty = this.difficultyList[1] ?? this.difficultyList[0];
    this.updateSelectedDifficulty();
    this.CB_LEVELUP.setValue(0);
    this.CB_INVERTCAM.setValue(0);
    this.CB_AUTOSAVE.setValue(1);
    this.CB_REVERSE.setValue(0);
    this.CB_DISABLEMOVE.setValue(1);
  }

  update(delta: number){
    super.update(delta);
    this.updateSelectedDifficulty();
  }

  updateSelectedDifficulty(){
    if(!this.difficultyList.length){ return; }

    if(!this.selectedDifficulty){
      this.selectedDifficulty = this.difficultyList[1];
    }

    const idx = this.difficultyList.indexOf(this.selectedDifficulty);
    const maxIdx = this.difficultyList.length - 1;
    
    this.BTN_DIFFLEFT.show();
    if(idx <= 0){
      this.BTN_DIFFLEFT.hide();
    }

    this.BTN_DIFFRIGHT.show();
    if(idx >= maxIdx){
      this.BTN_DIFFRIGHT.hide();
    }

    this.BTN_DIFFICULTY.setText(GameState.TLKManager.GetStringById(this.selectedDifficulty.name).Value);
  }
  
}
