import { GameState } from "@engine/runtime/GameState";
import { AudioEngine } from "@engine/audio/AudioEngine";
import { AudioLoader } from "@engine/audio/AudioLoader";
import { GameMenu } from "@engine/gui/GameMenu";
import type { PadControlGlyph } from "@engine/gui/GameMenu";
import type { GUILabel, GUIButton, GUIListBox, GUISlider } from "@engine/gui";
import { GUIMusicItem } from "@engine/games/tsl/gui/GUIMusicItem";
import { TwoDAObject } from "@core/resource/TwoDAObject";
import { setGuiControlExtent } from "@engine/gui/guiLayoutEdit";

/** The caption of the unlocked-songs label. */
const TLK_UNLOCKED = 48556;

/** How tall a song's row is, whatever the layout says. */
const SONG_ROW_HEIGHT = 36;

interface MusicItem {
  filename: string;
  strrefname: number;
  unlockplanet: number;
  /** Index among unlocked songs (0-based). */
  listIndex: number;
}

/**
 * MainMusic class.
 *
 * TSL's music player: the songs of each planet the player has unlocked,
 * with Play, Loop, Stop, Next and a volume slider.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MainMusic.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MainMusic extends GameMenu {

  declare LBL_MUSIC_TITLE: GUILabel;
  declare BTN_LOOP: GUIButton;
  declare BTN_STOP: GUIButton;
  declare BTN_NEXT: GUIButton;
  declare BTN_PLAY: GUIButton;
  declare LBL_BAR1: GUILabel;
  declare LBL_BAR2: GUILabel;
  declare LBL_BAR3: GUILabel;
  declare LBL_UNLOCKED: GUILabel;
  declare LBL_TRACKNAME: GUILabel;
  declare LBL_TRACKNUM: GUILabel;
  declare BTN_BACK: GUIButton;
  declare LB_MUSIC: GUIListBox;
  declare SLI_VOLUME: GUISlider;

  selected: MusicItem | undefined;
  selectedIndex = 0;
  loop: boolean = false;
  /** Planet unlock flags 0..10 from Game Options.UnlockedPlanetSongs; planet 0 always unlocked. */
  unlockedPlanets: boolean[] = [];
  musicList: MusicItem[] = [];
  /** Counts songs asked for, so one that loads late does not start. */
  private playRequest = 0;
  /** A song was started and not stopped: when it runs out the next one follows. */
  private songStarted = false;

  constructor(){
    super();
    this.gui_resref = 'titlemusic_p';
    this.background = 'blackfill';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      setGuiControlExtent(this.LB_MUSIC.protoItem.control, { height: SONG_ROW_HEIGHT });
      this.LB_MUSIC.setProtoBuilder(GUIMusicItem);

      this.loadUnlockedPlanets();
      this.populateSongList();

      this.LBL_TRACKNAME.setText('');
      this.LBL_UNLOCKED?.setText(GameState.TLKManager.GetStringById(TLK_UNLOCKED).Value || '');

      this.LB_MUSIC.onSelected = (node: MusicItem) => {
        this.onSongPicked(node);
      };

      // A double click on a song plays it.
      this.LB_MUSIC.onActivated = (node: MusicItem) => {
        this.onSongPicked(node);
        this.onPlayPicked();
      };

      this.BTN_PLAY.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onPlayPicked();
      });

      this.BTN_STOP.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onStopPicked();
      });

      this.BTN_NEXT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onNextPicked();
      });

      this.BTN_BACK.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
      this._button_b = this.BTN_BACK;

      this.BTN_LOOP.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onLoopPicked();
      });

      // The slider sets the music volume (0 to 100).
      this.SLI_VOLUME.attachINIProperty('Sound Options.Music Volume');
      this.SLI_VOLUME.onValueChanged = (value: number) => {
        value = Math.min(1, Math.max(0, value));
        AudioEngine.GAIN_MUSIC = value;
        GameState.iniConfig.setProperty('Sound Options.Music Volume', Math.round(value * 100));
      };

      resolve();
    });
  }

  /**
   * Read which planets' songs are unlocked; the first planet's always are.
   */
  loadUnlockedPlanets(): void {
    const raw = GameState.iniConfig.getProperty('Game Options.UnlockedPlanetSongs');
    const mask = parseInt(String(raw ?? '0'), 10) || 0;
    this.unlockedPlanets = [];
    for(let i = 0; i < 11; i++){
      this.unlockedPlanets[i] = (mask & (1 << i)) !== 0;
    }
    this.unlockedPlanets[0] = true;
  }

  /**
   * List each musictable.2da song whose planet is unlocked.
   */
  populateSongList(): void {
    this.musicList = [];
    const table = GameState.TwoDAManager.datatables.get('musictable');
    if(!table){
      this.LB_MUSIC.setItems([]);
      return;
    }

    for(let i = 0; i < table.RowCount; i++){
      const row = table.getRowByIndex(i);
      const filename = TwoDAObject.normalizeValue(row.filename ?? row.FileName, 'string', '');
      const strrefname = TwoDAObject.normalizeValue(row.strrefname ?? row.StrrefName, 'number', -1);
      const unlockplanet = TwoDAObject.normalizeValue(row.unlockplanet ?? row.UnlockPlanet, 'number', -1);
      if(unlockplanet < 0 || unlockplanet >= 11) continue;
      if(!this.unlockedPlanets[unlockplanet]) continue;
      this.musicList.push({
        filename,
        strrefname,
        unlockplanet,
        listIndex: this.musicList.length,
      });
    }

    this.LB_MUSIC.setItems(this.musicList);
  }

  /**
   * Select a song and show its "number/total". The name on show is the one being played.
   */
  onSongPicked(node: MusicItem): void {
    if(!node) return;
    this.selected = node;
    this.selectedIndex = this.musicList.indexOf(node);
    if(this.selectedIndex < 0) this.selectedIndex = 0;
    this.LBL_TRACKNUM.setText(`${this.selectedIndex + 1}/${this.musicList.length}`);
  }

  /**
   * Play the selected song, fading out whatever is playing.
   */
  async onPlayPicked(): Promise<void> {
    if(!this.musicList.length || !this.selected) return;
    const song = this.selected;
    const request = ++this.playRequest;
    this.songStarted = false;
    try{
      const engine = AudioEngine.GetAudioEngine();
      if(engine.areaMusicDayAudioEmitter.playing){
        await this.stopMusic();
      }
      const data = await AudioLoader.LoadMusic(song.filename);
      // Another song was picked, or the screen closed, while this one loaded.
      if(request !== this.playRequest) return;
      engine.setAudioBuffer('BACKGROUND_MUSIC_DAY', data.buffer as ArrayBuffer, song.filename);
      await engine.areaMusicDayAudioEmitter.play(this.loop);
      if(request !== this.playRequest) return;
      this.songStarted = engine.areaMusicDayAudioEmitter.playing;
      this.LBL_TRACKNAME.setText(GameState.TLKManager.GetStringById(song.strrefname).Value || '');
    }catch(e){
      console.error('MainMusic: Background Music not found', song.filename, e);
    }
  }

  /**
   * Toggle looping; Loop pulses while it is on.
   */
  onLoopPicked(): void {
    this.loop = !this.loop;
    this.BTN_LOOP.pulsing = this.loop;
    const emitter = AudioEngine.GetAudioEngine().areaMusicDayAudioEmitter;
    if(emitter.node){
      emitter.node.loop = this.loop;
    }
  }

  /**
   * Fade the song out over half a second and clear its name.
   */
  async onStopPicked(): Promise<void> {
    const emitter = AudioEngine.GetAudioEngine().areaMusicDayAudioEmitter;
    if(!this.musicList.length || !emitter.playing) return;
    await this.stopMusic();
  }

  async stopMusic(): Promise<void> {
    this.songStarted = false;
    const emitter = AudioEngine.GetAudioEngine().areaMusicDayAudioEmitter;
    if(emitter.playing){
      await emitter.fadeOutAndStop(0.5);
    }else{
      emitter.stop(false);
    }
    this.LBL_TRACKNAME.setText('');
  }

  /**
   * Select the next song (wrapping round) and play it.
   */
  async onNextPicked(): Promise<void> {
    if(!this.musicList.length) return;
    if(!this.selected){
      this.selectedIndex = 0;
    }else{
      this.selectedIndex++;
      if(this.selectedIndex >= this.musicList.length){
        this.selectedIndex = 0;
      }
    }
    const next = this.musicList[this.selectedIndex];
    this.LB_MUSIC.selectItem(next);
    this.onSongPicked(next);
    await this.onPlayPicked();
  }

  update(delta: number = 0){
    super.update(delta);
    if(!this.songStarted || this.loop) return;
    if(AudioEngine.GetAudioEngine().areaMusicDayAudioEmitter.playing) return;
    void this.onNextPicked();
  }

  /** Every visit starts with Loop off and the volume as it is now. */
  show(){
    super.show();
    this.loop = false;
    this.BTN_LOOP.pulsing = false;
    this.SLI_VOLUME.setValue(AudioEngine.GAIN_MUSIC);
    this.loadUnlockedPlanets();
    this.populateSongList();
    // The list opens on its first song, which fills in the track number.
    const first = this.musicList[0];
    if(first){
      this.LB_MUSIC.selectItem(first);
      this.onSongPicked(first);
    }
  }

  /** The song stops at once, so the title music the main menu starts next is not faded out with it. */
  close(){
    this.playRequest++;
    this.songStarted = false;
    AudioEngine.GetAudioEngine().areaMusicDayAudioEmitter.stop(false);
    this.LBL_TRACKNAME.setText('');
    super.close();
  }

  /** X toggles Loop. */
  triggerControllerXPress() {
    this.BTN_LOOP?.click();
  }

  /** Y stops the song. */
  triggerControllerYPress() {
    this.BTN_STOP?.click();
  }

  /** Pad button symbols: A Play, B Back, X Loop, Y Stop. */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    this.addPadGlyph(glyphs, 'a', this.BTN_PLAY);
    this.addPadGlyph(glyphs, 'x', this.BTN_LOOP);
    this.addPadGlyph(glyphs, 'y', this.BTN_STOP);
    return glyphs;
  }

}
