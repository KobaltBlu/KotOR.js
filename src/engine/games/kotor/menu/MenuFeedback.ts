import { GameState } from "@engine/runtime/GameState";
import { FeedbackOption } from "@engine/enums/engine/FeedbackOption";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton, GUICheckBox } from "@engine/gui";

/**
 * KotOR's feedback options: each row's label, description, setting and default.
 * Label TLK + description TLK + INI key + FeedbackOption + default.
 */
const FEEDBACK_OPTIONS: ReadonlyArray<{
  label: number;
  desc: number;
  ini: string;
  option: FeedbackOption;
  defaultOn: boolean;
}> = [
  { label: 42279, desc: 42286, ini: 'Game Options.Hide Unequippable', option: FeedbackOption.HideUnequippable, defaultOn: false },
  { label: 42280, desc: 42287, ini: 'Game Options.Tutorial Popups', option: FeedbackOption.TutorialPopups, defaultOn: true },
  { label: 42281, desc: 42288, ini: 'Game Options.Subtitles', option: FeedbackOption.Subtitles, defaultOn: true },
  { label: 42283, desc: 42289, ini: 'Game Options.Mini Map', option: FeedbackOption.MiniMap, defaultOn: true },
  { label: 42285, desc: 42291, ini: 'Game Options.Floating Numbers', option: FeedbackOption.FloatingNumbers, defaultOn: true },
  { label: 42450, desc: 42451, ini: 'Game Options.Status Summary', option: FeedbackOption.StatusSummary, defaultOn: true },
  { label: 49061, desc: 49065, ini: 'Game Options.Hide InGame GUI', option: FeedbackOption.HideQuickMenuButtons, defaultOn: false },
  { label: 49062, desc: 49066, ini: 'Game Options.Use Small Fonts', option: FeedbackOption.UseSmallFonts, defaultOn: false },
  { label: 49115, desc: 49114, ini: 'Game Options.Enable Tooltips', option: FeedbackOption.EnableToolTips, defaultOn: true },
];

/**
 * MenuFeedback class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * (optfeedback).
 *
 * @file MenuFeedback.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuFeedback extends GameMenu {

  LBL_TITLE: GUILabel;
  LB_DESC: GUIListBox;
  BTN_BACK: GUIButton;
  BTN_DEFAULT: GUIButton;
  LB_OPTIONS: GUIListBox;

  private optionChecks: GUICheckBox[] = [];

  constructor(){
    super();
    this.gui_resref = 'optfeedback';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  protected getFeedbackOptions() {
    return FEEDBACK_OPTIONS;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.populateOptionsListbox();

      this.BTN_BACK.addEventListener('click', (e) => {
        e.stopPropagation();
        void GameState.iniConfig.save();
        this.close();
      });
      this._button_b = this.BTN_BACK;

      this.BTN_DEFAULT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.resetToDefaults();
      });

      resolve();
    });
  }

  /**
   * Build a row for each feedback option.
   * AddControls(..., suppressCleanUp=1, restoreExtents=1, varyItemHeights=0).
   */
  populateOptionsListbox(){
    const options = this.getFeedbackOptions();
    this.optionChecks = [];
    this.LB_OPTIONS.bitFlags.suppressControlCleanup = true;
    this.LB_OPTIONS.bitFlags.restoreSavedExtents = true;
    this.LB_OPTIONS.setVariableItemHeight(false);
    this.LB_OPTIONS.setLooping(false);

    this.LB_OPTIONS.mutate((tx) => {
      tx.clear();
      for(const entry of options){
        const label = GameState.TLKManager.GetStringById(entry.label)?.Value || '';
        const cb = tx.add(label) as GUICheckBox;
        cb.attachINIProperty(entry.ini);
        cb.onValueChanged = () => {
          const enabled = GameState.iniConfig.getProperty(entry.ini) == 1;
          GameState.FeedbackMessageManager.SetFeedbackTypeEnabled(entry.option, enabled);
        };
        cb.addEventListener('hover', () => {
          this.setDescription(entry.desc);
        });
        this.optionChecks.push(cb);
      }
    });
  }

  show(): void {
    super.show();
    this.setupOptions();
    const options = this.getFeedbackOptions();
    if(options.length){
      this.LB_OPTIONS.setSelectedControl(0);
      this.setDescription(options[0].desc);
    }
  }

  /** Tick each box to match the saved setting. */
  setupOptions(){
    const options = this.getFeedbackOptions();
    for(let i = 0; i < options.length; i++){
      const entry = options[i];
      const cb = this.optionChecks[i];
      if(!cb) continue;
      const on = GameState.iniConfig.getProperty(entry.ini) == 1;
      cb.setValue(on);
      GameState.FeedbackMessageManager.SetFeedbackTypeEnabled(entry.option, on);
    }
  }

  /** Default: put every feedback option back to its default. */
  resetToDefaults(){
    const options = this.getFeedbackOptions();
    for(let i = 0; i < options.length; i++){
      const entry = options[i];
      const cb = this.optionChecks[i];
      if(!cb) continue;
      cb.setValue(entry.defaultOn);
      GameState.FeedbackMessageManager.SetFeedbackTypeEnabled(entry.option, entry.defaultOn);
    }
  }

  setDescription(strRef: number){
    this.LB_DESC.setItem(GameState.TLKManager.GetStringById(strRef)?.Value || '');
  }

}
