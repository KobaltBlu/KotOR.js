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
  /** Locked / unmet prereqs — icon+arrow alpha 0.25; red border when selected. */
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

export type SkillFlowSlotVisuals = {
  button: GUIButton;
  status: SkillFlowStatus | number;
  selected: boolean;
  iconSprite?: TintedGUISprite;
  arrowButton?: GUIButton;
  /** True when this slot is mid/end (has a preceding arrow). */
  hasArrow?: boolean;
};

/**
 * Apply SetSkillStatus visuals for one feat/power slot.
 * Pass `chromeOnly: false` (default) for full status; use `alphasOnly` after
 * GUIControl.update so locked icon/fill alphas stick without killing pulse.
 */
export function applySkillFlowStatus(
  slot: SkillFlowSlotVisuals,
  opts?: { alphasOnly?: boolean },
): void {
  const { button, status, selected, iconSprite, arrowButton, hasArrow } = slot;
  if(!button) return;

  const isTsl = GameState.GameKey == GameEngineType.TSL;
  const statusNum = status | 0;
  const alphasOnly = !!opts?.alphasOnly;

  // Defaults — full alpha, white chrome; selection flag drives pulse separately.
  let iconAlpha = 1;
  let arrowAlpha = 1;
  let borderAlpha = 1;
  let borderColor = { r: 1, g: 1, b: 1 };
  let showBorder = false;
  let pulse = false;

  switch(statusNum){
    case SkillFlowStatus.Available:
      iconAlpha = ABILITY_LOCKED_ICON_ALPHA;
      if(selected){
        borderColor = SKILL_FLOW_COLOR_YELLOW;
        showBorder = true;
        pulse = true;
      }
      break;
    case SkillFlowStatus.Owned:
    case SkillFlowStatus.Granted:
      borderColor = SKILL_FLOW_COLOR_GREEN;
      showBorder = true;
      if(selected){
        pulse = true;
        borderAlpha = 1;
      }else{
        borderAlpha = ABILITY_OWNED_BORDER_ALPHA;
      }
      break;
    case SkillFlowStatus.Locked:
      iconAlpha = ABILITY_LOCKED_ICON_ALPHA;
      arrowAlpha = ABILITY_LOCKED_ICON_ALPHA;
      if(selected){
        borderColor = SKILL_FLOW_COLOR_RED;
        showBorder = true;
        pulse = true;
      }
      break;
    case SkillFlowStatus.Chosen:
      borderColor = SKILL_FLOW_COLOR_GREEN;
      showBorder = true;
      if(selected) pulse = true;
      break;
    case SkillFlowStatus.Partial:
      if(selected){
        borderColor = SKILL_FLOW_COLOR_YELLOW;
        showBorder = true;
        pulse = true;
      }
      if(hasArrow) arrowAlpha = ABILITY_LOCKED_ICON_ALPHA;
      break;
    case SkillFlowStatus.InGame:
    default:
      // K1 case 6: border alpha 0 unless selected (yellow pulse).
      // TSL case 6: tint yellow when selected.
      if(selected){
        borderColor = SKILL_FLOW_COLOR_YELLOW;
        showBorder = true;
        pulse = true;
      }else{
        showBorder = false;
        borderAlpha = 0;
      }
      break;
  }

  if(iconSprite){
    iconSprite.opacity = iconAlpha;
  }

  // Keep indent/back fill visible; dim only when locked (field alpha on case 3).
  const fillAlpha = statusNum === SkillFlowStatus.Locked
    ? ABILITY_LOCKED_ICON_ALPHA
    : 1;
  if(button.chrome?.material){
    button.setFillOpaque(false);
    button.chrome.material.uniforms.fillOpacity.value = fillAlpha;
    button.chrome.material.uniformsNeedUpdate = true;
  }

  if(arrowButton?.chrome?.material){
    arrowButton.setFillOpaque(false);
    arrowButton.chrome.material.uniforms.fillOpacity.value = arrowAlpha;
    arrowButton.chrome.material.uniformsNeedUpdate = true;
  }

  if(alphasOnly){
    // Owned-unselected uses border alpha 0.5; resetPulse would force 1.0.
    // Do not touch opacity while pulsing — MenuManager.pulseOpacity owns that.
    if(!pulse && showBorder){
      button.setChromeOpacity?.(borderAlpha, fillAlpha);
    }
    return;
  }

  // SetSkillStatus — SetPulsingAlpha(1, 1, 0): edges only (fill stays solid).
  if(pulse){
    button.setPulsingAlpha(true, true, false);
  }else{
    button.setPulsingAlpha(false);
  }
  button.setBorderColor(borderColor.r, borderColor.g, borderColor.b);
  if(isTsl && selected){
    button.setFillColor?.(borderColor.r, borderColor.g, borderColor.b);
  }else if(isTsl){
    button.setFillColor?.(1, 1, 1);
  }

  if(showBorder){
    button.enableBorder?.();
    button.borderEnabled = true;
    button.setChromeOpacity?.(borderAlpha, fillAlpha);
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
