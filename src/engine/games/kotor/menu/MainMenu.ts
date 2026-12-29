import { AudioLoader } from "@engine/audio/AudioLoader";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { GameModels } from "@engine/render/gpu/GameModels";
import { CurrentGame } from "@engine/save/CurrentGame";
import { MenuSaveLoadMode } from "@core/enums/gui/MenuSaveLoadMode";
import { GameState } from "@engine/runtime/GameState";
import { GameMenu, LBL_3DView } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton } from "@engine/gui";
import { MDLLoader, TextureLoader } from "@engine/loaders";
import { OdysseyModel } from "@engine/odyssey";
import { AudioEngine } from "@engine/audio/AudioEngine";
import { ApplicationProfile } from "@core/utility/ApplicationProfile";
import { WebAppWindow } from "@core/utility/WebAppWindow";
import { ApplicationEnvironment } from "@core/enums/ApplicationEnvironment";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { SaveSpace } from "@engine/save/SaveSpace";
import { formatTlkWithCustoms } from "@engine/world/tlkTokens";

const STRREF_NO_ROOM = 47992;
const STRREF_NO_ROOM_TSL = 48737;

/** The theme starts this fade when Movies is picked, and is cut off when the list opens. */
const MOVIES_FADE_SECONDS = 2.5;
const MOVIES_DELAY_MS = 750;

/** Resolves once no textures are queued or loading. */
async function waitForTextureQueue(): Promise<void> {
  while(TextureLoader.queue.length || GameState.loadingTextures){
    if(!GameState.loadingTextures){
      GameState.loadingTextures = true;
      try{
        await TextureLoader.LoadQueue();
      }finally{
        GameState.loadingTextures = false;
      }
    }else{
      await new Promise((r) => setTimeout(r, 16));
    }
  }
}

/**
 * MainMenu class.
 *
 * The title screen: its buttons, the 3D backdrop and the theme music.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MainMenu.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MainMenu extends GameMenu {

  LB_MODULES: GUIListBox;
  LBL_3DVIEW: GUILabel;
  LBL_GAMELOGO: GUILabel;
  LBL_BW: GUILabel;
  LBL_LUCAS: GUILabel;
  LBL_MENUBG: GUILabel;
  BTN_LOADGAME: GUIButton;
  BTN_NEWGAME: GUIButton;
  BTN_MOVIES: GUIButton;
  BTN_OPTIONS: GUIButton;
  LBL_NEWCONTENT: GUILabel;
  BTN_WARP: GUIButton;
  BTN_EXIT: GUIButton;
  _3dViewModel: GpuOdysseyModel;
  _3dView: LBL_3DView;
  bgMusicBuffer: ArrayBuffer;
  bgMusicResRef: string = 'mus_theme_cult';
  private openingMovies: boolean = false;

  constructor(){
    super();
    this.gui_resref = 'mainmenu';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  /** Visible title buttons in order (New → Load → Movies → Options → Exit). */
  protected getNavButtons(): GUIButton[] {
    return [
      this.BTN_NEWGAME,
      this.BTN_LOADGAME,
      this.BTN_MOVIES,
      this.BTN_OPTIONS,
      this.BTN_EXIT,
      this.BTN_WARP,
    ].filter((b): b is GUIButton => !!b);
  }

  protected clearNavHover() {
    for(const btn of this.getNavButtons()){
      btn.onHoverOut();
    }
  }

  protected selectNavButton(btn: GUIButton) {
    this.clearNavHover();
    // Force re-apply hover even when focus is unchanged (e.g. menu show).
    if(this.selectedControl === btn){
      this.selectedControl = undefined;
    }
    this.setActiveControl(btn);
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.selectedControl = this.BTN_NEWGAME;
      this._button_a = this.BTN_NEWGAME;
      this._button_b = this.BTN_EXIT;

      this.LB_MODULES.hide();
      this.LBL_BW.hide();
      this.LBL_LUCAS.hide();
      this.LBL_NEWCONTENT.hide();
      this.BTN_WARP.setText('Multiplayer');
      this.BTN_WARP.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuMultiplayer.open();
      });

      this.BTN_NEWGAME.addEventListener('click', (e) => {
        e.stopPropagation();
        GameState.CharGenManager.Start();
      });

      this.BTN_LOADGAME.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuSaveLoad.mode = MenuSaveLoadMode.LOADGAME;
        this.manager.MenuSaveLoad.open();
      });

      this.BTN_MOVIES.addEventListener('click', (e) => {
        e.stopPropagation();
        void this.openMovies();
      });

      this.BTN_OPTIONS.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MainOptions.open();
      });

      this.BTN_EXIT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onExitPicked();
      });

      MDLLoader.loader.load('mainmenu').then((mdl: OdysseyModel) => {
        this.tGuiPanel.hideFill();
        this._3dView = new LBL_3DView();
        this._3dView.setControl(this.LBL_3DVIEW);
        this._3dView.visible = true;
        this.LBL_3DVIEW.setFillTarget(this._3dView.textureName);
        this.LBL_3DVIEW.setFillOpaque(true);

        GameModels.create(mdl, {
          context: this._3dView
        }).then((model: GpuOdysseyModel) => {
          this._3dViewModel = model;

          this._3dView.camera.position.copy(model.camerahook.position);
          this._3dView.camera.quaternion.copy(model.camerahook.quaternion);

          this._3dView.addModel(this._3dViewModel);
          TextureLoader.LoadQueue().then(() => {
            this._3dViewModel.playAnimation(0, true);
            this._3dViewModel.update(1.0);
            resolve();
          }).catch(() => resolve());
        }).catch(() => resolve());
      }).catch(() => resolve());
    });
  }

  /** The theme fades for a moment before the list opens; it starts again on the way back. */
  protected openMovies(): Promise<void> {
    return this.fadeThemeThen(() => this.manager.MainMovies.open());
  }

  protected async fadeThemeThen(open: () => void): Promise<void> {
    if(this.openingMovies) return;
    this.openingMovies = true;
    const music = AudioEngine.GetAudioEngine().areaMusicDayAudioEmitter;
    void music.fadeOutAndStop(MOVIES_FADE_SECONDS);
    await new Promise((resolve) => setTimeout(resolve, MOVIES_DELAY_MS));
    this.openingMovies = false;
    if(!this.bVisible) return;
    music.stop(false);
    open();
  }

  /** Too little room for saved games: say how much to free, then leave the game. */
  protected async checkFreeSpace(): Promise<void> {
    const missing = await SaveSpace.missingMegabytesToPlay();
    if(!(missing > 0) || !this.bVisible) return;
    const strRef = GameState.GameKey == GameEngineType.TSL ? STRREF_NO_ROOM_TSL : STRREF_NO_ROOM;
    const box = this.manager.InGameConfirm;
    box.fromString(formatTlkWithCustoms(strRef, [missing.toFixed(3)]));
    box.onOk = () => this.onExitPicked();
  }

  protected onExitPicked() {
    if (ApplicationProfile.ENV === ApplicationEnvironment.ELECTRON) {
      window.close();
    }else{
      if(WebAppWindow.exit()) return;
      alert('To exit the game in your browser, close this tab or window. For the best experience, open the game from the KotOR.js launcher so Exit Game works from the menu.');
    }
  }

  /** Get the 3D view ready for a new visit to the title screen. */
  protected async prepareScene(): Promise<void> {}

  async Start(){
    this.manager.ClearMenus();
    await this.prepareScene().catch((e) => console.error(e));
    const music = AudioLoader.LoadMusic(this.bgMusicResRef);
    // Show the menu whole: its textures finish loading first, then everything
    // appears on the same frame.
    await waitForTextureQueue();
    // Focus the button show() will, so its hover look is preloaded too.
    this.selectNavButton((this.selectedControl as GUIButton) ?? this.BTN_NEWGAME);
    // Bind the 3D view's fill to its render target so it warms up with the rest.
    this._3dView?.render(0);
    // The load screen can open without picking new art (saving, mode changes),
    // so its current art goes on the GPU now too.
    await Promise.all([
      this.preloadTextures(),
      this.manager.LoadScreen?.preloadTextures(),
    ]).catch((e) => console.error(e));
    this.open();
    try{
      const data: Uint8Array = await music;
      this.bgMusicBuffer = data.buffer as ArrayBuffer;
      if(this.isVisible()){
        AudioEngine.GetAudioEngine().setAudioBuffer('BACKGROUND_MUSIC_DAY', this.bgMusicBuffer, this.bgMusicResRef);
        AudioEngine.GetAudioEngine().areaMusicDayAudioEmitter.play(true);
      }
    }catch(e){
      console.error('Background Music not found', this.bgMusicResRef);
    }
  }

  update(delta = 0) {
    super.update(delta);
    try {
      this._3dView?.render(delta);
    } catch (e: any) {
      console.error(e);
    }
  }

  playTheme() {
    if(!this.bgMusicBuffer) return;
    AudioEngine.GetAudioEngine().setAudioBuffer('BACKGROUND_MUSIC_DAY', this.bgMusicBuffer, this.bgMusicResRef);
    AudioEngine.GetAudioEngine().areaMusicDayAudioEmitter.play(true);
  }

  show() {
    super.show();
    this.playTheme();
    GameState.AlphaTest = 0.5;
    CurrentGame.InitGameInProgressFolder(false).then(() => {});
    void this.checkFreeSpace();
    if(this.selectedControl){
      this.selectNavButton(this.selectedControl as GUIButton);
    }else{
      this.selectNavButton(this.BTN_NEWGAME);
    }
  }

  triggerControllerAPress() {
    this.pressControl(this.selectedControl);
  }

  triggerControllerBPress() {
    this.BTN_EXIT.click();
  }

  /** Escape does nothing on the main menu. */
  triggerEscapePress() {}

}
