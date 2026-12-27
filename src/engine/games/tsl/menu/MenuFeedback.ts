import type { GUILabel, GUIListBox, GUIButton } from "@engine/gui";
import { FeedbackOption } from "@engine/enums/engine/FeedbackOption";
import { MenuFeedback as K1_MenuFeedback } from "@engine/games/kotor/menu/MenuFeedback";

/**
 * TSL's feedback options: each row's label, description, setting and default.
 * Eight rows — no Use Small Fonts (K1-only).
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
  { label: 48693, desc: 48700, ini: 'Game Options.Hide InGame GUI', option: FeedbackOption.HideQuickMenuButtons, defaultOn: false },
  { label: 48696, desc: 48703, ini: 'Game Options.Enable Tooltips', option: FeedbackOption.EnableToolTips, defaultOn: true },
];

/**
 * MenuFeedback class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuFeedback.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuFeedback extends K1_MenuFeedback {

  declare LBL_TITLE: GUILabel;
  declare LB_DESC: GUIListBox;
  declare LB_OPTIONS: GUIListBox;
  declare LBL_BAR1: GUILabel;
  declare LBL_BAR2: GUILabel;
  declare LBL_BAR3: GUILabel;
  declare BTN_BACK: GUIButton;
  declare BTN_DEFAULT: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'optfeedback_p';
    this.background = 'blackfill';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(skipInit);
    this.BTN_DEFAULT?.growToText(3);
  }

  protected getFeedbackOptions() {
    return FEEDBACK_OPTIONS;
  }

}
