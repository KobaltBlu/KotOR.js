import { GameState } from "@engine/runtime/GameState";
import type { GUIControl, GUIButton, GUILabel, GUIProgressBar } from "@engine/gui";
import { TextureLoader } from "@engine/loaders";
import type { Creature } from "@engine/module/creature/Creature";
import { OdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";
import { EffectArrows } from "@engine/games/effectArrows";
import { portraitMark } from "@engine/games/portraitArrows";
import { MenuTop as K1_MenuTop } from "@engine/games/kotor/menu/MenuTop";

/** "Party order can not be changed in the Party Select screen." */
const TLK_NO_ORDER_CHANGE = 119903;

/**
 * MenuTop class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuTop.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuTop extends K1_MenuTop {

  declare LBLH_EQU: GUIControl;
  declare LBLH_INV: GUIControl;
  declare LBLH_CHA: GUIControl;
  declare LBLH_ABI: GUIControl;
  declare LBLH_MSG: GUIControl;
  declare LBLH_JOU: GUIControl;
  declare LBLH_MAP: GUIControl;
  declare LBLH_OPT: GUIControl;
  declare BTN_EQU: GUIButton;
  declare BTN_INV: GUIButton;
  declare BTN_CHAR: GUIButton;
  declare BTN_ABI: GUIButton;
  declare BTN_MSG: GUIButton;
  declare BTN_JOU: GUIButton;
  declare BTN_MAP: GUIButton;
  declare BTN_OPT: GUIButton;
  declare LBL_CHARNAME: GUILabel;
  declare LBL_TOP_CLASS1: GUILabel;
  declare LBL_TOP_CLASS2: GUILabel;
  declare LBL_TOP_CLASS1LEVEL: GUILabel;
  declare LBL_TOP_CLASS2LEVEL: GUILabel;
  declare LBL_SECTITLE: GUILabel;
  declare LBL_BACK3: GUILabel;
  declare LBL_BACK2: GUILabel;
  declare LBL_BACK1: GUILabel;
  declare LBL_CHAR1: GUILabel;
  declare LBL_DISABLE1: GUILabel;
  declare LBL_DEBILATATED1: GUILabel;
  declare LBL_CMBTEFCTINC1: GUILabel;
  declare LBL_CMBTEFCTRED1: GUILabel;
  declare LBL_LEVELUP1: GUILabel;
  declare LBL_CHAR2: GUILabel;
  declare LBL_LEVELUP2: GUILabel;
  declare BTN_CHANGE2: GUIButton;
  declare LBL_CHAR3: GUILabel;
  declare LBL_LEVELUP3: GUILabel;
  declare BTN_CHANGE3: GUIButton;
  declare PB_VIT1: GUIProgressBar;
  declare PB_FORCE1: GUIProgressBar;

  constructor(){
    super();
    this.gui_resref = 'top_p';
    this.background = '';
    this.voidFill = false;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      this.bindTab(this.BTN_MSG, () => this.manager.MenuPartySelection);
      this.bindTab(this.BTN_JOU, () => this.manager.MenuJournal);
      this.BTN_MAP.addEventListener('click', (e) => {
        e.stopPropagation();
        if(GameState.PartyManager.DisableMap || this.manager.GetCurrentMenu() === this.manager.MenuMap) return;
        this.changeTab(this.manager.MenuMap);
      });
      this.bindTab(this.BTN_OPT, () => this.manager.MenuOptions);
      this.bindTab(this.BTN_CHAR, () => this.manager.MenuCharacter);
      this.bindTab(this.BTN_ABI, () => this.manager.MenuAbilities);
      this.bindTab(this.BTN_INV, () => this.manager.MenuInventory);
      this.bindTab(this.BTN_EQU, () => this.manager.MenuEquipment);

      this.bindTopHighlight(this.BTN_EQU, this.LBLH_EQU, () => this.manager.MenuEquipment);
      this.bindTopHighlight(this.BTN_INV, this.LBLH_INV, () => this.manager.MenuInventory);
      this.bindTopHighlight(this.BTN_CHAR, this.LBLH_CHA, () => this.manager.MenuCharacter);
      this.bindTopHighlight(this.BTN_ABI, this.LBLH_ABI, () => this.manager.MenuAbilities);
      this.bindTopHighlight(this.BTN_MSG, this.LBLH_MSG, () => this.manager.MenuPartySelection);
      this.bindTopHighlight(this.BTN_JOU, this.LBLH_JOU, () => this.manager.MenuJournal);
      this.bindTopHighlight(this.BTN_MAP, this.LBLH_MAP, () => this.manager.MenuMap);
      this.bindTopHighlight(this.BTN_OPT, this.LBLH_OPT, () => this.manager.MenuOptions);

      this.setTabHelp();

      this.BTN_CHANGE2.addEventListener('click', () => this.changeLeader(1));
      this.BTN_CHANGE3.addEventListener('click', () => this.changeLeader(2));

      GameState.PartyManager.AddEventListener('change', (pm: Creature) => {
        this.UpdatePartyUI();
      });

      this.recalculatePosition();
      resolve();
    });
  }

  show() {
    super.show();
    this.toggleNavUI(true);
    this.UpdatePartyUI();
  }

  toggleNavUI(visible = true) {
    if (!visible) {
      this.LBLH_OPT.hide();
      this.LBLH_MAP.hide();
      this.LBLH_JOU.hide();
      this.LBLH_MSG.hide();
      this.LBLH_ABI.hide();
      this.LBLH_CHA.hide();
      this.LBLH_INV.hide();
      this.LBLH_EQU.hide();
      this.BTN_OPT.hide();
      this.BTN_MAP.hide();
      this.BTN_JOU.hide();
      this.BTN_MSG.hide();
      this.BTN_ABI.hide();
      this.BTN_CHAR.hide();
      this.BTN_INV.hide();
      this.BTN_EQU.hide();
    } else {
      this.LBLH_OPT.show();
      this.LBLH_MAP.show();
      this.LBLH_JOU.show();
      this.LBLH_MSG.show();
      this.LBLH_ABI.show();
      this.LBLH_CHA.show();
      this.LBLH_INV.show();
      this.LBLH_EQU.show();
      this.BTN_OPT.show();
      this.BTN_MAP.show();
      this.BTN_JOU.show();
      this.BTN_MSG.show();
      this.BTN_ABI.show();
      this.BTN_CHAR.show();
      this.BTN_INV.show();
      this.BTN_EQU.show();
    }
  }

  /** Hand the lead `steps` standing members down the party, passing over the fallen. */
  changeLeader(steps: number) {
    if(this.manager.GetCurrentMenu() === this.manager.MenuPartySelection){
      this.manager.InGameConfirm.fromStringRef(TLK_NO_ORDER_CHANGE);
      return;
    }
    const party = GameState.PartyManager.party;
    if(party.every((member) => member.isDead())) return;
    let index = 0;
    while(steps > 0){
      index = (index + 1) % party.length;
      if(!party[index].isDead()) steps--;
    }
    if(index === 0) return;
    GameState.PartyManager.SwitchLeaderAtIndex(index);
    this.playGuiSound('gui_scroll');
  }

  onTabUpdate(delta: number) {
    super.onTabUpdate(delta);
    if(!this.characterAt(0)) return;
    this.UpdatePartyUI();
    // The bar itself isn't updated with the screens, so the marks pulse here.
    for(const mark of [this.LBL_LEVELUP1, this.LBL_LEVELUP2, this.LBL_LEVELUP3]) mark?.update(delta);
  }

  protected readonly effectArrows = new EffectArrows(this);

  /** The leader's most serious condition, or else an arrow for each effect. */
  protected markLeader(leader: Creature) {
    const mark = portraitMark(leader);
    this.LBL_LEVELUP1.setPulsingAlpha(true, false, true);
    if(mark === 'levelup') this.LBL_LEVELUP1.show();
    else this.LBL_LEVELUP1.hide();
    if(mark === 'debilitated') this.LBL_DEBILATATED1.show();
    else this.LBL_DEBILATATED1.hide();

    const icons = mark === 'none' ? leader.effectIconList : [];
    for(const good of [true, false]){
      this.effectArrows.draw(good ? 'good' : 'bad', icons.filter((icon) => icon.good === good).length, {
        base: good ? this.LBL_CMBTEFCTINC1 : this.LBL_CMBTEFCTRED1,
        portrait: this.LBL_CHAR1,
        good,
        leader: true,
      });
    }
  }

  /** Whether the change buttons may show; the equipment screen puts them away. */
  protected changeButtonsShown = true;

  showChangeButtons(show: boolean) {
    this.changeButtonsShown = show;
    for(const [index, button] of [this.BTN_CHANGE2, this.BTN_CHANGE3].entries()){
      if(show && GameState.PartyManager.party[index + 1]) button?.show();
      else button?.hide();
    }
  }

  /** A companion the equipment screen shows in the leader's place. */
  protected shownCompanion: Creature | undefined;

  showCompanion(companion: Creature | undefined) {
    this.shownCompanion = companion;
    this.UpdatePartyUI();
  }

  /** Who the bar shows in place `nth`. */
  protected characterAt(nth: number): Creature | undefined {
    return (nth === 0 && this.shownCompanion) || GameState.PartyManager.party[nth];
  }

  UpdatePartyUI() {
    for (let i = 0; i < GameState.PartyManager.MaxSize; i++) {
      const partyMember = this.characterAt(i);
      if(!partyMember){
        this.TogglePartyMember(i, false);
        continue;
      }
      const portTextureRef = partyMember.getPortraitResRef();
      
      this.TogglePartyMember(i, true);
      let pmBG = this.getControlByName('LBL_CHAR' + (i + 1));
      if (pmBG.getFillTextureName() != portTextureRef) {
        void pmBG.setFillTextureName(portTextureRef);
      }
      if (i == 0) {
        (this.getControlByName('PB_VIT' + (i + 1)) as GUIProgressBar).setProgress(partyMember.getHP() / partyMember.getMaxHP() * 100);
        (this.getControlByName('PB_FORCE' + (i + 1)) as GUIProgressBar).setProgress(partyMember.getFP() / partyMember.getMaxFP() * 100);
      }
    }
  }

  TogglePartyMember(nth = 0, bVisible = false) {
    const character = this.characterAt(nth);
    switch (nth) {
      case 0:
        this.getControlByName('LBL_CMBTEFCTRED' + (nth + 1)).hide();
        this.getControlByName('LBL_CMBTEFCTINC' + (nth + 1)).hide();
        this.getControlByName('LBL_DISABLE' + (nth + 1)).hide();
        this.markLeader(character);
        this.getControlByName('LBL_BACK' + (nth + 1)).show();
        this.getControlByName('LBL_CHAR' + (nth + 1)).show();
        this.getControlByName('LBL_BACK' + (nth + 1)).show();
        this.getControlByName('PB_FORCE' + (nth + 1)).show();
        this.getControlByName('PB_VIT' + (nth + 1)).show();

        this.LBL_CHARNAME.setText(character.getName());

        if (character.classes[0]) {
          this.LBL_TOP_CLASS1.setText(character.classes[0].getName());
          this.LBL_TOP_CLASS1LEVEL?.setText(character.classes[0].level);
          this.LBL_TOP_CLASS1.show();
          this.LBL_TOP_CLASS1LEVEL?.show();
          // this.LBL_TOP_CLASS1.extent.top = 98;
          // this.LBL_TOP_CLASS1.recalculate;
        }else{
          this.LBL_TOP_CLASS1?.hide();
          this.LBL_TOP_CLASS1LEVEL?.hide();
        }

        if (character.classes[1]) {
          this.LBL_TOP_CLASS2?.setText(character.classes[1].getName());
          this.LBL_TOP_CLASS2LEVEL?.setText(character.classes[1].level);
          this.LBL_TOP_CLASS2?.show();
          this.LBL_TOP_CLASS2LEVEL?.show();
        }else{
          this.LBL_TOP_CLASS2?.hide();
          this.LBL_TOP_CLASS2LEVEL?.hide();
        }

      break;
      default:
        if (!bVisible) {
          this.getControlByName('LBL_LEVELUP' + (nth + 1)).hide();
          this.getControlByName('LBL_CHAR' + (nth + 1)).hide();
          this.getControlByName('BTN_CHANGE' + (nth + 1)).hide();
        } else {
          if(character.canLevelUp()){
            this.getControlByName('LBL_LEVELUP' + (nth + 1)).show();
          }else{
            this.getControlByName('LBL_LEVELUP' + (nth + 1)).hide();
          }
          this.getControlByName('LBL_CHAR' + (nth + 1)).show();
          if(this.changeButtonsShown) this.getControlByName('BTN_CHANGE' + (nth + 1)).show();
        }
      break;
    }
  }

  CloseAllOtherMenus() {
    // Messages lies over the journal it was opened from: both go.
    if(this.manager.GetCurrentMenu() === this.manager.MenuMessages) this.manager.MenuMessages.close();
    let currentMenu = this.manager.GetCurrentMenu();
    if (currentMenu == this.manager.MenuAbilities || currentMenu == this.manager.MenuInventory || currentMenu == this.manager.MenuJournal || currentMenu == this.manager.MenuMap || currentMenu == this.manager.MenuMessages || currentMenu == this.manager.MenuFeedback || currentMenu == this.manager.MenuOptions || currentMenu == this.manager.MenuCharacter || currentMenu == this.manager.MenuPartySelection || currentMenu == this.manager.MenuEquipment) {
      currentMenu.close();
    }
  }
  
}
