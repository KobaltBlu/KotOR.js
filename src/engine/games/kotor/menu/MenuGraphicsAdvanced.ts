import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton, GUICheckBox } from "@engine/gui";
import { TextureLoader } from "@engine/loaders/TextureLoader";
import { TextureLoaderState } from "@engine/loaders/TextureLoaderState";
import { ModuleLoadCoordinator } from '@engine/runtime/ModuleLoadCoordinator';
import { GameLoop } from '@engine/runtime/GameLoop';
import { frameBufferEffectsEnabled } from "@engine/render/shaders/pass/FrameBufferEffectGates";
import { OdysseyLightSettings } from "@engine/render/OdysseyLightSettings";
import { ANTI_ALIAS_MODES, DEFAULT_ANTI_ALIAS, INI_ANTI_ALIASING, normalizeAntiAliasMode } from "@engine/render/gpu/antiAliasOption";
import type { GFFObject } from "@core/resource/GFFObject";
import {
  cloneGuiControl,
  findGuiControl,
  getGuiControlExtent,
  getGuiControlsField,
  getMaxGuiControlId,
  insertGuiMoveToBelow,
  setGuiControlExtent,
  setGuiControlId,
  setGuiControlTag,
  setGuiControlText,
} from "@engine/gui/guiLayoutEdit";
import { normalizeAnisotropy } from "@engine/runtime/iniStartupOptions";

/** graphics advanced options description TLKs (K1). */
const TLK_SOFT_SHADOWS = 47953;
const TLK_FRAME_BUFFER = 47957;
const TLK_ANISOTROPY = 47961;
const TLK_VSYNC = 47969;
const TLK_ANTI_ALIAS = 47971;
const TLK_TEX_QUAL = 47965;

/** SetAntiAliasText display TLKs keyed by sample count (K1). */
const TLK_AA_OFF = 47996;
const TLK_AA_2X = 47997;
const TLK_AA_4X = 47999;
const TLK_AA_6X = 49124;
const TLK_AA_8X = 49125;

/** SetAnisotropyText display TLKs keyed by anisotropy level (K1). */
const TLK_ANISO_1X = 49079;
const TLK_ANISO_2X = 49080;
const TLK_ANISO_4X = 49081;
const TLK_ANISO_8X = 49082;
const TLK_ANISO_16X = 49083;


const INI_TEXTURE_QUALITY = 'Graphics Options.Texture Quality';
const INI_ANISOTROPY = 'Graphics Options.Anisotropy';
const INI_FRAME_BUFFER = 'Graphics Options.Frame Buffer';
const INI_VSYNC = 'Graphics Options.V-Sync';
const INI_SOFT_SHADOWS = 'Graphics Options.Soft Shadows';
const INI_SHADOWS = 'Graphics Options.Shadows';

/** Code-only button (no stock control or TLK) that opens the Enhanced Graphics menu. */
export const ENHANCED_GRAPHICS_BUTTON_TEXT = 'Enhanced Graphics';
export const ENHANCED_GRAPHICS_DESC = 'Graphics features the original game does not have: volumetric fog, enhanced water and more. Each is off by default, keeping the original look.';
const ENHANCED_GRAPHICS_TAG = 'BTN_ENHANCED';
const OPTION_CHECKBOXES = ['CB_FRAMEBUFF', 'CB_SOFTSHADOWS', 'CB_VSYNC'];

/** The advanced graphics defaults. */
export interface AdvancedGraphicsDefaults {
  frameBuffer: number;
  anisotropy: number;
  textureQuality: number;
  vSync: number;
  antiAlias: number;
  softShadows: number;
}
const DEFAULTS: AdvancedGraphicsDefaults = {
  frameBuffer: 1, anisotropy: 1, textureQuality: 0, vSync: 0, antiAlias: DEFAULT_ANTI_ALIAS, softShadows: 1,
};

/**
 * MenuGraphicsAdvanced class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * (optgraphicsadv).
 *
 * @file MenuGraphicsAdvanced.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuGraphicsAdvanced extends GameMenu {

  LBL_TITLE: GUILabel;
  LB_DESC: GUIListBox;
  BTN_DEFAULT: GUIButton;
  BTN_CANCEL: GUIButton;
  BTN_BACK: GUIButton;
  BTN_ANTIALIAS: GUIButton;
  BTN_ANTIALIASLEFT: GUIButton;
  BTN_ANTIALIASRIGHT: GUIButton;
  BTN_ANISOTROPY: GUIButton;
  BTN_ANISOTROPYLEFT: GUIButton;
  BTN_ANISOTROPYRIGHT: GUIButton;
  BTN_TEXQUAL: GUIButton;
  BTN_TEXQUALLEFT: GUIButton;
  BTN_TEXQUALRIGHT: GUIButton;
  CB_FRAMEBUFF: GUICheckBox;
  CB_VSYNC: GUICheckBox;
  CB_SOFTSHADOWS: GUICheckBox;
  BTN_ENHANCED?: GUIButton;

  /** Draft values edited in-panel; applied on Back (SetNewOptions). */
  private draftTextureQuality = DEFAULTS.textureQuality;
  private draftAnisotropy = DEFAULTS.anisotropy;
  private draftAntiAlias = DEFAULTS.antiAlias;
  draftFrameBuffer = DEFAULTS.frameBuffer;
  private draftVSync = DEFAULTS.vSync;
  private draftSoftShadows = DEFAULTS.softShadows;
  /** When true, Back/close skips SetNewOptions (OnDiscardChanges). */
  private discardChanges = false;

  constructor(){
    super();
    this.gui_resref = 'optgraphicsadv';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  /**
   * Add the Enhanced Graphics button: a copy of the Default button, one row
   * below the lowest option checkbox and in its column, next after it in the
   * pad order.
   */
  protected onMenuGFFLoaded(gff: GFFObject): void {
    const controls = getGuiControlsField(gff);
    const rows = OPTION_CHECKBOXES
      .map((tag) => findGuiControl(gff, tag))
      .filter((control) => !!control)
      .sort((a, b) => getGuiControlExtent(a).top - getGuiControlExtent(b).top);
    if(!controls || !rows.length) return;

    const template = findGuiControl(gff, 'BTN_DEFAULT');
    if(!template || findGuiControl(gff, ENHANCED_GRAPHICS_TAG)) return;
    const last = rows[rows.length - 1];
    const lastExtent = getGuiControlExtent(last);
    const pitch = rows.length > 1
      ? lastExtent.top - getGuiControlExtent(rows[rows.length - 2]).top
      : lastExtent.height + 4;
    const button = cloneGuiControl(template);
    setGuiControlTag(button, ENHANCED_GRAPHICS_TAG);
    setGuiControlId(button, getMaxGuiControlId(gff) + 1);
    setGuiControlText(button, ENHANCED_GRAPHICS_BUTTON_TEXT);
    setGuiControlExtent(button, { left: lastExtent.left, width: lastExtent.width, top: lastExtent.top + pitch });
    controls.addChildStruct(button);
    insertGuiMoveToBelow(gff, button, last);
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.BTN_ANTIALIASLEFT.border.dimension = 0;
      this.BTN_ANISOTROPYLEFT.border.dimension = 0;
      this.BTN_TEXQUALLEFT.border.dimension = 0;

      this.tGuiPanel.widget.add(this.BTN_TEXQUALLEFT.createControl());
      this.tGuiPanel.widget.add(this.BTN_ANISOTROPYLEFT.createControl());
      this.tGuiPanel.widget.add(this.BTN_ANTIALIASLEFT.createControl());

      this.BTN_BACK.addEventListener('click', (e) => {
        e.stopPropagation();
        this.commitAndClose();
      });
      this._button_b = this.BTN_BACK;

      if(this.BTN_CANCEL){
        this.BTN_CANCEL.addEventListener('click', (e) => {
          e.stopPropagation();
          this.discardChanges = true;
          this.close();
        });
      }

      this.BTN_DEFAULT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.resetToDefaults();
      });

      this.BTN_TEXQUALLEFT.addEventListener('click', (e) => {
        e.stopPropagation();
        if(this.draftTextureQuality > 0){
          this.draftTextureQuality--;
          this.updateTextureQualityLabel();
          this.playStepSound();
        }
      });

      this.BTN_TEXQUALRIGHT.addEventListener('click', (e) => {
        e.stopPropagation();
        if(this.draftTextureQuality < this.getMaxTextureQuality()){
          this.draftTextureQuality++;
          this.updateTextureQualityLabel();
          this.playStepSound();
        }
      });

      this.BTN_ANTIALIASLEFT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.stepAntiAlias(-1);
      });

      this.BTN_ANTIALIASRIGHT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.stepAntiAlias(1);
      });

      this.BTN_ANISOTROPYLEFT.addEventListener('click', (e) => {
        e.stopPropagation();
        if(this.draftAnisotropy > 1){
          this.draftAnisotropy = Math.max(1, Math.floor(this.draftAnisotropy / 2));
          this.updateAnisotropyLabel();
          this.playStepSound();
        }
      });

      this.BTN_ANISOTROPYRIGHT.addEventListener('click', (e) => {
        e.stopPropagation();
        const maxAniso = this.getMaxAnisotropy();
        if(this.draftAnisotropy < maxAniso && this.draftAnisotropy < 16){
          this.draftAnisotropy = this.draftAnisotropy * 2;
          this.updateAnisotropyLabel();
          this.playStepSound();
        }
      });

      this.CB_FRAMEBUFF.onValueChanged = (value: any) => {
        this.draftFrameBuffer = Number(value) ? 1 : 0;
      };
      this.CB_SOFTSHADOWS.onValueChanged = (value: any) => {
        this.draftSoftShadows = Number(value) ? 1 : 0;
      };
      this.CB_VSYNC.onValueChanged = (value: any) => {
        this.draftVSync = Number(value) ? 1 : 0;
      };
      if(this.BTN_ENHANCED){
        this.BTN_ENHANCED.addEventListener('click', (e) => {
          e.stopPropagation();
          this.manager.MenuEnhancedGraphics?.open();
        });
        this.BTN_ENHANCED.addEventListener('hover', () => this.setDescriptionText(ENHANCED_GRAPHICS_DESC));
      }

      this.BTN_ANTIALIAS.addEventListener('hover', () => this.setDescription(this.getDescAntiAlias()));
      this.BTN_ANTIALIASLEFT.addEventListener('hover', () => this.setDescription(this.getDescAntiAlias()));
      this.BTN_ANTIALIASRIGHT.addEventListener('hover', () => this.setDescription(this.getDescAntiAlias()));
      this.BTN_TEXQUAL.addEventListener('hover', () => this.setDescription(this.getDescTexQual()));
      this.BTN_TEXQUALLEFT.addEventListener('hover', () => this.setDescription(this.getDescTexQual()));
      this.BTN_TEXQUALRIGHT.addEventListener('hover', () => this.setDescription(this.getDescTexQual()));
      this.BTN_ANISOTROPY.addEventListener('hover', () => this.setDescription(this.getDescAnisotropy()));
      this.BTN_ANISOTROPYLEFT.addEventListener('hover', () => this.setDescription(this.getDescAnisotropy()));
      this.BTN_ANISOTROPYRIGHT.addEventListener('hover', () => this.setDescription(this.getDescAnisotropy()));
      this.CB_FRAMEBUFF.addEventListener('hover', () => this.setDescription(this.getDescFrameBuffer()));
      this.CB_SOFTSHADOWS.addEventListener('hover', () => this.setDescription(this.getDescSoftShadows()));
      this.CB_VSYNC.addEventListener('hover', () => this.setDescription(this.getDescVSync()));

      resolve();
    });
  }

  show() {
    super.show();
    this.discardChanges = false;
    this.setupOptions();
    this.setDescription(this.getDescAntiAlias());
  }

  close() {
    if(!this.discardChanges){
      this.applyNewOptions();
    }
    this.discardChanges = false;
    super.close();
  }

  /** Load the saved settings into the controls, to edit before applying. */
  setupOptions(){
    this.draftTextureQuality = this.readIniNumber(INI_TEXTURE_QUALITY, this.getDefaults().textureQuality);
    this.draftAnisotropy = this.normalizeAnisotropy(
      this.readIniNumber(INI_ANISOTROPY, this.getDefaults().anisotropy)
    );
    this.draftAntiAlias = this.normalizeAntiAlias(
      this.readIniNumber(INI_ANTI_ALIASING, this.getDefaults().antiAlias)
    );
    this.draftFrameBuffer = this.readIniNumber(INI_FRAME_BUFFER, this.getDefaults().frameBuffer) ? 1 : 0;
    this.draftVSync = this.readIniNumber(INI_VSYNC, this.getDefaults().vSync) ? 1 : 0;
    this.draftSoftShadows = this.readIniNumber(INI_SOFT_SHADOWS, this.getDefaults().softShadows) ? 1 : 0;

    this.CB_FRAMEBUFF.setValue(!!this.draftFrameBuffer);
    this.CB_VSYNC.setValue(!!this.draftVSync);
    this.CB_SOFTSHADOWS.setValue(!!this.draftSoftShadows);

    this.updateTextureQualityLabel();
    this.updateAntiAliasLabel();
    this.updateAnisotropyLabel();
  }

  protected getDefaults(): AdvancedGraphicsDefaults {
    return DEFAULTS;
  }

  /** Default: put the settings back to their defaults. They are stored at once, so Cancel keeps them. */
  resetToDefaults(){
    const defaults = this.getDefaults();
    this.setFrameBuffer(defaults.frameBuffer);
    GameState.iniConfig.setProperty(INI_ANISOTROPY, defaults.anisotropy);
    GameState.iniConfig.setProperty(INI_TEXTURE_QUALITY, defaults.textureQuality);
    GameState.iniConfig.setProperty(INI_VSYNC, defaults.vSync);
    GameState.iniConfig.setProperty(INI_ANTI_ALIASING, defaults.antiAlias);
    GameState.iniConfig.setProperty(INI_SOFT_SHADOWS, defaults.softShadows);
    this.setupOptions();
  }

  /** Store Frame Buffer Effects; party members in stealth change their looks with it. */
  private setFrameBuffer(value: number | boolean){
    const before = frameBufferEffectsEnabled(GameState.iniConfig);
    GameState.iniConfig.setProperty(INI_FRAME_BUFFER, value);
    if(frameBufferEffectsEnabled(GameState.iniConfig) === before) return;
    for(const member of GameState.PartyManager.party) member.stealthVisuals.refreshField();
  }

  /** SetNewOptions + INI persistence on accept. */
  applyNewOptions(){
    GameState.iniConfig.setProperty(INI_ANTI_ALIASING, this.draftAntiAlias);
    GameState.iniConfig.setProperty(INI_TEXTURE_QUALITY, this.draftTextureQuality);
    this.setFrameBuffer(this.draftFrameBuffer);
    GameState.iniConfig.setProperty(INI_ANISOTROPY, this.draftAnisotropy);
    GameState.iniConfig.setProperty(INI_VSYNC, this.draftVSync);
    GameState.iniConfig.setProperty(INI_SOFT_SHADOWS, this.draftSoftShadows);
    // SetNewOptions forces Shadows on when Soft Shadows is enabled.
    if(this.draftSoftShadows){
      GameState.iniConfig.setProperty(INI_SHADOWS, 1);
    }

    GameLoop.applyVSyncOption();

    if(this.draftAnisotropy != TextureLoader.Anisotropy){
      TextureLoader.Anisotropy = this.draftAnisotropy;
      TextureLoader.onAnisotropyChanged();
    }

    if(this.draftTextureQuality != TextureLoaderState.TextureQuality){
      TextureLoaderState.TextureQuality = this.draftTextureQuality;
      void ModuleLoadCoordinator.ReloadTextures();
    }

    OdysseyLightSettings.applyVideoQualityLimits(GameState);
    void GameState.iniConfig.save();

    // Reload the controls once the box over this screen closes.
    const parent = this.manager?.MenuGraphics;
    if(parent?.CB_SHADOWS){
      parent.CB_SHADOWS.setValue(GameState.iniConfig.getProperty(INI_SHADOWS) == 1);
    }
    if(parent?.CB_GRASS){
      parent.CB_GRASS.setValue(GameState.iniConfig.getProperty('Graphics Options.Grass') == 1);
    }
  }

  private commitAndClose(){
    this.discardChanges = false;
    this.close();
  }

  updateTextureQualityLabel() {
    const texPacks = GameState.TwoDAManager.datatables.get('texpacks');
    const quality = this.draftTextureQuality;
    const row = texPacks?.rows?.[quality];
    if(row){
      this.BTN_TEXQUAL.setText(GameState.TLKManager.GetStringById(row.strrefname)?.Value || '');
    }

    if(quality <= 0){
      this.BTN_TEXQUALLEFT.hide();
    }else{
      this.BTN_TEXQUALLEFT.show();
    }

    if(quality >= this.getMaxTextureQuality()){
      this.BTN_TEXQUALRIGHT.hide();
    }else{
      this.BTN_TEXQUALRIGHT.show();
    }
  }

  updateAntiAliasLabel(){
    const strRef = this.getAntiAliasLabelStrRef(this.draftAntiAlias);
    this.BTN_ANTIALIAS.setText(GameState.TLKManager.GetStringById(strRef)?.Value || '');

    if(this.draftAntiAlias <= 0){
      this.BTN_ANTIALIASLEFT.hide();
    }else{
      this.BTN_ANTIALIASLEFT.show();
    }

    const maxMode = this.getMaxAntiAliasMode();
    if(this.draftAntiAlias >= maxMode){
      this.BTN_ANTIALIASRIGHT.hide();
    }else{
      this.BTN_ANTIALIASRIGHT.show();
    }
  }

  updateAnisotropyLabel(){
    const strRef = this.getAnisotropyLabelStrRef(this.draftAnisotropy);
    this.BTN_ANISOTROPY.setText(GameState.TLKManager.GetStringById(strRef)?.Value || '');

    if(this.draftAnisotropy < 2){
      this.BTN_ANISOTROPYLEFT.hide();
    }else{
      this.BTN_ANISOTROPYLEFT.show();
    }

    const maxAniso = this.getMaxAnisotropy();
    if(this.draftAnisotropy >= maxAniso || this.draftAnisotropy >= 16){
      this.BTN_ANISOTROPYRIGHT.hide();
    }else{
      this.BTN_ANISOTROPYRIGHT.show();
    }
  }

  setDescriptionText(text: string){
    this.LB_DESC.setItem(text);
  }

  setDescription(strRef: number){
    this.LB_DESC.setItem(GameState.TLKManager.GetStringById(strRef)?.Value || '');
  }

  /** K1 description TLKs — TSL overrides these. */
  protected getDescAntiAlias(): number { return TLK_ANTI_ALIAS; }
  protected getDescTexQual(): number { return TLK_TEX_QUAL; }
  protected getDescAnisotropy(): number { return TLK_ANISOTROPY; }
  protected getDescFrameBuffer(): number { return TLK_FRAME_BUFFER; }
  protected getDescSoftShadows(): number { return TLK_SOFT_SHADOWS; }
  protected getDescVSync(): number { return TLK_VSYNC; }

  protected getAntiAliasLabelStrRef(mode: number): number {
    switch(mode){
      case 2: return TLK_AA_2X;
      case 4: return TLK_AA_4X;
      case 6: return TLK_AA_6X;
      case 8: return TLK_AA_8X;
      default: return TLK_AA_OFF;
    }
  }

  protected getAnisotropyLabelStrRef(level: number): number {
    switch(level){
      case 2: return TLK_ANISO_2X;
      case 4: return TLK_ANISO_4X;
      case 8: return TLK_ANISO_8X;
      case 16: return TLK_ANISO_16X;
      default: return TLK_ANISO_1X;
    }
  }

  /** OnAntiAliasLeft / OnAntiAliasRight — step through supported modes. */
  private stepAntiAlias(direction: -1 | 1){
    const available = this.getAvailableAntiAliasModes();
    if(!available.length){
      return;
    }
    let idx = available.indexOf(this.draftAntiAlias);
    if(idx < 0){
      idx = direction > 0 ? -1 : available.length;
    }
    const next = available[idx + direction];
    if(next == null){
      return;
    }
    this.draftAntiAlias = next;
    this.updateAntiAliasLabel();
    this.playStepSound();
  }

  /** An arrow that changed its setting. */
  private playStepSound(){
    GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
  }

  private getAvailableAntiAliasModes(): number[] {
    // Only the modes the renderer can draw are offered, as retail asks the
    // device which sample counts it supports.
    return ANTI_ALIAS_MODES.slice();
  }

  private getMaxAntiAliasMode(): number {
    const modes = this.getAvailableAntiAliasModes();
    return modes.length ? modes[modes.length - 1] : 0;
  }

  private getMaxTextureQuality(): number {
    const texPacks = GameState.TwoDAManager.datatables.get('texpacks');
    const count = texPacks?.RowCount | 0;
    return count > 0 ? count - 1 : 0;
  }

  private getMaxAnisotropy(): number {
    return 16;
  }

  private normalizeAnisotropy(value: number): number {
    return normalizeAnisotropy(value, this.getMaxAnisotropy());
  }

  private normalizeAntiAlias(value: number): number {
    return normalizeAntiAliasMode(value);
  }

  private readIniNumber(key: string, fallback: number): number {
    const raw = Number(GameState.iniConfig.getProperty(key));
    return Number.isFinite(raw) ? raw : fallback;
  }

}
