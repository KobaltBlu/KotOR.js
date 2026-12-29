import type { GUILabel, GUIListBox, GUIButton, GUICheckBox } from "@engine/gui";
import { GameState } from "@engine/runtime/GameState";
import { INI_FORCE_SPEED } from "@engine/render/gpu/forceSpeedOption";
import { MenuGraphicsAdvanced as K1_MenuGraphicsAdvanced, type AdvancedGraphicsDefaults } from "@engine/games/kotor/menu/MenuGraphicsAdvanced";

/** graphics advanced options description TLKs (TSL). */
const TLK_SOFT_SHADOWS = 48711;
const TLK_FRAME_BUFFER = 48714;
const TLK_ANISOTROPY = 48715;
const TLK_VSYNC = 48716;
const TLK_ANTI_ALIAS = 48713;
const TLK_TEX_QUAL = 48712;

/** SetAntiAliasText display TLKs keyed by sample count (TSL). */
const TLK_AA_OFF = 48738;
const TLK_AA_2X = 48739;
const TLK_AA_4X = 48741;
const TLK_AA_6X = 48744;
const TLK_AA_8X = 48745;

/** SetAnisotropyText display TLKs keyed by anisotropy level (TSL). */
const TLK_ANISO_1X = 49002;
const TLK_ANISO_2X = 49003;
const TLK_ANISO_4X = 49004;
const TLK_ANISO_8X = 49005;
const TLK_ANISO_16X = 49006;

const DEFAULTS: AdvancedGraphicsDefaults = {
  frameBuffer: 1, anisotropy: 4, textureQuality: 2, vSync: 1, antiAlias: 4, softShadows: 1,
};

/**
 * MenuGraphicsAdvanced class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuGraphicsAdvanced.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuGraphicsAdvanced extends K1_MenuGraphicsAdvanced {

  declare LBL_BAR4: GUILabel;
  declare LBL_TITLE: GUILabel;
  declare LB_DESC: GUIListBox;
  declare BTN_ANTIALIAS: GUIButton;
  declare BTN_ANTIALIASLEFT: GUIButton;
  declare BTN_ANTIALIASRIGHT: GUIButton;
  declare BTN_ANISOTROPY: GUIButton;
  declare BTN_ANISOTROPYLEFT: GUIButton;
  declare BTN_ANISOTROPYRIGHT: GUIButton;
  declare BTN_TEXQUAL: GUIButton;
  declare BTN_TEXQUALLEFT: GUIButton;
  declare BTN_TEXQUALRIGHT: GUIButton;
  declare CB_FRAMEBUFF: GUICheckBox;
  declare CB_VSYNC: GUICheckBox;
  declare CB_SOFTSHADOWS: GUICheckBox;
  declare BTN_ENHANCED?: GUIButton;
  declare LBL_BAR1: GUILabel;
  declare LBL_BAR2: GUILabel;
  declare LBL_BAR3: GUILabel;
  declare BTN_CANCEL: GUIButton;
  declare BTN_BACK: GUIButton;
  declare BTN_DEFAULT: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'optgraphicadv_p';
    this.background = 'blackfill';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(skipInit);
    this.BTN_DEFAULT?.growToText(3);
    if(skipInit) return;
    // Either way, touching Frame Buffer Effects switches the Force Speed effect off.
    this.CB_FRAMEBUFF.addEventListener('click', () => {
      GameState.iniConfig.setProperty(INI_FORCE_SPEED, 0);
    });
  }

  protected getDefaults(): AdvancedGraphicsDefaults {
    return DEFAULTS;
  }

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

}
