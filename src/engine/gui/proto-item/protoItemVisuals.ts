import { GameEngineType } from "@core/enums/engine";
import { GUIControlAlignment } from "@core/enums/gui/GUIControlAlignment";
import type { IUniformMaterial } from "@engine/gui/GUIMaterial";
import { GameState } from "@engine/runtime/GameState";
import type { GUIProtoItem } from "@engine/gui/GUIProtoItem";
import type { GUIControl } from "@engine/gui/GUIControl";
import type { GUIButton } from "@engine/gui/GUIButton";
import { TextureType } from "@core/enums/loaders/TextureType";
import { TextureLoader } from "@engine/loaders";
import type { OdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";
import { textureSize } from "@engine/loaders/textureSize";
import { setGuiSpriteTexture, type GUISpriteNode, type TintedGUISprite } from "@engine/gui/guiSpriteNode";
import { commitGuiTransform } from "@engine/gui/guiMatrix";

/**
 * Stack-size → hex border texture (lbl_hex_* / uibit_eqp_itm*).
 */
export function getProtoItemHexTextureName(stackSize: number): string {
  const isK1 = GameState.GameKey == GameEngineType.KOTOR;
  if(stackSize >= 100){
    return isK1 ? 'lbl_hex_7' : 'uibit_eqp_itm3';
  }
  if(stackSize > 1){
    return isK1 ? 'lbl_hex_6' : 'uibit_eqp_itm2';
  }
  return isK1 ? 'lbl_hex_3' : 'uibit_eqp_itm1';
}

export type StackCountLayout = {
  left: number;
  top: number;
  width: number;
  height: number;
  alignment: number;
};

/**
 * Where an item row draws its stack count, relative to the top-left of the
 * row's icon. The count is its own text box in the icon's bottom-right
 * corner, sized by how many digits it has, not text inside the icon:
 * K1: 21x19 (42x19 from three digits), 37 down in the 56 icon, centred.
 * TSL: 21 wide and centred, or 55 wide and right-aligned from three digits,
 * 19 tall and ending at the bottom of the 36 icon.
 */
export function getStackCountLayout(text: string, isTsl: boolean): StackCountLayout {
  const bottom = GUIControlAlignment.VerticalBottom;
  const long = text.length > 2;
  if(isTsl){
    const ICON = 36;
    const HEIGHT = 19;
    const width = long ? 55 : 21;
    return {
      left: ICON - width,
      top: ICON - HEIGHT,
      width: width + 1,
      height: HEIGHT + 1,
      alignment: bottom | (long ? GUIControlAlignment.HorizontalRight : GUIControlAlignment.HorizontalCenter),
    };
  }
  const ICON = 56;
  const width = long ? 42 : 21;
  return {
    left: ICON - width,
    top: 37,
    width,
    height: 19,
    alignment: bottom | GUIControlAlignment.HorizontalCenter,
  };
}

export type StackCountStyle = {
  font: string;
  color: { x: number; y: number; z: number };
};

/**
 * The stack count's text: always fnt_d16x16 in the game's count colour
 * (K1 blue, TSL green), whatever font and colour the row itself uses.
 */
export function getStackCountStyle(isTsl: boolean): StackCountStyle {
  return isTsl
    ? { font: 'fnt_d16x16', color: { x: 0.1, y: 0.7, z: 0.55 } }
    : { font: 'fnt_d16x16', color: { x: 0, y: 0.66, z: 0.98 } };
}

/** The stack count an item row shows: nothing for a single item. */
export function getStackCountText(stackSize: number): string {
  return stackSize > 1 ? String(stackSize | 0) : '';
}

export function applyProtoItemHexMap(
  hex: GUISpriteNode | undefined,
  stackSize: number,
): void {
  if(!hex) return;
  setGuiSpriteTexture(hex, getProtoItemHexTextureName(stackSize));
}

/**
 * Apply selected/idle chrome using theme defaultColor / defaultHighlightColor.
 */
export function applyProtoSelectVisuals(
  ctrl: GUIControl,
  selected: boolean,
  opts?: {
    buttonLabel?: GUIButton;
    buttonIcon?: GUIButton;
    hexSprite?: TintedGUISprite;
    /** Pulse the selected text; left out, the row decides (GUIProtoItem.pulsesSelectedText). */
    pulseText?: boolean;
    /** Row border / highlight colours (text keeps the defaults). */
    chrome?: { border: { r: number; g: number; b: number }; highlight: { r: number; g: number; b: number } } | null;
  },
): void {
  const hi = ctrl.defaultHighlightColor;
  const lo = ctrl.defaultColor;
  const edgeHi = opts?.chrome?.highlight ?? hi;
  const edgeLo = opts?.chrome?.border ?? lo;

  if(selected){
    ctrl.showHighlight();
    ctrl.hideBorder();
    // list selection — SetPulsingAlpha(1, 1, 0): edges only
    ctrl.setPulsingAlpha(true, true, false);
    const pulseText = opts?.pulseText ?? !!(ctrl as GUIProtoItem).pulsesSelectedText?.();
    ctrl.setTextPulsing(pulseText);
    ctrl.text.color.copy(hi);
    if(ctrl.text.material?.uniforms?.diffuse){
      ctrl.text.material.uniforms.diffuse.value = ctrl.text.color;
      ctrl.text.material.needsUpdate = true;
    }

    if(opts?.buttonLabel){
      opts.buttonLabel.showHighlight();
      opts.buttonLabel.hideBorder();
      opts.buttonLabel.setHighlightColor(edgeHi.r, edgeHi.g, edgeHi.b);
      opts.buttonLabel.setPulsingAlpha(true, true, false);
      opts.buttonLabel.setTextPulsing(pulseText);
      opts.buttonLabel.text.color.copy(hi);
      if(opts.buttonLabel.text.material?.uniforms?.diffuse){
        opts.buttonLabel.text.material.uniforms.diffuse.value = opts.buttonLabel.text.color;
        opts.buttonLabel.text.material.needsUpdate = true;
      }
    }
    if(opts?.buttonIcon){
      opts.buttonIcon.setPulsingAlpha(true, true, false);
    }
    if(opts?.hexSprite){
      opts.hexSprite.color.setRGB(edgeHi.r, edgeHi.g, edgeHi.b);
    }
  }else{
    ctrl.hideHighlight();
    ctrl.showBorder();
    ctrl.setPulsingAlpha(false);
    ctrl.text.color.copy(lo);
    if(ctrl.text.material?.uniforms?.diffuse){
      ctrl.text.material.uniforms.diffuse.value = ctrl.text.color;
      ctrl.text.material.needsUpdate = true;
    }

    if(opts?.buttonLabel){
      opts.buttonLabel.hideHighlight();
      opts.buttonLabel.showBorder();
      opts.buttonLabel.setBorderColor(edgeLo.r, edgeLo.g, edgeLo.b);
      opts.buttonLabel.setPulsingAlpha(false);
      opts.buttonLabel.text.color.copy(lo);
      if(opts.buttonLabel.text.material?.uniforms?.diffuse){
        opts.buttonLabel.text.material.uniforms.diffuse.value = opts.buttonLabel.text.color;
        opts.buttonLabel.text.material.needsUpdate = true;
      }
    }
    if(opts?.buttonIcon){
      opts.buttonIcon.setPulsingAlpha(false);
    }
    if(opts?.hexSprite){
      opts.hexSprite.color.setRGB(edgeLo.r, edgeLo.g, edgeLo.b);
    }
  }
}

type TextureGateControl = GUIControl & {
  _beginTextureLoad: () => void;
  _endTextureLoad: () => void;
  invalidateListRtt: () => void;
};

/** K1 vs TSL ability-row chrome textures (skill flow). */
export function getAbilityBackTextureName(): string {
  return GameState.GameKey == GameEngineType.TSL ? 'uibit_abi_back' : 'lbl_indent';
}

export function getAbilityArrowTextureName(): string {
  return GameState.GameKey == GameEngineType.TSL ? 'uibit_abi_arrow' : 'lbl_skarr';
}

/**
 * SetSkillStatus status byte (K1 / TSL).
 * CharGen BuildButtons assigns these; in-game SetCharacter uses InGame (6) for all.
 */
export enum SkillFlowStatus {
  /** Available to pick — icon alpha 0.25; yellow border when selected. */
  Available = 0,
  /** Already owned — green border; border alpha 0.5 when not selected. */
  Owned = 1,
  /** Granted this level — same chrome as Owned. */
  Granted = 2,
  /** Locked / unmet prereqs — icon alpha 0.25, no arrow; red border when selected. */
  Locked = 3,
  /**
   * Chosen this CharGen/level-up session (field / BuildButtons status 4).
   * Green border; Select button shows Remove Feat.
   */
  Chosen = 4,
  /** Partial / mid-chain visual — yellow-ish; arrow alpha 0.25. */
  Partial = 5,
  /** In-game abilities — border hidden unless selected (yellow pulse). */
  InGame = 6,
}

/** SetSkillStatus locked/unavailable icon alpha (case 0 / 3). */
export const ABILITY_LOCKED_ICON_ALPHA = 0.25;

/** SetSkillStatus case 1/2 unselected border_params.alpha. */
export const ABILITY_OWNED_BORDER_ALPHA = 0.5;

/** colorYellow / COLOR_YELLOW. */
export const SKILL_FLOW_COLOR_YELLOW = { r: 0.980392, g: 1, b: 0 };
/** colorGreen. */
export const SKILL_FLOW_COLOR_GREEN = { r: 0, g: 1, b: 0 };
/** colorRed. */
export const SKILL_FLOW_COLOR_RED = { r: 1, g: 0, b: 0 };

/** TSL slot tints, on the back of the icon. */
const TSL_SLOT_AVAILABLE = { r: 0.05, g: 0.35, b: 0.27 };
const TSL_SLOT_OWNED = { r: 0.1, g: 0.7, b: 0.55 };
const TSL_SLOT_LOCKED = { r: 0.74, g: 0.11, b: 0 };
const TSL_SLOT_CHOSEN = { r: 0.7, g: 0.7, b: 0.6 };
const TSL_SLOT_PARTIAL = { r: 0.95, g: 0.66, b: 0.3 };

type SkillFlowLook = {
  iconAlpha: number;
  /** The slot's back. */
  fillAlpha: number;
  fillColor: { r: number; g: number; b: number };
  /** The arrow leading to the slot. */
  arrowAlpha: number;
  border?: { color: { r: number; g: number; b: number }; alpha: number };
};

/**
 * How a feat or power slot draws. K1 frames it in the colour of its status;
 * TSL has no frame and tints the back instead.
 */
export function getSkillFlowLook(status: SkillFlowStatus | number, selected: boolean, isTsl: boolean): SkillFlowLook {
  const locked = status === SkillFlowStatus.Locked;
  const look: SkillFlowLook = {
    iconAlpha: locked || status === SkillFlowStatus.Available ? ABILITY_LOCKED_ICON_ALPHA : 1,
    fillAlpha: locked && !isTsl ? ABILITY_LOCKED_ICON_ALPHA : 1,
    fillColor: { r: 1, g: 1, b: 1 },
    arrowAlpha: locked ? 0 : status === SkillFlowStatus.Partial ? ABILITY_LOCKED_ICON_ALPHA : 1,
  };
  const owned = status === SkillFlowStatus.Owned || status === SkillFlowStatus.Granted;

  if(isTsl){
    if(locked) look.fillColor = TSL_SLOT_LOCKED;
    else if(owned) look.fillColor = TSL_SLOT_OWNED;
    else if(status === SkillFlowStatus.Chosen) look.fillColor = TSL_SLOT_CHOSEN;
    else if(status === SkillFlowStatus.Partial) look.fillColor = TSL_SLOT_PARTIAL;
    else if(status === SkillFlowStatus.InGame && selected) look.fillColor = TSL_SLOT_CHOSEN;
    else look.fillColor = TSL_SLOT_AVAILABLE;
    return look;
  }

  if(owned){
    look.border = { color: SKILL_FLOW_COLOR_GREEN, alpha: selected ? 1 : ABILITY_OWNED_BORDER_ALPHA };
  }else if(status === SkillFlowStatus.Chosen){
    look.border = { color: SKILL_FLOW_COLOR_GREEN, alpha: 1 };
  }else if(selected){
    look.border = { color: locked ? SKILL_FLOW_COLOR_RED : SKILL_FLOW_COLOR_YELLOW, alpha: 1 };
  }
  return look;
}

/** A chart row before scaling, and how far its slots are set in from the top and bottom. */
export function getSkillFlowRowSize(): { width: number; height: number; inset: number } {
  return GameState.GameKey == GameEngineType.TSL
    ? { width: 262, height: 44, inset: 2 }
    : { width: 242, height: 40, inset: 0 };
}

export type SkillFlowSlotVisuals = {
  button: GUIButton;
  status: SkillFlowStatus | number;
  selected: boolean;
  iconSprite?: TintedGUISprite;
  arrowButton?: GUIButton;
};

/**
 * Apply SetSkillStatus visuals for one feat/power slot. The selected slot
 * pulses: its frame in K1, its back in TSL.
 * Pass `chromeOnly: false` (default) for full status; use `alphasOnly` after
 * GUIControl.update so locked icon/fill alphas stick without killing pulse.
 */
export function applySkillFlowStatus(
  slot: SkillFlowSlotVisuals,
  opts?: { alphasOnly?: boolean },
): void {
  const { button, status, selected, iconSprite, arrowButton } = slot;
  if(!button) return;

  const isTsl = GameState.GameKey == GameEngineType.TSL;
  const look = getSkillFlowLook(status | 0, selected, isTsl);
  const alphasOnly = !!opts?.alphasOnly;

  if(iconSprite){
    iconSprite.opacity = look.iconAlpha;
  }

  // A pulsing back gets its alpha from GUIControl.update.
  if(button.chrome?.material && !(isTsl && selected && alphasOnly)){
    button.setFillOpaque(false);
    button.chrome.material.uniforms.fillOpacity.value = look.fillAlpha;
    button.chrome.material.uniformsNeedUpdate = true;
  }

  if(arrowButton?.chrome?.material){
    arrowButton.setFillOpaque(false);
    arrowButton.chrome.material.uniforms.fillOpacity.value = look.arrowAlpha;
    arrowButton.chrome.material.uniformsNeedUpdate = true;
  }

  if(alphasOnly){
    // Owned-unselected uses border alpha 0.5; resetPulse would force 1.0.
    // Do not touch opacity while pulsing — MenuManager.pulseOpacity owns that.
    if(!selected && look.border){
      button.setChromeOpacity?.(look.border.alpha, look.fillAlpha);
    }
    return;
  }

  button.setPulsingAlpha(selected, !isTsl, isTsl);
  button.setFillColor?.(look.fillColor.r, look.fillColor.g, look.fillColor.b);

  if(look.border){
    const { color, alpha } = look.border;
    button.setBorderColor(color.r, color.g, color.b);
    button.enableBorder?.();
    button.borderEnabled = true;
    button.setChromeOpacity?.(alpha, look.fillAlpha);
  }else{
    button.disableBorder?.();
    button.borderEnabled = false;
  }
}

export function applyAbilityButtonTexture(
  buttonIcon: GUIButton,
  texture: OdysseyTexture | undefined,
  locked: boolean,
  lockedAlpha: number = ABILITY_LOCKED_ICON_ALPHA,
): void {
  if(!texture) return;
  buttonIcon.setFillTexture(texture);
  buttonIcon.setHighlightFillTexture(texture);
  buttonIcon.setFillOpaque(false);
  if(locked){
    buttonIcon.setChromeOpacity?.(1, lockedAlpha);
  }
}

/** Resolve feat id from a TalentFeat / 2DA row. */
export function getFeatId(feat: { id?: number; __index?: number } | null | undefined): number {
  if(!feat) return -1;
  if(typeof feat.id === 'number' && Number.isFinite(feat.id)) return feat.id | 0;
  if(typeof feat.__index === 'number' && Number.isFinite(feat.__index)) return feat.__index | 0;
  return -1;
}

/** True when prereq feat id is unset (**** / -1 / 0xFFFFFFFF). */
export function isUnsetFeatPrereq(id: number | string | null | undefined): boolean {
  if(id == null || id === '****') return true;
  const n = typeof id === 'number' ? id : parseInt(String(id), 10);
  return !Number.isFinite(n) || n < 0 || n === 0xffffffff;
}

/**
 * Show an item / skill icon on its sprite. The renderer loads the texture by
 * name; the list only needs redrawing.
 * Returns true if an icon was set (or already was).
 */
export function enqueueProtoIconLoad(
  ctrl: TextureGateControl,
  iconName: string | undefined,
  icon: GUISpriteNode,
  startedFlag: { value: boolean },
): boolean {
  if(startedFlag.value){
    return true;
  }
  if(!iconName){
    ctrl.invalidateListRtt();
    return false;
  }
  startedFlag.value = true;
  setGuiSpriteTexture(icon, iconName);
  ctrl.invalidateListRtt();
  return true;
}

/**
 * Show an icon at its texture's own pixel size (feat / power flow icons),
 * then call `onSized` once that size is known.
 */
export function showProtoIconAtTextureSize(
  ctrl: TextureGateControl,
  iconName: string | undefined,
  icon: GUISpriteNode,
  onSized?: () => void,
): void {
  setGuiSpriteTexture(icon, iconName);
  if(!icon.sprite.texture) return;
  ctrl._beginTextureLoad();
  textureSize(icon.sprite.texture).then((size) => {
    if(size?.width) icon.node.scale.x = size.width;
    if(size?.height) icon.node.scale.y = size.height;
    commitGuiTransform(icon.node);
    onSized?.();
  }).finally(() => ctrl._endTextureLoad());
}

/**
 * Wrap TextureLoader.enQueue with ListBox RTT publish gating.
 */
export function enqueueProtoTexture(
  ctrl: TextureGateControl,
  name: string,
  material: IUniformMaterial,
  onLoaded?: (texture: OdysseyTexture) => void,
  uniformName?: string,
): void {
  ctrl._beginTextureLoad();
  TextureLoader.enQueue(name, material, TextureType.TEXTURE, (texture: OdysseyTexture) => {
    try{
      onLoaded?.(texture);
    }finally{
      ctrl._endTextureLoad();
    }
  }, undefined, uniformName);
}
