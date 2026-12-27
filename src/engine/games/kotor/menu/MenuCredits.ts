import { AudioLoader } from "@engine/audio/AudioLoader";
import { AudioEngine } from "@engine/audio/AudioEngine";
import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUIListBox } from "@engine/gui";
import type { GUISprite } from "@engine/gui/GUIDrawState";
import { GUINode } from "@engine/gui/GUINode";
import { commitGuiTransform } from "@engine/gui/guiMatrix";
import { TwoDAObject } from "@core/resource/TwoDAObject";
import { stopEvilEndingMusic } from "@engine/audio/coverMusic";

/** How long each section takes to fade in. */
const FADE_IN_SEC = 1.0;
/** Visible hold ends at 3s from fade-cycle start when fading up. */
const FADE_HOLD_END_SEC = 3.0;
/** Next-text trigger while faded out (fadingUp == 0) at 2s. */
const FADE_NEXT_SEC = 2.0;
/** Seconds the last section takes to scroll by, whatever its length. */
const SCROLL_DURATION_SEC = 305.0;

/** The music the title screen's credits play. */
const TITLE_MUSIC = 'credits';

const CREDITS_FONT = 'fnt_credits';
/** Space between the text and each edge of the screen. */
const SCREEN_MARGIN = 40;

enum CreditsMode {
  Fade = 1,
  Scroll = 0,
}

/**
 * MenuCredits class.
 *
 * The credits: each credits.2da section fades in and out, then the last one scrolls.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuCredits.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuCredits extends GameMenu {

  LB_CREDITS: GUIListBox;

  /** Strrefs from credits.2da Name column. */
  sectionStrRefs: number[] = [];
  /** The section showing now. */
  currentIndex: number = 0;
  /** Fading sections, or scrolling the last one. */
  mode: CreditsMode = CreditsMode.Fade;
  /** Whether the section is fading in rather than out. */
  fadingUp: boolean = true;
  /** Fade / scroll accumulators. */
  fadeTimer: number = 0;
  scrollTimer: number = 0;
  /** Seconds between two one-pixel scroll steps; 0 until the text is laid out. */
  scrollInterval: number = 0;
  /** The music played over the credits. */
  musicResRef: string = TITLE_MUSIC;
  /** Black behind the text when a script asks for it. */
  private blackBackdrop: GUINode | undefined;
  private musicBuffer: ArrayBuffer | undefined;
  private musicPlaying: boolean = false;
  private closing: boolean = false;

  constructor(){
    super();
    this.gui_resref = 'credits';
    this.background = '';
    this.voidFill = false;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.loadCreditSections();
      this.layOutList();

      const dismiss = (e?: any) => {
        e?.stopPropagation?.();
        this.closeCredits();
      };

      this.LB_CREDITS?.addEventListener?.('click', dismiss);
      this.tGuiPanel?.addEventListener?.('click', dismiss);

      resolve();
    });
  }

  /** The list fills the screen less a margin, wider than its layout, in a font of its own. */
  protected layOutList() {
    const list = this.LB_CREDITS;
    const { width, height } = this.tGuiPanel.extent;
    list.setRowFont(CREDITS_FONT);
    list.setExtentLeft(SCREEN_MARGIN);
    list.setExtentTop(SCREEN_MARGIN);
    list.setExtentWidth(width - SCREEN_MARGIN * 2);
    list.setExtentHeight(height - SCREEN_MARGIN * 2);
    list.resizeControl();
    list.recalculate();
  }

  /**
   * Read each section's string from credits.2da's Name column.
   */
  protected loadCreditSections() {
    this.sectionStrRefs = [];
    const table = GameState.TwoDAManager.datatables.get('credits');
    if(!table) return;

    for(let i = 0; i < table.RowCount; i++){
      const row = table.getRowByIndex(i);
      if(!row) continue;
      const strRef = TwoDAObject.normalizeValue(row.Name ?? row.name, 'number', 0) | 0;
      if(strRef > 0){
        this.sectionStrRefs.push(strRef);
      }
    }
  }

  protected getString(strRef: number): string {
    return GameState.TLKManager.GetStringById(strRef)?.Value
      || GameState.TLKManager.TLKStrings?.[strRef]?.Value
      || '';
  }

  protected setListOpacity(alpha: number) {
    const a = Math.max(0, Math.min(1, alpha));
    try{
      const items = this.LB_CREDITS?.children || [];
      for(const item of items){
        if(item?.text?.material?.uniforms?.opacity){
          item.text.material.uniforms.opacity.value = a;
        }
        if(typeof (item as any).opacity === 'number'){
          (item as any).opacity = a;
        }
      }
    }catch(_e){ /* ignore */ }
  }

  protected showFadeText(strRef: number) {
    const text = this.getString(strRef);
    this.LB_CREDITS.setItem(text || '');
    this.LB_CREDITS.show();
  }

  /** Show the last section between enough blank lines to start and end on an empty list. */
  protected showScrollText() {
    const list = this.LB_CREDITS;
    const blankLines = Math.floor(list.extent.height / list.getFontHeight()) + 1;
    this.scrollInterval = 0;
    this.scrollTimer = 0;
    list.scrollStepPixels = 1;
    const text = this.getString(this.sectionStrRefs[this.sectionStrRefs.length - 1]);
    // Only lines with a character in them count towards the text's height.
    list.setItem(' \n'.repeat(blankLines) + text + '\n '.repeat(blankLines));
    list.show();
    this.setListOpacity(1);
  }

  /**
   * Show the next section; the last one scrolls instead of fading.
   */
  protected setNextText() {
    const count = this.sectionStrRefs.length;
    if(count <= 0){
      this.closeCredits();
      return;
    }

    const atLast = this.currentIndex >= count - 1;
    if(atLast){
      this.mode = CreditsMode.Scroll;
      this.showScrollText();
      this.currentIndex = count;
      return;
    }

    this.mode = CreditsMode.Fade;
    this.showFadeText(this.sectionStrRefs[this.currentIndex]);
    this.currentIndex++;
  }

  /**
   * Run the credits over the game for a script. One already running goes on
   * undisturbed. The area's music plays on, its ambience stops.
   */
  startSequence(transparent: boolean, music: string) {
    const module = GameState.module;
    if(module?.creditSequenceInProgress) return;
    if(module) module.creditSequenceInProgress = true;
    this.musicResRef = music;
    this.keepsGameSound = true;
    this.showBlackBackdrop(!transparent);
    const audio = AudioEngine.GetAudioEngine();
    audio?.ambientAudioDayEmitter?.stop();
    audio?.ambientAudioNightEmitter?.stop();
    this.open();
  }

  private showBlackBackdrop(visible: boolean) {
    if(!this.blackBackdrop){
      if(!visible) return;
      this.blackBackdrop = new GUINode();
      this.blackBackdrop.userData.guiSprite = {
        texture: null, color: { r: 0, g: 0, b: 0 }, opacity: 1,
        minX: -5000, maxX: 5000, minY: -5000, maxY: 5000,
      } satisfies GUISprite;
      this.blackBackdrop.position.z = -5;
      commitGuiTransform(this.blackBackdrop);
      this.menuGroup.add(this.blackBackdrop);
    }
    this.blackBackdrop.renderOrder = this.renderOrderBias - 5;
    this.blackBackdrop.visible = visible;
  }

  refreshBackgroundRenderOrders() {
    super.refreshBackgroundRenderOrders();
    if(this.blackBackdrop) this.blackBackdrop.renderOrder = this.renderOrderBias - 5;
  }

  close() {
    super.close();
    if(!this.keepsGameSound) return;
    // Back to what the title screen shows.
    this.keepsGameSound = false;
    this.musicResRef = TITLE_MUSIC;
    this.showBlackBackdrop(false);
    if(GameState.module) GameState.module.creditSequenceInProgress = false;
  }

  protected async startCreditsMusic() {
    this.musicPlaying = false;
    if(!this.musicResRef) return;
    try{
      const data = await AudioLoader.LoadMusic(this.musicResRef);
      if(!this.bVisible) return;
      this.musicBuffer = data.buffer as ArrayBuffer;
      AudioEngine.GetAudioEngine().setAudioBuffer('BACKGROUND_MUSIC_DAY', this.musicBuffer, this.musicResRef);
      AudioEngine.GetAudioEngine().areaMusicDayAudioEmitter.play();
      this.musicPlaying = true;
    }catch(_e){
      this.musicPlaying = false;
    }
  }

  /** The music ends with the credits; the title music they covered comes back. */
  protected stopCreditsMusic() {
    if(!this.musicPlaying) return;
    this.musicPlaying = false;
    AudioEngine.GetAudioEngine().areaMusicDayAudioEmitter.stop(false);
    const title = this.manager?.MainMenu;
    if(title && this.manager.activeMenus.includes(title)) title.playTheme();
  }

  hide() {
    super.hide();
    this.stopCreditsMusic();
    stopEvilEndingMusic();
  }

  show() {
    super.show();
    this.closing = false;
    this.loadCreditSections();
    this.currentIndex = 0;
    this.fadeTimer = 0;
    this.scrollTimer = 0;
    this.fadingUp = true;

    if(this.sectionStrRefs.length < 2){
      this.mode = CreditsMode.Scroll;
      this.showScrollText();
    }else{
      this.mode = CreditsMode.Fade;
      this.setNextText();
      this.setListOpacity(0);
    }

    this.startCreditsMusic();
  }

  update(delta = 0) {
    super.update(delta);
    if(this.closing) return;

    if(this.mode === CreditsMode.Fade){
      this.updateFading(delta);
    }else{
      this.updateScrolling(delta);
    }
  }

  /** Fade the section in, hold it, fade it out, then show the next. */
  protected updateFading(delta: number) {
    this.fadeTimer += delta;
    if(this.fadeTimer >= FADE_IN_SEC){
      if(!this.fadingUp){
        this.setListOpacity(0);
        if(this.fadeTimer >= FADE_NEXT_SEC){
          this.fadeTimer = this.fadeTimer - FADE_NEXT_SEC;
          while(this.fadeTimer >= FADE_NEXT_SEC) this.fadeTimer -= FADE_NEXT_SEC;
          this.fadingUp = true;
          this.setNextText();
          if(this.mode === CreditsMode.Scroll) return;
          this.setListOpacity(0);
        }
      }else{
        this.setListOpacity(1);
        if(this.fadeTimer >= FADE_HOLD_END_SEC){
          this.fadeTimer = this.fadeTimer % FADE_HOLD_END_SEC;
          this.fadingUp = false;
        }
      }
    }else{
      const alpha = this.fadingUp ? this.fadeTimer : (1.0 - this.fadeTimer);
      this.setListOpacity(alpha);
    }
  }

  /** Scroll the last section, then close once the music ends. */
  protected updateScrolling(delta: number) {
    const lb = this.LB_CREDITS;
    // The text's height is known once the list has laid it out.
    if(!lb || lb.bitFlags.layoutDirty) return;
    if(!this.scrollInterval) this.scrollInterval = SCROLL_DURATION_SEC / Math.max(1, lb.itemHeight);

    if(lb.scroll >= lb.maxScroll){
      // waits for music end, then closes the panel chain.
      const emitter = AudioEngine.GetAudioEngine().areaMusicDayAudioEmitter;
      if(!this.musicPlaying || !emitter?.playing){
        this.closeCredits();
      }
      return;
    }

    this.scrollTimer += delta;
    while(this.scrollTimer >= this.scrollInterval){
      this.scrollTimer -= this.scrollInterval;
      lb.scrollDown();
      if(lb.scroll >= lb.maxScroll) break;
    }
  }

  protected closeCredits() {
    if(this.closing) return;
    this.closing = true;
    this.close();
  }

  triggerControllerAPress() {
    this.closeCredits();
  }

  triggerControllerBPress() {
    this.closeCredits();
  }

}
