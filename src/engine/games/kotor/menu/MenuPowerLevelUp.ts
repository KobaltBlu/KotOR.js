import type { PadControlGlyph } from "@engine/gui/GameMenu";
import type { PadDirection } from "@engine/gui/padNavigation";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton } from "@engine/gui";
import { GUIFeatItem } from "@engine/games/kotor/gui/GUIFeatItem";
import { GameState } from "@engine/runtime/GameState";
import { LevelUpManager } from "@engine/managers/LevelUpManager";
import { addSpellToDraft, removeSpellFromDraft } from "@engine/rules/levelUp";
import {
  buildForcePowerChart,
  canChooseForcePower,
  isPlayerOnlyPower,
  recommendedForcePowers,
  type ForcePowerChooser,
} from "@engine/rules/forcePowerChart";
import type { TalentSpell } from "@engine/talents/TalentSpell";
import { SkillFlowStatus } from "@engine/gui/proto-item/protoItemVisuals";
import { guiTextPalette, rgbArgs } from "@engine/gui/guiTextPalette";

/** "Only the main character can select this feat." */
const TLK_MAIN_CHARACTER_ONLY = 42470;

/**
 * MenuPowerLevelUp — (pwrlvlup) the level-up force power chart: each row a
 * power chain (up to three tiers with arrows), as the feat chart. Picks go
 * into the level-up draft; Back restores the picks the step opened with.
 */
export class MenuPowerLevelUp extends GameMenu {

  MAIN_TITLE_LBL: GUILabel;
  SUB_TITLE_LBL: GUILabel;
  REMAINING_SELECTIONS_LBL: GUILabel;
  SELECTIONS_REMAINING_LBL: GUILabel;
  DESC_LBL: GUILabel;
  LB_POWERS: GUIListBox;
  LB_DESC: GUIListBox;
  LBL_POWER: GUILabel;
  RECOMMENDED_BTN: GUIButton;
  SELECT_BTN: GUIButton;
  ACCEPT_BTN: GUIButton;
  BACK_BTN: GUIButton;

  /** The highlighted power (the chart rows read it as `selectedFeat`). */
  selectedFeat: TalentSpell | null = null;
  /** The draft's picks and remaining count when the step opened (restored by Back). */
  private openedWith: { spells: number[]; remaining: number } | null = null;

  constructor(){
    super();
    this.gui_resref = 'pwrlvlup';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.BACK_BTN?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.restoreOpenedPicks();
        this.close();
        GameState.MenuManager.MenuLevelUp?.stepCancelled?.();
      });
      this._button_b = this.BACK_BTN;

      this.ACCEPT_BTN?.addEventListener('click', (e) => {
        e.stopPropagation();
        const draft = LevelUpManager.draft;
        if(!draft || draft.powerPicksRemaining > 0) return;
        this.openedWith = null;
        this.close();
        GameState.MenuManager.MenuLevelUp?.powersStepDone?.();
      });

      this.SELECT_BTN?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onSelectButton();
      });

      this.RECOMMENDED_BTN?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.applyRecommended();
      });

      resolve();
    });
  }

  openForLevelUp() {
    const draft = LevelUpManager.draft;
    this.openedWith = draft ? { spells: draft.spellsAdded.slice(), remaining: draft.powerPicksRemaining } : null;
    this.selectedFeat = null;
    this.open();
  }

  show() {
    super.show();
    this.LB_POWERS?.setProtoBuilder?.(GUIFeatItem);
    this.buildPowerList();
    this.updateRemaining();
  }

  private get spells(): TalentSpell[] {
    return (GameState.SWRuleSet?.spells || []) as TalentSpell[];
  }

  /** The level-up as the chart rules see it. */
  private chooser(): ForcePowerChooser | null {
    const draft = LevelUpManager.draft;
    const creature = LevelUpManager.creature;
    if(!draft || !creature) return null;
    return {
      classId: draft.classId,
      totalLevel: draft.newTotalLevel,
      isPlayer: LevelUpManager.isPlayersCharacter(creature),
      picksRemaining: draft.powerPicksRemaining | 0,
      owns: (id) => !!creature.getHasSpell?.(id) || (draft.grantedSpells || []).indexOf(id) >= 0,
      chosen: (id) => draft.spellsAdded.indexOf(id) >= 0,
    };
  }

  private updateRemaining() {
    const left = LevelUpManager.draft?.powerPicksRemaining | 0;
    this.REMAINING_SELECTIONS_LBL?.setText?.(String(left));
    this.SELECTIONS_REMAINING_LBL?.setText?.(String(left));
  }

  buildPowerList() {
    const rows = buildForcePowerChart(this.spells);
    this.LB_POWERS?.setItems?.(rows);
    if(this.selectedFeat){
      this.refreshSlotVisuals();
      this.updateSelectButtonState();
    }else if(rows[0]?.[0]){
      this.selectFeat(rows[0][0]);
    }
  }

  /** Chosen this level → Chosen; known → Owned; learnable now → Available; else Locked. */
  getFeatSlotStatus(spell: TalentSpell): SkillFlowStatus {
    const chooser = this.chooser();
    if(!spell || !chooser) return SkillFlowStatus.Locked;
    if(chooser.chosen(spell.id)) return SkillFlowStatus.Chosen;
    if(chooser.owns(spell.id)) return SkillFlowStatus.Owned;
    if(canChooseForcePower(spell, chooser)) return SkillFlowStatus.Available;
    return SkillFlowStatus.Locked;
  }

  /** A power a companion can't learn; choosing it says why. */
  private isBarred(spell: TalentSpell | null | undefined): boolean {
    const chooser = this.chooser();
    return !!spell && !!chooser && !chooser.isPlayer && isPlayerOnlyPower(spell.id) && !chooser.owns(spell.id);
  }

  /** Highlight a power: its name and description, and the Select button's state. */
  selectFeat(spell: TalentSpell) {
    this.selectedFeat = spell;
    this.LBL_POWER?.setText?.(this.tlk(spell?.name));
    this.LB_DESC?.setItem?.(this.tlk(spell?.spelldesc ?? (spell as any)?.description));
    this.updateSelectButtonState();
    this.refreshSlotVisuals();
  }

  /** @deprecated use selectFeat */
  selectSpell(spell: TalentSpell) {
    this.selectFeat(spell);
  }

  private tlk(strref: number | undefined): string {
    if(strref == null || strref < 0) return '';
    return GameState.TLKManager.GetStringById?.(strref)?.Value
      ?? GameState.TLKManager.TLKStrings?.[strref]?.Value
      ?? '';
  }

  updateSelectButtonState() {
    const btn = this.SELECT_BTN;
    if(!btn) return;
    const status = this.getFeatSlotStatus(this.selectedFeat as TalentSpell);
    const enabled = status === SkillFlowStatus.Available || status === SkillFlowStatus.Chosen;
    btn.disableSelection = !enabled && !this.isBarred(this.selectedFeat as TalentSpell);
    if(enabled){
      btn.setBorderColor?.(...rgbArgs(guiTextPalette().selectBorder));
      btn.setTextColor?.(...rgbArgs(guiTextPalette().standard));
    }else{
      btn.setTextColor?.(0.5, 0.5, 0.5);
    }
  }

  refreshSlotVisuals() {
    const rows = this.LB_POWERS?.children;
    if(!rows) return;
    for(let i = 0; i < rows.length; i++){
      (rows[i] as any).refreshSlotVisuals?.();
    }
  }

  /** Add the highlighted power, or take back one chosen this level (and the tiers built on it). */
  onSelectButton() {
    const draft = LevelUpManager.draft;
    const spell = this.selectedFeat;
    if(!draft || !spell) return;
    const status = this.getFeatSlotStatus(spell);
    if(status === SkillFlowStatus.Chosen){
      this.removeChosen(spell.id);
    }else if(status === SkillFlowStatus.Available){
      addSpellToDraft(draft, spell.id);
    }else{
      if(this.isBarred(spell)) this.manager.InGameConfirm?.fromStringRef(TLK_MAIN_CHARACTER_ONLY);
      return;
    }
    this.updateRemaining();
    this.buildPowerList();
  }

  /** @deprecated use onSelectButton */
  pickSelected() {
    this.onSelectButton();
  }

  /** Drop a chosen power and any chosen power that no longer has its prerequisites. */
  private removeChosen(spellId: number) {
    const draft = LevelUpManager.draft;
    const chooser = this.chooser();
    if(!draft || !chooser) return;
    removeSpellFromDraft(draft, spellId);
    let changed = true;
    while(changed){
      changed = false;
      for(const id of draft.spellsAdded.slice()){
        const spell = this.spells[id];
        const met = (spell?.prerequisites ?? []).every((p) => chooser.owns(p) || chooser.chosen(p));
        if(!met){
          removeSpellFromDraft(draft, id);
          changed = true;
        }
      }
    }
  }

  /** Take the recommended powers for the creature's alignment with the picks left. */
  applyRecommended() {
    const draft = LevelUpManager.draft;
    const chooser = this.chooser();
    const creature = LevelUpManager.creature as { goodEvil?: number } | null;
    if(!draft || !chooser) return;
    for(const spell of recommendedForcePowers(this.spells, chooser, creature?.goodEvil ?? 50)){
      addSpellToDraft(draft, spell.id);
    }
    this.updateRemaining();
    this.buildPowerList();
  }

  private restoreOpenedPicks() {
    const draft = LevelUpManager.draft;
    if(!draft || !this.openedWith) return;
    draft.spellsAdded = this.openedWith.spells.slice();
    draft.powerPicksRemaining = this.openedWith.remaining;
    this.openedWith = null;
  }

  /** Y takes the recommended picks. */
  triggerControllerYPress() {
    this.RECOMMENDED_BTN?.click();
  }

  /** A and Start accept. */
  triggerControllerAPress() {
    this.pressControl(this.ACCEPT_BTN);
  }

  triggerControllerStartPress() {
    this.triggerControllerAPress();
  }

  /** X picks the highlighted power. */
  triggerControllerXPress() {
    this.pressControl(this.SELECT_BTN);
  }

  /** The directions move the highlight through the chart. */
  private moveInChart(dir: PadDirection) {
    this.padNavigateChart(this.LB_POWERS, this.selectedFeat, dir, (spell) => this.selectFeat(spell));
  }

  triggerControllerDUpPress() {
    this.moveInChart('up');
  }

  triggerControllerDDownPress() {
    this.moveInChart('down');
  }

  triggerControllerDLeftPress() {
    this.moveInChart('left');
  }

  triggerControllerDRightPress() {
    this.moveInChart('right');
  }

  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    this.addPadGlyph(glyphs, 'x', this.SELECT_BTN);
    this.addPadGlyph(glyphs, 'y', this.RECOMMENDED_BTN);
    this.addPadGlyph(glyphs, 'a', this.ACCEPT_BTN);
    return glyphs;
  }
}
