import type { PadControlGlyph } from "@engine/gui/GameMenu";
import type { PadDirection } from "@engine/gui/padNavigation";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton } from "@engine/gui";
import type { Creature } from "@engine/module/creature/Creature";
import { GUIFeatItem } from "@engine/games/kotor/gui/GUIFeatItem";
import { GUISpellItem } from "@engine/gui/proto-item/GUISpellItem";
import { GUICreatureSkill } from "@engine/gui/proto-item/GUICreatureSkill";
import { type TalentFeat } from "@engine/talents/TalentFeat";
import type { TalentSpell } from "@engine/talents/TalentSpell";
import type { TalentSkill } from "@engine/talents/TalentSkill";
import { isUnknownSecretPower } from "@engine/rules/forcePowerChart";
import { SWRuleSet } from "@engine/rules/SWRuleSet";
import { SkillFlowStatus } from "@engine/gui/proto-item/protoItemVisuals";
import {
  buildSortedFeatIds,
  buildSortedPowerIds,
  createInGameFeatChart,
  createInGamePowerChart,
  encodeSpellSubRadial,
  featChainDepth,
  isSpellChartRoot,
  spellSubRadialFamily,
  spellSubRadialPriority,
  spellSubRadialSlot,
  type SkillFlowCreature,
  type SpellSubRadialFields,
} from "@engine/games/abilitiesMenu";
import { guiTextPalette, K1_TEXT_PALETTE } from "@engine/gui/guiTextPalette";
import { labelChangeButtons, statBonusColour } from "@engine/games/characterMenu";
import { CrewSwitcher } from "@engine/games/crewSwitcher";

export type { SkillFlowCreature, SpellSubRadialFields };

enum AbilityFilter {
  SKILLS = 1,
  POWERS = 2,
  FEATS = 3
}

/** TLK strrefs for the detail labels of the skill and power views. */
const STRREF_SKILL_RANK = 0x62b;
const STRREF_BONUS = 0x7d81;
const STRREF_TOTAL = 0xa3b0;
const STRREF_POWER_RANK = 0x9317;
const STRREF_POWER_TOTAL = 0xa3b1;
const STRREF_ALIGN_LIGHT = 0xa3a2;
const STRREF_ALIGN_DARK = 0xa3a3;
const STRREF_COST = 0xbb10;
const STRREF_UNKNOWN_POWER = 125555;
const STRREF_UNKNOWN_POWER_DESC = 125556;

/** Tutorial windows shown on entering each view. */
const TUTORIAL_SKILLS = 36;
const TUTORIAL_FEATS = 37;
const TUTORIAL_POWERS = 38;

/**
 * MenuAbilities class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuAbilities.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuAbilities extends GameMenu {
  /** @deprecated Prefer abilitiesMenu; kept for call-site compatibility. */
  static featChainDepth = featChainDepth;
  static buildSortedFeatIds = buildSortedFeatIds;
  static createInGameFeatChart = createInGameFeatChart;
  static encodeSpellSubRadial = encodeSpellSubRadial;
  static spellSubRadialPriority = spellSubRadialPriority;
  static spellSubRadialSlot = spellSubRadialSlot;
  static spellSubRadialFamily = spellSubRadialFamily;
  static buildSortedPowerIds = buildSortedPowerIds;
  static isSpellChartRoot = isSpellChartRoot;
  static createInGamePowerChart = createInGamePowerChart;

  LBL_INFOBG: GUILabel;
  LB_DESC: GUIListBox;
  LB_DESC_FEATS: GUIListBox;
  LBL_PORTRAIT: GUILabel;
  LB_ABILITY: GUIListBox;
  LBL_NAME: GUILabel;
  LBL_SKILLRANK: GUILabel;
  LBL_RANKVAL: GUILabel;
  LBL_BONUS: GUILabel;
  LBL_BONUSVAL: GUILabel;
  LBL_TOTAL: GUILabel;
  LBL_TOTALVAL: GUILabel;
  BTN_POWERS: GUIButton;
  BTN_SKILLS: GUIButton;
  BTN_FEATS: GUIButton;
  BTN_EXIT: GUIButton;
  BTN_CHANGE1: GUIButton;
  BTN_CHANGE2: GUIButton;

  filter: AbilityFilter = AbilityFilter.SKILLS;
  /** The skill chosen in the skill list. */
  selectedSkill: TalentSkill | null = null;
  /** KotOR names the alignment a power favours in its cost label; TSL just says "Cost". */
  protected powerCostShowsAlignment = true;
  /** Whose abilities are on show. */
  crew = new CrewSwitcher();
  /** The feat focused in the feat chart. */
  selectedFeat: TalentFeat | any = null;
  /** The power focused in the power chart. */
  selectedPower: any = null;

  constructor(){
    super();
    this.gui_resref = 'abilities';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    this.childMenu = this.manager.MenuTop;
    return new Promise<void>((resolve) => {
      this.BTN_EXIT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
      this._button_b = this.BTN_EXIT;

      this.BTN_SKILLS.addEventListener('click', (e) => {
        e.stopPropagation();
        this.filter = AbilityFilter.SKILLS;
        this.updateFilter();
      });

      this.BTN_POWERS.addEventListener('click', (e) => {
        e.stopPropagation();
        this.filter = AbilityFilter.POWERS;
        this.updateFilter();
      });

      this.BTN_FEATS.addEventListener('click', (e) => {
        e.stopPropagation();
        this.filter = AbilityFilter.FEATS;
        this.updateFilter();
      });

      this.BTN_CHANGE1?.addEventListener('click', (e) => {
        e.stopPropagation();
        if(this.crew.isActive()) return;
        if(GameState.PartyManager.party.length > 1){
          GameState.PartyManager.SwitchLeaderAtIndex(1);
          this.refreshAfterPartyChange();
        }
      });
      this.BTN_CHANGE2?.addEventListener('click', (e) => {
        e.stopPropagation();
        if(this.crew.isActive()) return;
        if(GameState.PartyManager.party.length > 2){
          GameState.PartyManager.SwitchLeaderAtIndex(2);
          this.refreshAfterPartyChange();
        }
      });

      labelChangeButtons(this);

      this.crew.bind(this, () => this.refreshAfterPartyChange());

      GameState.PartyManager.AddEventListener('change', () => {
        if(!this.isVisible()) return;
        this.refreshAfterPartyChange();
      });

      resolve();
    });
  }

  /**
   * Refresh party swap portraits (BTN_CHANGE1/2) to match current party order.
   * Mirrors MenuCharacter / MenuEquipment — K1 abilities.gui uses these controls.
   */
  updatePartyMemberButtons() {
    if(this.crew.isActive()){
      this.crew.draw(this);
      return;
    }
    this.crew.drawArrows(this, false);
    this.BTN_CHANGE1?.hide();
    this.BTN_CHANGE2?.hide();
    for(let i = 0; i < GameState.PartyManager.party.length; i++){
      if(i == 0) continue;
      const btn_change = this.getControlByName('BTN_CHANGE' + i);
      if(!btn_change) continue;
      const partyMember = GameState.PartyManager.party[i];
      if(!partyMember) continue;
      btn_change.show();
      const portraitResRef = partyMember.getPortraitResRef();
      if(btn_change.getFillTextureName() != portraitResRef){
        btn_change.setFillTextureName(portraitResRef);
      }
    }
  }

  /** The change-character key: true when it moved on to the next of the crew. */
  nextCrewMember(): boolean {
    if(!this.crew.isActive()) return false;
    this.crew.next();
    GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
    this.refreshAfterPartyChange();
    return true;
  }

  updateSelectedPortrait() {
    const creature = this.crew.creature();
    if(!creature || !this.LBL_PORTRAIT) return;
    const portraitResRef = creature.getPortraitResRef();
    if(this.LBL_PORTRAIT.getFillTextureName() != portraitResRef){
      this.LBL_PORTRAIT.setFillTextureName(portraitResRef);
    }
  }

  /** Another character starts each view at its first entry; the same one keeps what was chosen. */
  protected forgetChoices() {
    this.selectedSkill = null;
    this.selectedPower = null;
    this.selectedFeat = null;
  }

  refreshAfterPartyChange() {
    this.forgetChoices();
    this.updateSelectedPortrait();
    this.updatePartyMemberButtons();
    this.updateFilter();
  }

  show() {
    super.show();
    this.forgetChoices();
    this.crew.reset();
    this.crew.refresh();
    this.manager.MenuTop?.LBLH_ABI?.onHoverIn?.();
    this.updateSelectedPortrait();
    this.updatePartyMemberButtons();
    this.updateFilter();
  }

  getFilteredItems(): any[] {
    const creature = this.crew.creature();
    if(!creature) return [];
    switch(this.filter){
      case AbilityFilter.SKILLS:
        return creature.skills.slice();
      case AbilityFilter.POWERS:
        return this.buildSpellsList(creature);
      case AbilityFilter.FEATS:
        return this.buildFeatList(creature);
    }
  }

  /**
   * The feat chart for the character.
   */
  buildFeatList(creature: Creature): any[][] {
    const feats = GameState.SWRuleSet?.feats ?? SWRuleSet.feats ?? [];
    return createInGameFeatChart(creature, feats, GameState.GameKey === GameEngineType.TSL);
  }

  /**
   * The Force power chart for the character.
   */
  buildSpellsList(creature: Creature): any[][] {
    const spells = GameState.SWRuleSet?.spells ?? SWRuleSet.spells ?? [];
    return createInGamePowerChart(creature, spells, GameState.GameKey === GameEngineType.TSL);
  }

  private tlk(strRef: number): string {
    return GameState.TLKManager.GetStringById(strRef)?.Value
      ?? GameState.TLKManager.TLKStrings?.[strRef]?.Value
      ?? '';
  }

  private setLabelStrRef(control: GUILabel | undefined, strRef: number) {
    if(!control) return;
    const text = this.tlk(strRef);
    if(text != null && text !== ''){
      control.setText(text);
    }
  }

  private clearDetailPanel() {
    this.LBL_RANKVAL?.setText('');
    this.LBL_BONUSVAL?.setText('');
    this.LBL_TOTALVAL?.setText('');
    this.LBL_NAME?.setText('');
    this.LB_DESC?.setItem?.(null);
    this.LB_DESC_FEATS?.setItem?.(null);
  }

  /** K1 abilities.gui has only LB_DESC; TSL abilities_p also has LB_DESC_FEATS for feats. */
  private featDescriptionList(): GUIListBox | undefined {
    return this.LB_DESC_FEATS ?? this.LB_DESC;
  }

  /**
   * Show a skill's rank, bonus, total and description.
   */
  selectSkill(skill: TalentSkill) {
    this.selectedSkill = skill || null;
    const creature = this.crew.creature();
    if(!creature || !skill){
      this.clearDetailPanel();
      return;
    }

    const skillId = skill.id | 0;
    const baseRank = creature.getSkillRank(skillId, true);
    const total = creature.getSkillRank(skillId, false);
    const bonus = total - baseRank;

    this.LBL_RANKVAL?.setText(String(baseRank));
    this.LBL_TOTALVAL?.setText(String(total));
    this.LBL_NAME?.setText(skill.getName?.() || '');

    const colour = statBonusColour(bonus);
    this.LBL_BONUSVAL?.setTextColor?.(colour.r, colour.g, colour.b);
    this.LBL_BONUSVAL?.setText(bonus > 0 ? '+' + bonus : String(bonus));
    this.setLabelStrRef(this.LBL_BONUS, STRREF_BONUS);

    const description = skill.getDescription?.() || '';
    this.LB_DESC?.setItem?.(description || null);
  }

  /** What the character's alignment adds to or takes off a power's listed cost. */
  protected getPowerCostChange(creature: Creature, _spell: any, base: number, goodEvil: string): number {
    if(goodEvil !== 'G' && goodEvil !== 'E') return 0;
    const row = GameState.SWRuleSet.forceAdjustments[Math.min(10, Math.max(0, Math.floor(creature.getGoodEvil() / 10)))];
    const mult = goodEvil === 'G' ? row?.goodcost : row?.evilcost;
    // The adjusted cost rounds to the nearest point.
    return isFinite(mult) && mult > 0 ? Math.floor(base * mult + 0.5) - base : 0;
  }

  /**
   * Show a power's Force point cost, adjusted for the character.
   */
  selectPower(spell: any) {
    this.selectedPower = spell || null;
    this.refreshFeatSlotVisuals();
    if(!spell){
      this.clearDetailPanel();
      return;
    }

    const creature = this.crew.creature();
    const base = parseInt(String(spell.forcepoints ?? spell.forcePoints ?? 0), 10) || 0;
    const goodEvil = String(spell.goodevil ?? spell.goodEvil ?? '-').toUpperCase().charAt(0);

    const delta = creature ? this.getPowerCostChange(creature, spell, base, goodEvil) : 0;
    let alignPrefix = '';
    if(creature && (goodEvil === 'G' || goodEvil === 'E')){
      const band = Math.min(10, Math.max(0, Math.floor(creature.getGoodEvil() / 10)));
      if(!this.powerCostShowsAlignment){
        alignPrefix = '';
      }else if(band < 5){
        alignPrefix = this.tlk(STRREF_ALIGN_LIGHT);
      }else if(band > 5){
        alignPrefix = this.tlk(STRREF_ALIGN_DARK);
      }
    }

    const costWord = this.tlk(STRREF_COST) || 'Cost';
    const bonusLabel = alignPrefix ? `${alignPrefix} ${costWord}` : costWord;
    this.LBL_BONUS?.setText(bonusLabel);

    // A cheaper power is a bonus, a dearer one a penalty.
    const colour = statBonusColour(-delta);
    this.LBL_BONUSVAL?.setTextColor?.(colour.r, colour.g, colour.b);
    this.LBL_BONUSVAL?.setText(delta > 0 ? '+' + delta : String(delta));
    this.LBL_RANKVAL?.setText(String(base));
    this.LBL_TOTALVAL?.setText(String(base + delta));

    const nameRef = parseInt(String(spell.name), 10);
    this.LBL_NAME?.setText(!isNaN(nameRef) && nameRef >= 0 ? this.tlk(nameRef) : (spell.label || ''));

    const descRef = parseInt(String(spell.spelldesc), 10);
    const description = !isNaN(descRef) && descRef >= 0 ? this.tlk(descRef) : '';
    this.LB_DESC?.setItem?.(description || null);
    if(GameState.GameKey === GameEngineType.TSL && isUnknownSecretPower(creature, spell.id)) this.describeUnknownPower();
  }

  /** TSL keeps a secret power's name and cost to itself until it is learned. */
  private describeUnknownPower() {
    this.LBL_NAME?.setText(this.tlk(STRREF_UNKNOWN_POWER));
    this.LB_DESC?.setItem?.(this.tlk(STRREF_UNKNOWN_POWER_DESC) || null);
    const colour = statBonusColour(0);
    this.LBL_BONUSVAL?.setTextColor?.(colour.r, colour.g, colour.b);
    this.LBL_BONUSVAL?.setText('--');
    this.LBL_RANKVAL?.setText('--');
    this.LBL_TOTALVAL?.setText('--');
  }

  /**
   * Feats on this screen always draw in the in-game style; the focused one
   * gets the yellow pulsing border.
   */
  getFeatSlotStatus(_feat: TalentFeat | any): SkillFlowStatus {
    return SkillFlowStatus.InGame;
  }

  /**
   * Show a feat's name and description, and mark it focused in the chart.
   */
  selectFeat(feat: TalentFeat | any) {
    this.selectedFeat = feat || null;
    this.refreshFeatSlotVisuals();

    if(!feat){
      this.clearDetailPanel();
      return;
    }

    const nameRef = typeof feat.name === 'number' ? feat.name : parseInt(String(feat.name), 10);
    const descRef = typeof feat.description === 'number' ? feat.description : parseInt(String(feat.description), 10);

    this.LBL_NAME?.setText(
      !isNaN(nameRef) && nameRef >= 0 ? this.tlk(nameRef) : (feat.label || '')
    );

    const description = !isNaN(descRef) && descRef >= 0 ? this.tlk(descRef) : '';
    this.featDescriptionList()?.setItem?.(description || null);
  }

  /** Redraw the focus border on the visible feat or power rows. */
  refreshFeatSlotVisuals(){
    const children = this.LB_ABILITY?.children;
    if(!children) return;
    for(let i = 0; i < children.length; i++){
      const row = children[i] as any;
      if(typeof row.refreshSlotVisuals === 'function'){
        row.refreshSlotVisuals();
      }
    }
  }

  /** The entry chosen before, if the chart still has it, with its row brought into view. */
  private keptInChart(items: any[][], kept: any): any | undefined {
    const row = kept ? items.findIndex((group) => group?.includes(kept)) : -1;
    if(row < 0) return undefined;
    if(row > this.LB_ABILITY.bottomVisibleIndex) this.LB_ABILITY.setTopVisible(row);
    return kept;
  }

  private firstPowerInList(items: any[][]): any | undefined {
    for(let i = 0; i < items.length; i++){
      const group = items[i];
      if(!group) continue;
      for(let j = 0; j < group.length; j++){
        if(group[j]) return group[j];
      }
    }
    return undefined;
  }

  private firstFeatInList(items: any[][]): TalentFeat | undefined {
    for(let i = 0; i < items.length; i++){
      const group = items[i];
      if(!group) continue;
      for(let j = 0; j < group.length; j++){
        if(group[j]) return group[j];
      }
    }
    return undefined;
  }

  /**
   * Only a character whose newest class is a Jedi one has a Powers view; the
   * others fall back to their skills.
   */
  protected updatePowersTab(): void {
    const classes = this.crew.creature()?.classes?.filter(Boolean) ?? [];
    if(classes[classes.length - 1]?.isJedi?.()){
      this.BTN_POWERS?.show();
      return;
    }
    this.BTN_POWERS?.hide();
    if(this.filter === AbilityFilter.POWERS) this.filter = AbilityFilter.SKILLS;
  }

  updateFilter(){
    if(!this.LB_ABILITY) return;
    this.updatePowersTab();

    this.LB_ABILITY.show();
    this.LB_DESC?.hide();
    this.LB_DESC_FEATS?.hide();
    this.LB_DESC?.setItem?.(null);
    this.LB_DESC_FEATS?.setItem?.(null);
    const items = this.getFilteredItems();
    const kept = this.filter === AbilityFilter.POWERS ? this.selectedPower : this.selectedFeat;

    // Selected tab in the highlight colour (KotOR's pure yellow), the others in the standard colour.
    const palette = guiTextPalette();
    const selectedColor = palette === K1_TEXT_PALETTE ? { r: 1, g: 1, b: 0 } : palette.highlight;
    const paintTab = (btn: GUIButton | undefined, selected: boolean) => {
      if(!btn?.setTextColor) return;
      const c = selected ? selectedColor : palette.standard;
      btn.setTextColor(c.r, c.g, c.b);
    };
    paintTab(this.BTN_SKILLS, this.filter === AbilityFilter.SKILLS);
    paintTab(this.BTN_POWERS, this.filter === AbilityFilter.POWERS);
    paintTab(this.BTN_FEATS, this.filter === AbilityFilter.FEATS);

    switch(this.filter){
      case AbilityFilter.SKILLS:
        this.LB_ABILITY.setProtoBuilder(GUICreatureSkill);
        // Keep LB_ABILITY's padding from the GUI file.
        this.LB_DESC?.show();
        this.LBL_BONUS?.show();
        this.LBL_BONUSVAL?.show();
        this.LBL_TOTAL?.show();
        this.LBL_TOTALVAL?.show();
        this.LBL_SKILLRANK?.show();
        this.LBL_RANKVAL?.show();
        this.LBL_INFOBG?.show();
        this.setLabelStrRef(this.LBL_SKILLRANK, STRREF_SKILL_RANK);
        this.setLabelStrRef(this.LBL_BONUS, STRREF_BONUS);
        this.setLabelStrRef(this.LBL_TOTAL, STRREF_TOTAL);
        this.LB_ABILITY.onSelected = (skill: TalentSkill) => {
          this.selectSkill(skill);
        };
        this.LB_ABILITY.setItems(items, items.length ? { selectIndex: Math.max(0, items.indexOf(this.selectedSkill)) } : undefined);
        GameState.TutorialManager?.showWindow?.(TUTORIAL_SKILLS);
      break;
      case AbilityFilter.POWERS:
        this.LB_ABILITY.setProtoBuilder(GUISpellItem);
        this.LB_DESC?.show();
        this.LBL_BONUS?.show();
        this.LBL_BONUSVAL?.show();
        this.LBL_TOTAL?.show();
        this.LBL_TOTALVAL?.show();
        this.LBL_SKILLRANK?.show();
        this.LBL_RANKVAL?.show();
        this.LBL_INFOBG?.show();
        this.setLabelStrRef(this.LBL_SKILLRANK, STRREF_POWER_RANK);
        this.setLabelStrRef(this.LBL_TOTAL, STRREF_POWER_TOTAL);
        this.LB_ABILITY.onSelected = (group: any[]) => {
          const spell = Array.isArray(group) ? group.find((s) => !!s) : group;
          this.selectPower(spell);
        };
        this.LB_ABILITY.setItems(items);
        {
          const chosen = this.keptInChart(items, kept) ?? this.firstPowerInList(items as any[][]);
          if(chosen) this.selectPower(chosen);
          else this.clearDetailPanel();
        }
        GameState.TutorialManager?.showWindow?.(TUTORIAL_POWERS);
      break;
      case AbilityFilter.FEATS:
        this.LB_ABILITY.setProtoBuilder(GUIFeatItem);
        // K1: only LB_DESC exists. TSL: LB_DESC_FEATS for feats tab.
        this.featDescriptionList()?.show();
        this.LBL_BONUS?.hide();
        this.LBL_BONUSVAL?.hide();
        this.LBL_TOTAL?.hide();
        this.LBL_TOTALVAL?.hide();
        this.LBL_SKILLRANK?.hide();
        this.LBL_RANKVAL?.hide();
        this.LBL_INFOBG?.hide();
        this.LB_ABILITY.onSelected = (group: TalentFeat[]) => {
          const feat = Array.isArray(group) ? group.find((f) => !!f) : group;
          this.selectFeat(feat);
        };
        this.LB_ABILITY.setItems(items);
        {
          const chosen = this.keptInChart(items, kept) ?? this.firstFeatInList(items as any[][]);
          if(chosen) this.selectFeat(chosen);
          else this.clearDetailPanel();
        }
        GameState.TutorialManager?.showWindow?.(TUTORIAL_FEATS);
      break;
    }
  }

  triggerControllerBumperLPress() {
    this.manager.MenuTop.BTN_CHAR.click();
  }

  triggerControllerBumperRPress() {
    this.manager.MenuTop.BTN_MSG.click();
  }

  /**
   * On the powers and feats views the directions move the highlight through the
   * chart; left and right sound even where there is nothing to go to.
   */
  private moveInChart(dir: PadDirection): boolean {
    if(this.filter === AbilityFilter.SKILLS) return false;
    const moved = this.filter === AbilityFilter.POWERS
      ? this.padNavigateChart(this.LB_ABILITY, this.selectedPower, dir, (spell) => this.selectPower(spell))
      : this.padNavigateChart(this.LB_ABILITY, this.selectedFeat, dir, (feat) => this.selectFeat(feat));
    if(!moved && (dir === 'left' || dir === 'right')){
      GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
    }
    return true;
  }

  triggerControllerDUpPress() {
    if(!this.moveInChart('up')) super.triggerControllerDUpPress();
  }

  triggerControllerDDownPress() {
    if(!this.moveInChart('down')) super.triggerControllerDDownPress();
  }

  triggerControllerDLeftPress() {
    if(!this.moveInChart('left')) super.triggerControllerDLeftPress();
  }

  triggerControllerDRightPress() {
    if(!this.moveInChart('right')) super.triggerControllerDRightPress();
  }

  /** X cycles the view: skills, powers, feats. */
  triggerControllerXPress() {
    this.padNextView()?.click();
  }

  /** View button X moves to next (skills, powers, feats, wrapping). */
  protected padNextView(): GUIButton | undefined {
    const order: [AbilityFilter, GUIButton][] = [
      [AbilityFilter.SKILLS, this.BTN_SKILLS],
      [AbilityFilter.POWERS, this.BTN_POWERS],
      [AbilityFilter.FEATS, this.BTN_FEATS],
    ];
    const views = order.filter(([, btn]) => btn && btn.isVisible() && !btn.disableSelection);
    if(!views.length) return undefined;
    const at = views.findIndex(([filter]) => filter === this.filter);
    return views[(at + 1) % views.length][1];
  }


  /** Pad button symbols drawn on this menu's controls. */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    this.addPadGlyph(glyphs, 'x', this.padNextView());
    return glyphs;
  }

}
