import type { PadControlGlyph } from "@engine/gui/GameMenu";
import type { GUIListBox, GUILabel, GUIButton } from "@engine/gui";
import type { Creature } from "@engine/module/creature/Creature";
import { CharGenAttribute } from "@core/enums/chargen/CharGenAttribute";
import { costToDecreaseAbility, costToIncreaseAbility, formatAbilityModifier } from "@engine/rules/abilityPoints";
import { GameMenu } from "@engine/gui";
import { GameState } from "@engine/runtime/GameState";
import { applyLevelUpTitle } from "@engine/games/kotor/menu/levelUpTitle";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { guiTextPalette, rgbArgs } from "@engine/gui/guiTextPalette";

/** Ability points a new character starts with. */
const CHARGEN_ABILITY_POINTS = 30;
const ABILITY_MIN = 8;
/** Highest score character creation allows; a level-up can go past it. */
const ABILITY_MAX = 18;

/** "You must spend all of your points." */
const TLK_SPEND_ALL_POINTS_K1 = 48217;
const TLK_SPEND_ALL_POINTS_TSL = 48729;
/** "Attribute scores cannot be reduced below 8." */
const TLK_ATTRIBUTE_AT_MINIMUM = 42180;
/** "Attribute scores cannot be raised above 18 during character generation." */
const TLK_ATTRIBUTE_AT_MAXIMUM = 42181;

/** The tutorial window about attributes. */
const TUTORIAL_ATTRIBUTES = 0x10;

/** KotOR writes this one label in English in every language while levelling up. */
const K1_LEVEL_UP_POINTS_TEXT = 'Points Remaining';
/** The same label's text during character creation. */
const TLK_SELECTIONS_REMAINING = 210;

const ATTRIBUTES: CharGenAttribute[] = [
  CharGenAttribute.STR, CharGenAttribute.DEX, CharGenAttribute.CON,
  CharGenAttribute.WIS, CharGenAttribute.INT, CharGenAttribute.CHA,
];

/**
 * CharGenAbilities class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file CharGenAbilities.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class CharGenAbilities extends GameMenu {

  MAIN_TITLE_LBL: GUILabel;
  SUB_TITLE_LBL: GUILabel;
  REMAINING_SELECTIONS_LBL: GUILabel;
  SELECTIONS_REMAINING_LBL: GUILabel;
  DEX_POINTS_BTN: GUIButton;
  DEX_LBL: GUILabel;
  DEX_MINUS_BTN: GUIButton;
  DEX_PLUS_BTN: GUIButton;
  CON_POINTS_BTN: GUIButton;
  CON_PLUS_BTN: GUIButton;
  CON_MINUS_BTN: GUIButton;
  CON_LBL: GUILabel;
  WIS_POINTS_BTN: GUIButton;
  WIS_LBL: GUILabel;
  WIS_MINUS_BTN: GUIButton;
  WIS_PLUS_BTN: GUIButton;
  INT_POINTS_BTN: GUIButton;
  INT_PLUS_BTN: GUIButton;
  INT_MINUS_BTN: GUIButton;
  INT_LBL: GUILabel;
  CHA_POINTS_BTN: GUIButton;
  CHA_PLUS_BTN: GUIButton;
  CHA_MINUS_BTN: GUIButton;
  CHA_LBL: GUILabel;
  DESC_LBL: GUILabel;
  COST_LBL: GUILabel;
  COST_POINTS_LBL: GUILabel;
  LBL_MODIFIER: GUILabel;
  LBL_ABILITY_MOD: GUILabel;
  LB_DESC: GUIListBox;
  STR_POINTS_BTN: GUIButton;
  STR_LBL: GUILabel;
  STR_MINUS_BTN: GUIButton;
  STR_PLUS_BTN: GUIButton;
  BTN_RECOMMENDED: GUIButton;
  BTN_ACCEPT: GUIButton;
  BTN_BACK: GUIButton;

  creature: Creature;
  /** Focused ability for cost/desc labels (chargen UX). */
  selectedAttribute: CharGenAttribute = CharGenAttribute.STR;
  /** When true, Accept only picks +1 attribute for LevelUpManager draft. */
  levelUpMode: boolean = false;
  levelUpAcceptCallback?: () => void;
  /** Level up: the attribute that took the level's point, or -1 while it is unspent. */
  levelUpPick: number = -1;
  /** Level up: the attribute Recommended picks. */
  levelUpRecommended: number = 0;
  /** The attribute whose name and score pulse, or -1. */
  private pulsingAttribute: number = -1;

  /** The ability descriptions in dialog.tlk. */
  private static readonly ABILITY_DESC_STRREF: Record<number, number> = {
    [CharGenAttribute.STR]: 222,
    [CharGenAttribute.DEX]: 223,
    [CharGenAttribute.CON]: 224,
    [CharGenAttribute.WIS]: 225,
    [CharGenAttribute.INT]: 226,
    [CharGenAttribute.CHA]: 227,
  };

  constructor(){
    super();
    this.gui_resref = 'abchrgen';
    this.background = '';
    this.voidFill = true;
  }

  private getScore(attr: CharGenAttribute): number {
    // Level up shows the character's own scores, plus the point once spent.
    if(this.levelUpMode){
      return this.getCreatureBase(attr) + (this.levelUpPick === attr ? 1 : 0);
    }
    const mgr = GameState.CharGenManager;
    switch(attr){
      case CharGenAttribute.STR: return mgr.str;
      case CharGenAttribute.DEX: return mgr.dex;
      case CharGenAttribute.CON: return mgr.con;
      case CharGenAttribute.WIS: return mgr.wis;
      case CharGenAttribute.INT: return mgr.int;
      case CharGenAttribute.CHA: return mgr.cha;
      default: return 8;
    }
  }

  private setScore(attr: CharGenAttribute, value: number) {
    const mgr = GameState.CharGenManager;
    switch(attr){
      case CharGenAttribute.STR: mgr.str = value; break;
      case CharGenAttribute.DEX: mgr.dex = value; break;
      case CharGenAttribute.CON: mgr.con = value; break;
      case CharGenAttribute.WIS: mgr.wis = value; break;
      case CharGenAttribute.INT: mgr.int = value; break;
      case CharGenAttribute.CHA: mgr.cha = value; break;
    }
  }

  private getCreatureBase(attr: CharGenAttribute): number {
    if(!this.creature) return 8;
    switch(attr){
      case CharGenAttribute.STR: return this.creature.str;
      case CharGenAttribute.DEX: return this.creature.dex;
      case CharGenAttribute.CON: return this.creature.con;
      case CharGenAttribute.WIS: return this.creature.wis;
      case CharGenAttribute.INT: return this.creature.int;
      case CharGenAttribute.CHA: return this.creature.cha;
      default: return 8;
    }
  }

  private tryIncrease(attr: CharGenAttribute) {
    if(this.levelUpMode){
      this.selectedAttribute = attr;
      if(this.levelUpPick < 0){
        this.levelUpPick = attr;
      }
      this.updateButtonStates();
      return;
    }
    if(!this.creature) return;
    if(GameState.CharGenManager.availPoints <= 0) return;
    const score = this.getScore(attr);
    if(score >= ABILITY_MAX){
      this.manager.InGameConfirm.fromStringRef(TLK_ATTRIBUTE_AT_MAXIMUM);
      return;
    }
    const cost = costToIncreaseAbility(score);
    if(cost > GameState.CharGenManager.availPoints) return;
    this.setScore(attr, score + 1);
    GameState.CharGenManager.availPoints -= cost;
  }

  private tryDecrease(attr: CharGenAttribute) {
    if(this.levelUpMode){
      this.selectedAttribute = attr;
      if(this.levelUpPick === attr) this.levelUpPick = -1;
      this.updateButtonStates();
      return;
    }
    if(!this.creature) return;
    const score = this.getScore(attr);
    if(score <= ABILITY_MIN){
      this.manager.InGameConfirm.fromStringRef(TLK_ATTRIBUTE_AT_MINIMUM);
      return;
    }
    const refund = costToDecreaseAbility(score);
    this.setScore(attr, score - 1);
    GameState.CharGenManager.availPoints += refund;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.BTN_BACK.addEventListener('click', (e) => {
        e.stopPropagation();
        if(this.levelUpMode){
          this.levelUpMode = false;
          this.levelUpAcceptCallback = undefined;
          this.close();
          this.manager.MenuLevelUp?.stepCancelled?.();
          return;
        }
        this.discardChanges();
        this.close();
      });

      this.BTN_ACCEPT.addEventListener('click', (e) => {
        e.stopPropagation();

        if(this.levelUpMode){
          if(this.levelUpPick < 0){
            const strRef = GameState.GameKey === GameEngineType.TSL
              ? TLK_SPEND_ALL_POINTS_TSL
              : TLK_SPEND_ALL_POINTS_K1;
            this.manager.InGameConfirm.fromStringRef(strRef);
            return;
          }
          this.selectedAttribute = this.levelUpPick;
          this.levelUpAcceptCallback?.();
          this.levelUpAcceptCallback = undefined;
          this.levelUpMode = false;
          this.close();
          return;
        }

        if(GameState.CharGenManager.availPoints > 0){
          const strRef = GameState.GameKey === GameEngineType.TSL
            ? TLK_SPEND_ALL_POINTS_TSL
            : TLK_SPEND_ALL_POINTS_K1;
          this.manager.InGameConfirm.fromStringRef(strRef);
          return;
        }

        if(this.creature){
          this.creature.str = GameState.CharGenManager.str;
          this.creature.dex = GameState.CharGenManager.dex;
          this.creature.con = GameState.CharGenManager.con;
          this.creature.wis = GameState.CharGenManager.wis;
          this.creature.int = GameState.CharGenManager.int;
          this.creature.cha = GameState.CharGenManager.cha;
        }

        // The character screen shows the numbers once this step is behind.
        this.manager.CharGenCustomPanel?.abilityCreationCompleted?.();
        this.manager.CharGenMain.updateAttributes();
        this.close();
      });

      this.BTN_RECOMMENDED.addEventListener('click', (e) => {
        e.stopPropagation();
        if(this.levelUpMode){
          if(this.levelUpPick >= 0) return;
          this.levelUpPick = this.levelUpRecommended;
          this.updateButtonStates();
          this.pulseAttribute(this.selectedAttribute);
          return;
        }
        // KotOR only takes the recommended scores while points are left.
        if(GameState.GameKey !== GameEngineType.TSL && GameState.CharGenManager.availPoints <= 0) return;
        // The recommended scores use up what a new character has, not what the story added.
        GameState.CharGenManager.availPoints = (GameState.CharGenManager.rebuild?.points ?? CHARGEN_ABILITY_POINTS) - CHARGEN_ABILITY_POINTS;
        if(this.creature?.classes?.[0]){
          const cls = this.creature.classes[0];
          GameState.CharGenManager.str = cls.str | 0;
          GameState.CharGenManager.dex = cls.dex | 0;
          GameState.CharGenManager.con = cls.con | 0;
          GameState.CharGenManager.wis = cls.wis | 0;
          GameState.CharGenManager.int = cls.int | 0;
          GameState.CharGenManager.cha = cls.cha | 0;
        }
        this.updateButtonStates();
        this.pulseAttribute(this.selectedAttribute);
      });

      const bindSelect = (btn: GUIButton, attr: CharGenAttribute) => {
        btn?.addEventListener('click', (e) => {
          e.stopPropagation();
          this.selectedAttribute = attr;
          this.updateFocusedAbilityLabels();
        });
      };
      bindSelect(this.STR_POINTS_BTN, CharGenAttribute.STR);
      bindSelect(this.DEX_POINTS_BTN, CharGenAttribute.DEX);
      bindSelect(this.CON_POINTS_BTN, CharGenAttribute.CON);
      bindSelect(this.WIS_POINTS_BTN, CharGenAttribute.WIS);
      bindSelect(this.INT_POINTS_BTN, CharGenAttribute.INT);
      bindSelect(this.CHA_POINTS_BTN, CharGenAttribute.CHA);

      // Pointing at a score picks that ability, whose name and score pulse meanwhile.
      this.pointButtons().forEach((btn, attr) => {
        btn?.addEventListener('hover', () => {
          this.selectedAttribute = attr;
          this.updateFocusedAbilityLabels();
          this.pulseAttribute(attr);
        });
        btn?.addEventListener('mouseOut', () => {
          if(this.pulsingAttribute === attr) this.pulseAttribute(-1);
        });
      });

      const bindMinus = (btn: GUIButton, attr: CharGenAttribute) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
          this.selectedAttribute = attr;
          this.tryDecrease(attr);
          this.updateButtonStates();
          this.pulseAttribute(attr);
        });
      };
      const bindPlus = (btn: GUIButton, attr: CharGenAttribute) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
          this.selectedAttribute = attr;
          this.tryIncrease(attr);
          this.updateButtonStates();
          this.pulseAttribute(attr);
        });
      };

      bindMinus(this.STR_MINUS_BTN, CharGenAttribute.STR);
      bindMinus(this.DEX_MINUS_BTN, CharGenAttribute.DEX);
      bindMinus(this.CON_MINUS_BTN, CharGenAttribute.CON);
      bindMinus(this.WIS_MINUS_BTN, CharGenAttribute.WIS);
      bindMinus(this.INT_MINUS_BTN, CharGenAttribute.INT);
      bindMinus(this.CHA_MINUS_BTN, CharGenAttribute.CHA);

      bindPlus(this.STR_PLUS_BTN, CharGenAttribute.STR);
      bindPlus(this.DEX_PLUS_BTN, CharGenAttribute.DEX);
      bindPlus(this.CON_PLUS_BTN, CharGenAttribute.CON);
      bindPlus(this.WIS_PLUS_BTN, CharGenAttribute.WIS);
      bindPlus(this.INT_PLUS_BTN, CharGenAttribute.INT);
      bindPlus(this.CHA_PLUS_BTN, CharGenAttribute.CHA);

      resolve();
    });
  }

  show(){
    super.show();
    applyLevelUpTitle(this.MAIN_TITLE_LBL, this.levelUpMode);
    if(!this.creature){
      this.creature = GameState.CharGenManager.selectedCreature;
    }
    if(GameState.GameKey !== GameEngineType.TSL){
      this.SELECTIONS_REMAINING_LBL?.setText(this.levelUpMode
        ? K1_LEVEL_UP_POINTS_TEXT
        : GameState.TLKManager.GetStringById(TLK_SELECTIONS_REMAINING)?.Value ?? '');
    }
    this.selectedAttribute = CharGenAttribute.STR;
    this.updateButtonStates();
    this.openOnControl(this.STR_POINTS_BTN);
    GameState.TutorialManager?.showWindow?.(TUTORIAL_ATTRIBUTES);
  }

  /** Pulse one attribute's name and score, and no other's. */
  private pulseAttribute(pulsing: number){
    this.pulsingAttribute = pulsing;
    const points = this.pointButtons();
    const names = this.nameLabels();
    for(const attr of ATTRIBUTES){
      points[attr]?.setTextPulsing(attr === pulsing);
      names[attr]?.setTextPulsing(attr === pulsing);
    }
  }

  setCreature(creature: Creature){
    this.creature = creature;
  }

  private pointButtons(): (GUIButton | undefined)[] {
    return [this.STR_POINTS_BTN, this.DEX_POINTS_BTN, this.CON_POINTS_BTN,
      this.WIS_POINTS_BTN, this.INT_POINTS_BTN, this.CHA_POINTS_BTN];
  }

  private nameLabels(): (GUILabel | undefined)[] {
    return [this.STR_LBL, this.DEX_LBL, this.CON_LBL, this.WIS_LBL, this.INT_LBL, this.CHA_LBL];
  }

  private minusButtons(): (GUIButton | undefined)[] {
    return [this.STR_MINUS_BTN, this.DEX_MINUS_BTN, this.CON_MINUS_BTN,
      this.WIS_MINUS_BTN, this.INT_MINUS_BTN, this.CHA_MINUS_BTN];
  }

  private plusButtons(): (GUIButton | undefined)[] {
    return [this.STR_PLUS_BTN, this.DEX_PLUS_BTN, this.CON_PLUS_BTN,
      this.WIS_PLUS_BTN, this.INT_PLUS_BTN, this.CHA_PLUS_BTN];
  }

  /** Each row's modifier label, where the layout has one. */
  protected bonusLabels(): (GUILabel | undefined)[] {
    return [];
  }

  updateButtonStates(){
    const mgr = GameState.CharGenManager;
    const points = this.pointButtons();
    const minus = this.minusButtons();
    const plus = this.plusButtons();
    const bonus = this.bonusLabels();

    for(const attr of ATTRIBUTES){
      const score = this.getScore(attr);
      points[attr]?.setText(score);
      bonus[attr]?.setText(formatAbilityModifier(Math.floor((score - 10) / 2)));
      minus[attr]?.show();
      plus[attr]?.show();
      if(this.levelUpMode){
        if(this.levelUpPick !== attr) minus[attr]?.hide();
      }else{
        // Minus works above 8 and plus below 18; plus does nothing when the
        // points left cannot pay for the next step.
        if(minus[attr]) minus[attr].disableSelection = score <= ABILITY_MIN;
        if(plus[attr]) plus[attr].disableSelection = score >= ABILITY_MAX;
      }
    }

    this.REMAINING_SELECTIONS_LBL.setText(this.levelUpMode ? (this.levelUpPick < 0 ? 1 : 0) : mgr.availPoints);
    this.updateFocusedAbilityLabels();
  }

  updateFocusedAbilityLabels() {
    const score = this.getScore(this.selectedAttribute);
    const cost = this.levelUpMode ? 1 : costToIncreaseAbility(score);
    const mod = Math.floor((score - 10) / 2);
    this.COST_POINTS_LBL?.setText?.(String(cost));
    this.LBL_ABILITY_MOD?.setText?.(formatAbilityModifier(mod));
    const strRef = CharGenAbilities.ABILITY_DESC_STRREF[this.selectedAttribute];
    const desc = strRef != null
      ? (GameState.TLKManager.GetStringById?.(strRef)?.Value ?? '')
      : '';
    this.LB_DESC?.setItem?.(desc || null);

    // The picked ability's name and score are highlighted.
    const palette = guiTextPalette();
    const points = this.pointButtons();
    const names = this.nameLabels();
    for(const attr of ATTRIBUTES){
      const rgb = rgbArgs(attr === this.selectedAttribute ? palette.highlight : palette.standard);
      for(const control of [points[attr], names[attr]]){
        control?.defaultColor?.setRGB(...rgb);
        control?.setTextColor?.(...rgb);
      }
    }
  }

  /** Back drops the changes: the scores return to the character's and the points to 30. */
  discardChanges() {
    for(const attr of ATTRIBUTES){
      this.setScore(attr, this.getCreatureBase(attr));
    }
    GameState.CharGenManager.availPoints = GameState.CharGenManager.rebuild?.points ?? CHARGEN_ABILITY_POINTS;
  }

  getAttributeCost(index = 0){
    return costToIncreaseAbility(this.getScore(index));
  }

  reset(){
    GameState.CharGenManager.availPoints = GameState.CharGenManager.rebuild?.points ?? CHARGEN_ABILITY_POINTS;
    GameState.CharGenManager.str = 8;
    GameState.CharGenManager.dex = 8;
    GameState.CharGenManager.con = 8;
    GameState.CharGenManager.wis = 8;
    GameState.CharGenManager.int = 8;
    GameState.CharGenManager.cha = 8;
    if(this.creature){
      this.creature.str = 8;
      this.creature.dex = 8;
      this.creature.con = 8;
      this.creature.wis = 8;
      this.creature.int = 8;
      this.creature.cha = 8;
    }
  }
  

  /** Y takes the recommended picks. */
  triggerControllerYPress() {
    this.BTN_RECOMMENDED?.click();
  }

  /** A and Start accept. */
  triggerControllerAPress() {
    this.pressControl(this.BTN_ACCEPT);
  }

  triggerControllerStartPress() {
    this.triggerControllerAPress();
  }

  /** Up and down go from score to score; left and right lower and raise the picked one. */
  triggerControllerDUpPress() {
    this.focusPickedScore();
    super.triggerControllerDUpPress();
  }

  triggerControllerDDownPress() {
    this.focusPickedScore();
    super.triggerControllerDDownPress();
  }

  triggerControllerDLeftPress() {
    GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
    this.tryDecrease(this.selectedAttribute);
    this.updateButtonStates();
  }

  triggerControllerDRightPress() {
    GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
    this.tryIncrease(this.selectedAttribute);
    this.updateButtonStates();
  }

  private focusPickedScore() {
    this.setActiveControl(this.pointButtons()[this.selectedAttribute], false);
  }

  /** Pad button symbols drawn on this menu's controls. */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    this.addPadGlyph(glyphs, 'y', this.BTN_RECOMMENDED);
    this.addPadGlyph(glyphs, 'a', this.BTN_ACCEPT);
    return glyphs;
  }

}
