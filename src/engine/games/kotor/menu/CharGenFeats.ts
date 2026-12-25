import type { PadControlGlyph } from "@engine/gui/GameMenu";
import type { PadDirection } from "@engine/gui/padNavigation";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton } from "@engine/gui";
import type { GUIProtoItem } from "@engine/gui/GUIProtoItem";
import { GUIFeatItem } from "@engine/games/kotor/gui/GUIFeatItem";
import type { Creature } from "@engine/module/creature/Creature";
import { TalentFeat } from "@engine/talents";
import { GameState } from "@engine/runtime/GameState";
import { getBonusFeatPicksForLevel, getFeatPicksForLevel } from "@engine/rules/levelUp";
import {
  type FeatChooser,
  featPickSlots,
  featPicksFit,
  featRequirementsMet,
  hasFeatPrereqs,
} from "@engine/rules/featChoice";
import { companionFeatLevel, isFeatBarredForCompanion, isHiddenFeat } from "@engine/rules/grantedFeats";
import {
  SkillFlowStatus,
  getFeatId as resolveFeatId,
} from "@engine/gui/proto-item/protoItemVisuals";
import { guiTextPalette, rgbArgs } from "@engine/gui/guiTextPalette";
import { applyLevelUpTitle } from "@engine/games/kotor/menu/levelUpTitle";

/**
 * CharGenFeats class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file CharGenFeats.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class CharGenFeats extends GameMenu {

  MAIN_TITLE_LBL: GUILabel;
  SUB_TITLE_LBL: GUILabel;
  DESC_LBL: GUILabel;
  STD_SELECTIONS_REMAINING_LBL: GUILabel;
  STD_REMAINING_SELECTIONS_LBL: GUILabel;
  LB_FEATS: GUIListBox;
  LB_DESC: GUIListBox;
  LBL_NAME: GUILabel;
  BTN_RECOMMENDED: GUIButton;
  BTN_SELECT: GUIButton;
  BTN_ACCEPT: GUIButton;
  BTN_BACK: GUIButton;

  creature: Creature;
  selectedFeat: any = null;
  chosenFeats: number[] = [];
  /** Feats granted for the level being taken, shown as owned until the level-up is accepted. */
  grantedFeats: number[] = [];
  selectionsRemaining: number = 1;
  levelUpMode: boolean = false;
  levelUpAcceptCallback?: () => void;
  /**
   * KotOR adds or removes the highlighted feat with A (Enter) and accepts with
   * X; TSL has them the other way round.
   */
  protected acceptsWithA: boolean = false;

  constructor(){
    super();
    this.gui_resref = 'ftchrgen';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.BTN_BACK?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.revertChosenFeats();
        if(this.levelUpMode){
          this.levelUpMode = false;
          this.levelUpAcceptCallback = undefined;
          this.close();
          this.manager.MenuLevelUp?.stepCancelled?.();
          return;
        }
        this.close();
      });

      this.BTN_ACCEPT?.addEventListener('click', (e) => {
        e.stopPropagation();
        if(this.selectionsRemaining > 0) return;
        if(this.levelUpMode){
          this.levelUpAcceptCallback?.();
          this.levelUpAcceptCallback = undefined;
          this.levelUpMode = false;
          this.close();
          return;
        }
        this.manager.CharGenCustomPanel?.featCreationCompleted?.();
        this.close();
      });

      this.BTN_SELECT?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onSelectButton();
      });

      this.BTN_RECOMMENDED?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.applyRecommendedFeats();
      });

      resolve();
    });
  }

  show() {
    super.show();
    applyLevelUpTitle(this.MAIN_TITLE_LBL, this.levelUpMode);
    if(this.levelUpMode){
      this.creature = GameState.LevelUpManager?.creature || this.creature;
    }else{
      // Taking the step again starts over: last time's picks come off.
      this.revertChosenFeats();
      this.creature = GameState.CharGenManager.selectedCreature || this.creature;
    }
    this.chosenFeats = [];
    // InitiateFeats
    const grantedIds = this.collectAndAddGrantedFeats();
    const budget = this.pickBudget();
    this.selectionsRemaining = budget.normal + budget.bonus;
    this.LB_FEATS.setProtoBuilder(this.getFeatItemClass());
    this.buildFeatList();
    this.updateSelectionsLabel();

    const finishIfNoPicks = () => {
      // : if no picks remain, auto OnAcceptButton
      if(this.selectionsRemaining > 0) return;
      if(this.levelUpMode){
        this.BTN_ACCEPT?.click();
        return;
      }
      this.manager.CharGenCustomPanel?.featCreationCompleted?.();
      this.close();
    };

    const showGrantedThenFinish = () => {
      if(grantedIds.length){
        void this.showGrantedFeats(grantedIds).then(finishIfNoPicks);
      }else{
        finishIfNoPicks();
      }
    };

    // OnPanelAdded:
    // if granted flag: ShowTutorialWindow(0x12); if shown, SetCallback(ShowGranted);
    // else AddPanel(skill_info_box) immediately.
    if(grantedIds.length){
      const tutorialShown = GameState.TutorialManager?.showWindow?.(0x12) === true;
      if(tutorialShown){
        const confirm = GameState.MenuManager.InGameConfirm;
        if(confirm){
          confirm.onOk = () => {
            showGrantedThenFinish();
          };
        }else{
          showGrantedThenFinish();
        }
      }else{
        showGrantedThenFinish();
      }
    }else{
      finishIfNoPicks();
    }
  }

  /** AddGrantedFeats + return newly granted feat ids for ShowGranted. */
  collectAndAddGrantedFeats(): number[] {
    if(!this.creature) return [];
    if(this.levelUpMode){
      // The level-up adds these when it is accepted; until then they only show as owned.
      const draft = GameState.LevelUpManager?.draft;
      this.grantedFeats = draft ? GameState.LevelUpManager.draftGrantedFeats(this.creature, draft) : [];
      return this.grantedFeats.slice();
    }
    this.grantedFeats = [];
    const mainClass = this.creature.getMainClass();
    if(!mainClass) return [];
    return GameState.CharGenManager.applyGrantedFeats(this.creature as any, mainClass);
  }

  /** ShowGranted — TLK 0xa512 (42258). */
  async showGrantedFeats(featIds: number[]): Promise<void> {
    await GameState.MenuManager.EnsureSkillInfoMenu?.();
    const skillInfo = GameState.MenuManager.MenuSkillInfo;
    if(!skillInfo?.openWithContent) return;
    const message =
      GameState.TLKManager.GetStringById?.(42258)?.Value
      ?? GameState.TLKManager.TLKStrings?.[42258]?.Value
      ?? 'You have been granted the following feats:';
    // SetSkillList(feats, 1) — skill-entry feat branch.
    const feats = featIds
      .filter((id) => !isHiddenFeat(id))
      .map((id) => GameState.SWRuleSet.feats[id])
      .filter((f): f is NonNullable<typeof f> => !!f);
    await new Promise<void>((resolve) => {
      skillInfo.openWithContent(message, feats, () => resolve());
    });
  }

  protected getFeatItemClass(): typeof GUIProtoItem {
    return GUIFeatItem;
  }

  setCreature(creature: Creature){
    this.creature = creature;
  }

  selectFeat(feat: any) {
    this.selectedFeat = feat;
    const name = feat?.name != null
      ? (GameState.TLKManager.GetStringById?.(feat.name)?.Value
        ?? GameState.TLKManager.TLKStrings?.[feat.name]?.Value
        ?? '')
      : '';
    const desc = feat?.description != null
      ? (GameState.TLKManager.GetStringById?.(feat.description)?.Value
        ?? GameState.TLKManager.TLKStrings?.[feat.description]?.Value
        ?? '')
      : '';
    this.LBL_NAME?.setText(name);
    this.LB_DESC?.setItem?.(desc);
    this.updateSelectButtonState();
    this.refreshFeatSlotVisuals();
  }

  /**
   * DetermineFeat / BuildButtons:
   * chosen-this-session → 4 / button Remove;
   * owned → 1; available (CanChooseFeat) → 0; else locked → 3.
   */
  getFeatSlotStatus(feat: any): SkillFlowStatus {
    if(!feat || !this.creature) return SkillFlowStatus.Locked;
    const featId = this.getFeatId(feat);
    if(this.chosenFeats.indexOf(featId) >= 0) return SkillFlowStatus.Chosen;
    if(this.creature.getHasFeat(featId) || this.grantedFeats.indexOf(featId) >= 0) return SkillFlowStatus.Owned;
    if(this.canChooseFeat(feat)) return SkillFlowStatus.Available;
    return SkillFlowStatus.Locked;
  }

  /**
   * OnEnterFeat — enable Select for Available (Add Feat) and Chosen (Remove Feat).
   * TLK 0x9637 "Add" / 0x9638 "Remove" + 0xa5f7 "Feat".
   */
  updateSelectButtonState(){
    const btn = this.BTN_SELECT;
    if(!btn) return;
    const status = this.getFeatSlotStatus(this.selectedFeat);
    const enabled = status === SkillFlowStatus.Available || status === SkillFlowStatus.Chosen;
    // disableSelection removes the control from MenuGetActiveUIElements — use only when disabled.
    btn.disableSelection = !enabled;
    const verbRef = status === SkillFlowStatus.Chosen ? 0x9638 : 0x9637;
    const verb =
      GameState.TLKManager.GetStringById?.(verbRef)?.Value
      ?? GameState.TLKManager.TLKStrings?.[verbRef]?.Value
      ?? (status === SkillFlowStatus.Chosen ? 'Remove' : 'Add');
    const noun =
      GameState.TLKManager.GetStringById?.(0xa5f7)?.Value
      ?? GameState.TLKManager.TLKStrings?.[0xa5f7]?.Value
      ?? 'Feat';
    btn.setText?.(`${verb} ${noun}`);
    if(enabled){
      btn.setBorderColor?.(...rgbArgs(guiTextPalette().selectBorder));
      btn.setTextColor?.(...rgbArgs(guiTextPalette().standard));
    }else{
      btn.setTextColor?.(0.5, 0.5, 0.5);
    }
  }

  refreshFeatSlotVisuals(){
    const children = this.LB_FEATS?.children;
    if(!children) return;
    for(let i = 0; i < children.length; i++){
      const row = children[i] as any;
      if(typeof row.refreshSlotVisuals === 'function'){
        row.refreshSlotVisuals();
      }
    }
  }

  private getFeatId(feat: any): number {
    return resolveFeatId(feat);
  }

  /**
   * OnFeatPicked — Add (status 0) or Remove (status 1) chosen feat.
   */
  onSelectButton() {
    if(!this.creature || !this.selectedFeat) return;
    const status = this.getFeatSlotStatus(this.selectedFeat);
    if(status === SkillFlowStatus.Chosen){
      this.removeChosenFeat(this.getFeatId(this.selectedFeat));
      return;
    }
    if(status === SkillFlowStatus.Available){
      this.addChosenFeat(this.getFeatId(this.selectedFeat));
    }
  }

  /** @deprecated use onSelectButton */
  pickSelectedFeat() {
    this.onSelectButton();
  }

  /**
   * AddChosenFeat — move feat into session picks, spend a selection.
   */
  addChosenFeat(featId: number) {
    if(!this.creature || this.selectionsRemaining <= 0) return;
    if(this.chosenFeats.indexOf(featId) >= 0) return;
    if(this.creature.getHasFeat(featId) && this.chosenFeats.indexOf(featId) < 0){
      // Permanently owned — not a session pick.
      return;
    }
    const feat = GameState.SWRuleSet.feats[featId];
    if(!feat || !this.canChooseFeat(feat)) return;
    this.creature.addFeat(new TalentFeat(featId));
    this.chosenFeats.push(featId);
    this.selectionsRemaining--;
    this.updateSelectionsLabel();
    this.buildFeatList();
    // Keep focus on the feat just added so Remove Feat is available.
    this.selectFeat(feat);
  }

  /**
   * RemoveChosenFeat — unpick session feat and cascade dependents.
   */
  removeChosenFeat(featId: number) {
    if(!this.creature) return;
    const idx = this.chosenFeats.indexOf(featId);
    if(idx < 0) return;

    const removeOne = (id: number) => {
      const cIdx = this.chosenFeats.indexOf(id);
      if(cIdx < 0) return;
      this.chosenFeats.splice(cIdx, 1);
      const fIdx = this.creature.feats?.findIndex((f: any) => f.id == id) ?? -1;
      if(fIdx >= 0) this.creature.feats.splice(fIdx, 1);
      this.selectionsRemaining++;
    };

    removeOne(featId);

    // Cascade: drop chosen feats whose prereqs are no longer met.
    let changed = true;
    while(changed){
      changed = false;
      for(let i = this.chosenFeats.length - 1; i >= 0; i--){
        const id = this.chosenFeats[i];
        const feat = GameState.SWRuleSet.feats[id];
        if(!feat) continue;
        if(!hasFeatPrereqs(feat, this.chooser())){
          removeOne(id);
          changed = true;
        }
      }
    }

    this.updateSelectionsLabel();
    this.buildFeatList();
    const feat = GameState.SWRuleSet.feats[featId];
    if(feat) this.selectFeat(feat);
  }

  /** The class whose feat list the chart shows. */
  private featClass(): any {
    const draft = this.levelUpMode ? GameState.LevelUpManager?.draft : null;
    if(draft && this.creature){
      const cls = GameState.LevelUpManager.draftClass(this.creature, draft);
      if(cls) return cls;
    }
    return this.creature?.getMainClass?.() || this.creature?.classes?.[0];
  }

  /** Normal and bonus feat picks this screen hands out. */
  private pickBudget(): { normal: number; bonus: number } {
    const draft = this.levelUpMode ? GameState.LevelUpManager?.draft : null;
    if(draft){
      return { normal: draft.normalFeatPicks | 0, bonus: draft.bonusFeatPicks | 0 };
    }
    const cls = this.featClass();
    return {
      normal: cls ? getFeatPicksForLevel(cls, 1) : 0,
      bonus: cls ? getBonusFeatPicksForLevel(cls, 1) : 0,
    };
  }

  /** The character the requirements are checked against (after this level, when levelling up). */
  private chooser(): FeatChooser {
    const draft = this.levelUpMode ? GameState.LevelUpManager?.draft ?? null : null;
    const chooser = GameState.LevelUpManager.featChooser(this.creature, draft, this.chosenFeats);
    const granted = this.grantedFeats;
    const hasFeat = chooser.hasFeat;
    chooser.hasFeat = (id) => hasFeat(id) || granted.indexOf(id) >= 0;
    return chooser;
  }

  /** Owned on creature, granted this level or picked this session (FeatAcquired +). */
  private hasFeatOrChosen(featId: number): boolean {
    if(this.chosenFeats.indexOf(featId) >= 0) return true;
    if(this.grantedFeats.indexOf(featId) >= 0) return true;
    return !!this.creature?.getHasFeat(featId);
  }

  /**
   * A feat can be picked when it is on the class list as a normal or bonus feat, not owned or
   * picked, requirements met (level, attack bonus, abilities, prerequisite
   * feats, skill), and a pick of the right kind left.
   */
  canChooseFeat(feat: any): boolean {
    if(!this.creature || !feat) return false;
    const cls = this.featClass();
    if(!cls) return false;
    if(cls.isFeatAvailable && !cls.isFeatAvailable(feat)) return false;
    if(isFeatBarredForCompanion(feat, this.creature.getTag?.() || '')) return false;
    const featId = this.getFeatId(feat);
    if(this.hasFeatOrChosen(featId)) return false;
    if(this.selectionsRemaining <= 0) return false;
    if(!featRequirementsMet(feat, this.chooser())) return false;
    const feats = GameState.SWRuleSet.feats;
    const slots = [...this.chosenFeats, featId].map((id) => featPickSlots(cls.getFeatStatus?.(feats[id])));
    const budget = this.pickBudget();
    return featPicksFit(slots, budget.normal, budget.bonus);
  }

  /** Take the class's recommended feats, in recommended order, with the picks left. */
  applyRecommendedFeats() {
    if(!this.creature) return;
    const cls = this.featClass();
    if(!cls) return;

    this.revertChosenFeats();
    const feats = GameState.SWRuleSet.feats;
    const ranked: { id: number; recom: number }[] = [];
    for(let i = 0; i < feats.length; i++){
      const feat = feats[i];
      if(!feat || feat.constant == '****') continue;
      const recom = feat.getRecom?.(cls) | 0;
      if(recom > 0) ranked.push({ id: i, recom });
    }
    ranked.sort((a, b) => a.recom - b.recom);
    for(const { id } of ranked){
      if(this.selectionsRemaining <= 0) break;
      if(!this.canChooseFeat(feats[id])) continue;
      this.creature.addFeat(new TalentFeat(id));
      this.chosenFeats.push(id);
      this.selectionsRemaining--;
    }
    this.updateSelectionsLabel();
    this.buildFeatList();
  }

  revertChosenFeats() {
    if(!this.creature?.feats) return;
    for(const featId of this.chosenFeats){
      const idx = this.creature.feats.findIndex((f: any) => f.id == featId);
      if(idx >= 0){
        this.creature.feats.splice(idx, 1);
      }
    }
    this.chosenFeats = [];
    const budget = this.pickBudget();
    this.selectionsRemaining = budget.normal + budget.bonus;
  }

  updateSelectionsLabel() {
    this.STD_REMAINING_SELECTIONS_LBL?.setText(String(this.selectionsRemaining));
    this.STD_SELECTIONS_REMAINING_LBL?.setText(String(this.selectionsRemaining));
  }

  /** @deprecated use collectAndAddGrantedFeats */
  addGrantedFeats() {
    this.collectAndAddGrantedFeats();
  }

  buildFeatList() {
    const feats = GameState.SWRuleSet.feats;
    const featCount = GameState.SWRuleSet.featCount;
    const list = [];
    const tag = this.creature?.getTag?.() || '';
    if(this.creature){
      const mainClass = this.featClass();
      if(mainClass){
        for (let i = 0; i < featCount; i++) {
          const feat = feats[i];
          if (!feat || feat.constant == '****') continue;
          if (isFeatBarredForCompanion(feat, tag)) continue;
          // A companion's own feats show although the class list leaves them out.
          if (companionFeatLevel(feat, tag) > 0) {
            list.push(feat);
            continue;
          }
          if (!mainClass.isFeatAvailable(feat)) continue;
          const status = mainClass.getFeatStatus(feat);
          if (this.hasFeatOrChosen(i) || status == 0 || status == 1 || status == 2) {
            list.push(feat);
          }
        }
      }
    }

    const isUnsetPrereq = (id: any) => {
      if(id == null || id === '****') return true;
      const n = id | 0;
      return n < 0 || n === 0xFFFFFFFF || !feats[n];
    };
    const groups = [];
    for (let i = 0; i < list.length; i++) {
      const feat = list[i];
      // CreateFeatChart: only root feats (no prereq) start a group.
      if (!isUnsetPrereq(feat.prereqFeat1) || !isUnsetPrereq(feat.prereqFeat2)) continue;

      const group = [];
      group.push(feat);
      const rootId = this.getFeatId(feat);
      for (let j = 0; j < featCount; j++) {
        const chainFeat = feats[j];
        if (!chainFeat || chainFeat.constant == '****') continue;
        if (chainFeat.prereqFeat1 != rootId && chainFeat.prereqFeat2 != rootId) continue;
        if (isFeatBarredForCompanion(chainFeat, tag)) continue;
        if (!isUnsetPrereq(chainFeat.prereqFeat1) && !isUnsetPrereq(chainFeat.prereqFeat2)) {
          group[2] = chainFeat;
        } else {
          group[1] = chainFeat;
        }
      }
      if (group.length) {
        groups.push(group);
      }
    }
    groups.sort((groupa, groupb) => {
      const a = groupa[0]?.toolsCategories ?? 0;
      const b = groupb[0]?.toolsCategories ?? 0;
      return a > b ? 1 : -1;
    });
    this.LB_FEATS.setItems(groups);
    // Keep selection chrome after rebuild (e.g. after picking a prereq feat).
    if(this.selectedFeat){
      this.refreshFeatSlotVisuals();
      this.updateSelectButtonState();
    }else{
      const first = groups[0]?.[0];
      if(first) this.selectFeat(first);
    }
  }
  

  /** Y takes the recommended picks. */
  triggerControllerYPress() {
    this.BTN_RECOMMENDED?.click();
  }

  triggerControllerAPress() {
    this.pressControl(this.acceptsWithA ? this.BTN_ACCEPT : this.BTN_SELECT);
  }

  /** Start does the same as A. */
  triggerControllerStartPress() {
    this.triggerControllerAPress();
  }

  triggerControllerXPress() {
    this.pressControl(this.acceptsWithA ? this.BTN_SELECT : this.BTN_ACCEPT);
  }

  /** The directions move the highlight through the chart. */
  private moveInChart(dir: PadDirection) {
    this.padNavigateChart(this.LB_FEATS, this.selectedFeat, dir, (feat) => this.selectFeat(feat));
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


  /** Pad button symbols drawn on this menu's controls. */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    this.addPadGlyph(glyphs, 'x', this.acceptsWithA ? this.BTN_SELECT : this.BTN_ACCEPT);
    this.addPadGlyph(glyphs, 'y', this.BTN_RECOMMENDED);
    this.addPadGlyph(glyphs, 'a', this.acceptsWithA ? this.BTN_ACCEPT : this.BTN_SELECT);
    return glyphs;
  }

}
