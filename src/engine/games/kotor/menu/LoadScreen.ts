import { GameState } from "@engine/runtime/GameState";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { GameMenu } from "@engine/gui";
import type { GUILabel, GUIProgressBar } from "@engine/gui";
import { CurrentGame } from "@engine/save/CurrentGame";
import { ModuleSaveTable } from "@engine/save/ModuleSaveTable";
import { DialogMessageEntry } from "@engine/world/DialogMessageEntry";
import { AudioEngine } from "@engine/audio/AudioEngine";
import { SoundMode } from "@core/enums/audio/SoundMode";
import { stopLoadMusic } from "@engine/audio/coverMusic";

/** loading label TLK (LoadScreen show). */
const TLK_LOADING = 42493;
/** How long a hint stays up during a long load. */
const HINT_TIME_MS = 10000;
/** saving title TLK. */
const TLK_SAVING = 42528;

/**
 * LoadScreen class.
 *
 * — progress, loadscreenhints.2da tips, background image.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file LoadScreen.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class LoadScreen extends GameMenu {

  engineMode: EngineMode = EngineMode.LOADING;
  PB_PROGRESS: GUIProgressBar;
  LBL_HINT: GUILabel;
  LBL_LOGO: GUILabel;
  /** True after show pushed SetSoundMode(4); hide pops once. */
  private soundModeHeld: boolean = false;
  LBL_LOADING: GUILabel;
  defaultTex: any;

  /** The hint on screen, until it is in the message log. */
  private unloggedHint: string = '';
  /** When the hint came up, and the module it was chosen for. */
  private hintShownAt = 0;
  private hintModule = '';

  constructor(){
    super();
    this.gui_resref = 'loadscreen';
    this.background = '1600x1200load';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.LBL_HINT.hide();
      this.defaultTex = this.tGuiPanel.getFillTexture();
      resolve();
    });
  }

  /** While the bar is under this, the hint changes every HINT_TIME_MS. */
  protected hintUntilProgress = 80;

  setProgress(val = 0) {
    this.PB_PROGRESS?.setProgress(val);
    if(!this.bVisible || !this.unloggedHint || val >= this.hintUntilProgress) return;
    if(performance.now() - this.hintShownAt < HINT_TIME_MS) return;
    this.setHintStrRef(this.nextLongLoadHint(this.hintModule));
  }

  /**
   * Set the background art and wait until it (and the rest of the screen) is
   * on the GPU, so the load screen never opens with its art still missing.
   */
  async setLoadBackground(resref: string): Promise<boolean> {
    const set = await this.applyLoadBackground(resref);
    await this.preloadTextures().catch((e) => console.error(e));
    return set;
  }

  private applyLoadBackground(resref: string): Promise<boolean> {
    return new Promise<boolean>(async (resolve) => {
      if (resref) {
        const texture = await this.loadTexture(resref);
        if (texture) {
          this.tGuiPanel.setFillTexture(texture);
          resolve(true);
          return;
        } else {
          const default_texture = await this.loadTexture(ModuleSaveTable.getDefaultLoadScreen().toLowerCase() || 'load_default');
          if(default_texture){
            this.tGuiPanel.setFillTexture(this.defaultTex = default_texture);
            resolve(true);
            return;
          }else if(this.defaultTex){
            this.tGuiPanel.setFillTexture(this.defaultTex);
            resolve(true);
            return;
          }else{
            resolve(false);
            return;
          }
        }
      } else {
        if(this.defaultTex){
          this.tGuiPanel.setFillTexture(this.defaultTex);
        }
        resolve(false);
        return;
      }
    });
  }

  /** A table cell as a number; undefined where it is blank or past the table. */
  protected hintCell(table: string, row: number, column: string): number | undefined {
    const data = GameState.TwoDAManager.datatables.get(table)?.getRowByIndex(row);
    const value = ModuleSaveTable.cell(data, column);
    if(ModuleSaveTable.isBlank(value)) return undefined;
    const number = parseInt(String(value), 10);
    return Number.isNaN(number) ? undefined : number;
  }

  /** The next gameplay hint, going back to the first after the last. */
  protected nextGameplayHint(): number {
    const party = GameState.PartyManager;
    let strRef = this.hintCell('loadscreenhints', party.GameplayHint, 'gameplayhint');
    if(strRef === undefined){
      party.GameplayHint = 0;
      strRef = this.hintCell('loadscreenhints', 0, 'gameplayhint');
      if(strRef === undefined) return 0;
    }
    party.GameplayHint = (party.GameplayHint + 1) & 0xFF;
    return strRef;
  }

  /** The next story hint. */
  protected nextStoryHint(_moduleName: string): number {
    const party = GameState.PartyManager;
    let strRef = this.hintCell('loadscreenhints', party.StoryHint, 'storyhint');
    if(strRef === undefined){
      party.StoryHint = 0;
      strRef = this.hintCell('loadscreenhints', 0, 'storyhint');
      if(strRef === undefined) return 0;
    }
    party.StoryHint = (party.StoryHint + 1) & 0xFF;
    return strRef;
  }

  /** The hint that takes over during a long load. */
  protected nextLongLoadHint(moduleName: string): number {
    return this.nextStoryHint(moduleName);
  }

  /**
   * Show the next hint for a module: a story hint when the game in progress
   * holds the module from an earlier visit, or always on loading a save, and a
   * gameplay hint otherwise. Only the counter of the kind shown moves on, and
   * saves keep both.
   */
  async showNextHint(moduleName: string = '', alwaysStory: boolean = false): Promise<void> {
    const story = alwaysStory || (
      !!moduleName && ModuleSaveTable.includeInSave(moduleName) && !!(await CurrentGame.IsModuleSaved(moduleName))
    );
    const strRef = story ? this.nextStoryHint(moduleName) : this.nextGameplayHint();
    this.hintModule = moduleName;
    this.setHintStrRef(strRef);
  }

  private setHintStrRef(strRef: number){
    this.hintShownAt = performance.now();
    this.setHintMessage(strRef ? GameState.TLKManager.GetStringById(strRef)?.Value || '' : '');
  }

  async showLoadingMessage(moduleName: string = '', alwaysStory: boolean = false): Promise<void> {
    this.LBL_LOADING?.setText(
      GameState.TLKManager.GetStringById(TLK_LOADING)?.Value
      || GameState.TLKManager.TLKStrings?.[TLK_LOADING]?.Value
      || ''
    );
    await this.showNextHint(moduleName, alwaysStory);
  }

  async showSavingMessage(moduleName: string = ''): Promise<void> {
    this.LBL_LOADING?.setText(
      GameState.TLKManager.GetStringById(TLK_SAVING)?.Value
      || GameState.TLKManager.TLKStrings?.[TLK_SAVING]?.Value
      || ''
    );
    this.setProgress(0);
    await this.showNextHint(moduleName);
  }

  setHintMessage(message: string = ''){
    this.unloggedHint = message;
    this.LBL_HINT.setText(message);
    if(message){
      this.LBL_HINT.show();
    }else{
      this.LBL_HINT.hide();
    }
  }

  show() {
    super.show();
    this.setProgress(0);
    GameState.FadeOverlayManager.plane.visible = false;
    // ShowLoadScreen: SetSoundMode(4) (or 3) → PauseAllSounds
    AudioEngine.SetSoundMode(SoundMode.PAUSE_GUI, 0);
    this.soundModeHeld = true;
  }

  hide() {
    // The message log keeps the hint once the screen goes away.
    if(this.bVisible && this.unloggedHint){
      GameState.DialogMessageManager.AddEntry(new DialogMessageEntry('', this.unloggedHint));
      this.unloggedHint = '';
    }
    super.hide();
    GameState.FadeOverlayManager.plane.visible = true;
    this.setProgress(0);
    stopLoadMusic();
    // StartSounds / load complete: SetSoundMode(0)
    if(this.soundModeHeld){
      AudioEngine.SetSoundMode(SoundMode.POP, 0);
      this.soundModeHeld = false;
    }
  }

}
