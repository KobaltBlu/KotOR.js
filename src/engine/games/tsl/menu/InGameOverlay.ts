import { orderSwitchWeapons } from "@engine/actions/orderSwitchWeapons";
import { Anchor } from "@core/enums/gui/Anchor";
import { GameState } from "@engine/runtime/GameState";
import { LBL_MapView } from "@engine/gui";
import type { GUILabel, GUIButton, GUICheckBox, GUIProgressBar } from "@engine/gui";
import { InGameOverlay as K1_InGameOverlay, type SlotTooltips } from "@engine/games/kotor/menu/InGameOverlay";
import { pulseJournalMark } from "@engine/games/journalMark";
import { ActionMenuManager } from "@engine/menu/ActionMenuManager";
import { TalentObject } from "@engine/talents";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import type { OdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";
import { TextureLoader } from "@engine/loaders/TextureLoader";
import { EngineModeController } from '@engine/runtime/EngineModeController';
import { addPartyPortraits } from "@engine/games/partyPortraits";
import type { GFFObject } from "@core/resource/GFFObject";
import { GUINode } from "@engine/gui/GUINode";
import { KeyMapAction } from "@core/enums/controls/KeyMapAction";
import { askSoloMode } from "@engine/menu/soloModeQuery";

/** The frames around the action slots. */
const SLOT_FRAME = { r: 0.4, g: 0.4, b: 0.3 };

const TLK_HELP_EQUIP = 31387;
const TLK_HELP_INVENTORY = 48621;
const TLK_HELP_CHARACTER = 48782;
const TLK_HELP_ABILITIES = 48623;
const TLK_HELP_PARTY_SELECTION = 124289;
const TLK_HELP_JOURNAL = 48627;
const TLK_HELP_MAP = 32181;
const TLK_HELP_OPTIONS = 1584;
const TLK_HELP_PAUSE = 48798;
const TLK_HELP_SOLO = 48799;
const TLK_HELP_STEALTH = 247;
const TLK_HELP_CLEAR_ACTION = 48800;
const TLK_HELP_CANCEL_COMBAT = 109864;
const TLK_HELP_SWITCH_WEAPONS = 49127;
const TLK_HELP_SLOTS: SlotTooltips = {
  up: 48784,
  down: 48802,
  self: [48803, 48804, 48805, 48806, 125001, 125002],
  target: [48792, 48807, 48808],
};

const preloadTextures = ['enemy_bar', 'hostilearrow', 'friend_bar', 'friendlyarrow', 'poison_bar'];
const preloadTexturesMap = new Map<string, OdysseyTexture>();

const ARROW_SCALE = 32;
const ARROW_SCALE_HALF = ARROW_SCALE / 2;
const ARROW_DIR_LEFT = 0;
const ARROW_DIR_DOWN = Math.PI/2;
const ARROW_DIR_RIGHT = Math.PI;

/**
 * InGameOverlay class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file InGameOverlay.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class InGameOverlay extends K1_InGameOverlay {

  declare LBL_MAPBORDER: GUILabel;
  declare LBL_MOULDING3: GUILabel;
  declare LBL_BACK3: GUILabel;
  declare LBL_BACK1: GUILabel;
  declare LBL_CHAR1: GUILabel;
  declare LBL_ARROW_MARGIN: GUILabel;
  declare LBL_COMBATBG3: GUILabel;
  declare LBL_MAP: GUILabel;
  declare BTN_ACTION5: GUIButton;
  declare BTN_ACTIONUP5: GUIButton;
  declare BTN_ACTIONDOWN5: GUIButton;
  declare LBL_ACTION5: GUIButton;
  declare LBL_CMBTMSGBG: GUILabel;
  declare LBL_MOULDING1: GUILabel;
  declare LBL_ACTIONDESCBG: GUILabel;
  declare LBL_ACTIONDESC: GUILabel;
  declare TB_STEALTH: GUICheckBox;
  declare TB_SOLO: GUICheckBox;
  declare LBL_MAPVIEW: GUILabel;
  declare BTN_MINIMAP: GUIButton;
  declare LBL_MENUBG: GUILabel;
  declare TB_PAUSE: GUICheckBox;
  declare BTN_SWAPWEAPONS: GUICheckBox;
  declare LBL_NAMEBG: GUILabel;
  declare LBL_HEALTHBG: GUILabel;
  declare BTN_MSG: GUIButton;
  declare BTN_JOU: GUIButton;
  declare BTN_MAP: GUIButton;
  declare BTN_OPT: GUIButton;
  declare BTN_CHAR: GUIButton;
  declare BTN_ABI: GUIButton;
  declare BTN_INV: GUIButton;
  declare BTN_EQU: GUIButton;
  declare LBL_BACK2: GUILabel;
  declare LBL_CHAR3: GUILabel;
  declare LBL_DISABLE3: GUILabel;
  declare LBL_DEBILATATED3: GUILabel;
  declare LBL_LEVELUP3: GUILabel;
  declare LBL_STEALTHXP: GUILabel;
  declare BTN_ACTION0: GUIButton;
  declare BTN_ACTIONUP0: GUIButton;
  declare BTN_ACTIONDOWN0: GUIButton;
  declare LBL_ACTION0: GUIButton;
  declare BTN_ACTION3: GUIButton;
  declare BTN_ACTIONUP3: GUIButton;
  declare BTN_ACTIONDOWN3: GUIButton;
  declare LBL_ACTION3: GUIButton;
  declare BTN_ACTION2: GUIButton;
  declare BTN_ACTIONUP2: GUIButton;
  declare BTN_ACTIONDOWN2: GUIButton;
  declare LBL_ACTION2: GUIButton;
  declare BTN_ACTION1: GUIButton;
  declare BTN_ACTIONUP1: GUIButton;
  declare BTN_ACTIONDOWN1: GUIButton;
  declare LBL_ACTION1: GUIButton;
  declare LBL_DARKSHIFT: GUILabel;
  declare PB_FORCE2: GUIProgressBar;
  declare PB_VIT2: GUIProgressBar;
  declare PB_VIT1: GUIProgressBar;
  declare LBL_DISABLE1: GUILabel;
  declare LBL_DEBILATATED1: GUILabel;
  declare LBL_LEVELUP1: GUILabel;
  declare LBL_CHAR2: GUILabel;
  declare LBL_DEBILATATED2: GUILabel;
  declare LBL_DISABLE2: GUILabel;
  declare PB_FORCE1: GUIProgressBar;
  declare PB_FORCE3: GUIProgressBar;
  declare PB_VIT3: GUIProgressBar;
  declare LBL_NAME: GUILabel;
  declare PB_HEALTH: GUIProgressBar;
  declare LBL_LEVELUP2: GUILabel;
  declare LBL_CMBTEFCTRED1: GUILabel;
  declare LBL_CMBTEFCTINC1: GUILabel;
  declare LBL_CMBTEFCTRED2: GUILabel;
  declare LBL_CMBTEFCTINC2: GUILabel;
  declare LBL_CMBTEFCTINC3: GUILabel;
  declare LBL_CMBTEFCTRED3: GUILabel;
  declare LBL_ARROW: GUILabel;
  declare LBL_JOURNAL: GUILabel;
  declare LBL_CASH: GUILabel;
  declare LBL_PLOTXP: GUILabel;
  declare LBL_ITEMRCVD: GUILabel;
  declare LBL_ITEMLOST: GUILabel;
  declare BTN_CLEARALL: GUIButton;
  declare LBL_LIGHTSHIFT: GUILabel;
  declare BTN_CHAR3: GUIButton;
  declare BTN_CHAR1: GUIButton;
  declare BTN_CHAR2: GUIButton;
  declare LBL_QUEUE0: GUILabel;
  declare LBL_QUEUE1: GUILabel;
  declare LBL_QUEUE2: GUILabel;
  declare LBL_QUEUE3: GUILabel;
  declare BTN_CLEARONE: GUIButton;
  declare BTN_CLEARONE2: GUIButton;
  declare BTN_TARGET0: GUIButton;
  declare BTN_TARGETUP0: GUIButton;
  declare BTN_TARGETDOWN0: GUIButton;
  declare LBL_TARGET0: GUIButton;
  declare BTN_TARGET1: GUIButton;
  declare BTN_TARGETUP1: GUIButton;
  declare BTN_TARGETDOWN1: GUIButton;
  declare LBL_TARGET1: GUIButton;
  declare BTN_TARGET2: GUIButton;
  declare BTN_TARGETUP2: GUIButton;
  declare BTN_TARGETDOWN2: GUIButton;
  declare LBL_TARGET2: GUIButton;
  declare LBL_CMBTMODEMSG: GUILabel;
  declare BTN_ACTION4: GUIButton;
  declare BTN_ACTIONUP4: GUIButton;
  declare BTN_ACTIONDOWN4: GUIButton;
  declare LBL_ACTION4: GUIButton;
  declare miniMap: LBL_MapView;

  constructor(){
    super();
    this.gui_resref = 'mipc28x6_p';
    this.background = '';
    this.voidFill = false;
  }

  protected onMenuGFFLoaded(gff: GFFObject): void {
    addPartyPortraits(gff, 3, { x: 0, y: -39 });
  }

  /** The leader's portrait opens their equipment, or the character sheet when a level is waiting. */
  onLeaderPortrait() {
    if(GameState.PartyManager.party[0]?.canLevelUp()) this.manager.MenuCharacter.open();
    else this.manager.MenuEquipment.open();
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    if(skipInit) return;
    return new Promise<void>(async (resolve, reject) => {

      //Auto scale anchor hack/fix
      this.BTN_ACTION5.anchor = Anchor.BottomLeft;
      this.BTN_ACTION5.recalculate();
      this.LBL_QUEUE0.anchor = Anchor.BottomCenter;
      this.LBL_QUEUE0.recalculate();

      this.tGuiPanel.hideFill();

      /*this.TB_STEALTH.hideBorder;
      this.TB_PAUSE.hideBorder();
      this.TB_SOLO.hideBorder();*/

      this.LBL_LIGHTSHIFT.hide();
      this.LBL_DARKSHIFT.hide();
      this.LBL_JOURNAL.hide();
      this.LBL_CASH.hide();
      this.LBL_PLOTXP.hide();
      this.LBL_STEALTHXP.hide();
      this.LBL_ITEMRCVD.hide();
      this.LBL_ITEMLOST.hide();

      //Map INIT
      //this.LBL_MAPBORDER.hideBorder;
      this.LBL_MAP.hide();
      this.LBL_ARROW_MARGIN.hide();
      this.LBL_ARROW?.hide();
      this.miniMap = new LBL_MapView(this.LBL_MAPVIEW);
      this.miniMap.setControl(this.LBL_MAPVIEW);
      this.miniMap.setSize(120, 120);

      this.LBL_CMBTEFCTRED1.hide();
      this.LBL_CMBTEFCTINC1.hide();
      this.LBL_LEVELUP1.hide();
      //this.LBL_LVLUPBG1.hide;
      this.LBL_DEBILATATED1.hide();
      this.LBL_DISABLE1.hide();

      this.LBL_CMBTEFCTRED2.hide();
      this.LBL_CMBTEFCTINC2.hide();
      this.LBL_LEVELUP2.hide();
      //this.LBL_LVLUPBG2.hide;
      this.LBL_DEBILATATED2.hide();
      this.LBL_DISABLE2.hide();

      this.LBL_CMBTEFCTRED3.hide();
      this.LBL_CMBTEFCTINC3.hide();
      this.LBL_LEVELUP3.hide();
      //this.LBL_LVLUPBG3.hide;
      this.LBL_DEBILATATED3.hide();
      this.LBL_DISABLE3.hide();


      this.LBL_ACTIONDESC.hide();
      this.LBL_ACTIONDESCBG.hide();

      this.LBL_NAME.hide();
      this.LBL_NAMEBG.hide();
      this.PB_HEALTH.hide();
      this.LBL_HEALTHBG.hide();

      this.LBL_CMBTMSGBG.hide();
      this.LBL_CMBTMODEMSG.hide();
      this.BTN_CLEARALL.hideBorder();
      this.hideCombatUI();


      this.BTN_MSG.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuPartySelection.open();
      });

      this.BTN_JOU.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuJournal.open();
      });

      this.BTN_MAP.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuMap.open();
      });

      this.BTN_OPT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuOptions.open();
      });

      this.BTN_CHAR.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuCharacter.open();
      });

      this.BTN_ABI.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuAbilities.open();
      });

      this.BTN_INV.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuInventory.open();
      });

      this.BTN_EQU.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuEquipment.open();
      });

      // Toggle the manual pause and clear any auto-pause.
      this.TB_PAUSE.addEventListener('click', (e) => {
        e.stopPropagation();
        GameState.AutoPauseManager.ToggleManualPause();
      });

      this.TB_SOLO.addEventListener('click', (e) => {
        e.stopPropagation();
        askSoloMode();
      });

      this.TB_STEALTH.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onStealthToggle();
      });

      // Swap to the other weapon set, as the Switch Weapons key does.
      this.BTN_SWAPWEAPONS?.addEventListener('click', (e) => {
        e.stopPropagation();
        const pc = GameState.PartyManager.getCurrentPlayer();
        if(pc) orderSwitchWeapons(pc);
      });

      this.BTN_MINIMAP?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuMap.open();
      });

      // Hover help for the HUD buttons, with their hotkey.
      const help: Array<[GUIButton | GUICheckBox | undefined, KeyMapAction, number]> = [
        [this.BTN_EQU, KeyMapAction.Equip, TLK_HELP_EQUIP],
        [this.BTN_INV, KeyMapAction.Inventory, TLK_HELP_INVENTORY],
        [this.BTN_CHAR, KeyMapAction.Character, TLK_HELP_CHARACTER],
        [this.BTN_ABI, KeyMapAction.SkillsAndFeats, TLK_HELP_ABILITIES],
        [this.BTN_MSG, KeyMapAction.Messages, TLK_HELP_PARTY_SELECTION],
        [this.BTN_JOU, KeyMapAction.Quests, TLK_HELP_JOURNAL],
        [this.BTN_MAP, KeyMapAction.Map, TLK_HELP_MAP],
        [this.BTN_MINIMAP, KeyMapAction.Map, TLK_HELP_MAP],
        [this.BTN_OPT, KeyMapAction.Options, TLK_HELP_OPTIONS],
        [this.TB_PAUSE, KeyMapAction.Pause, TLK_HELP_PAUSE],
        [this.TB_SOLO, KeyMapAction.PartyActive, TLK_HELP_SOLO],
        [this.TB_STEALTH, KeyMapAction.STEALTH, TLK_HELP_STEALTH],
        [this.BTN_CLEARONE, KeyMapAction.ClearOneAction, TLK_HELP_CLEAR_ACTION],
        [this.BTN_CLEARONE2, KeyMapAction.ClearOneAction, TLK_HELP_CLEAR_ACTION],
        [this.BTN_CLEARALL, KeyMapAction.CancleCombat, TLK_HELP_CANCEL_COMBAT],
        [this.BTN_SWAPWEAPONS, KeyMapAction.SwitchWeaps, TLK_HELP_SWITCH_WEAPONS],
      ];
      for(const [control, action, strref] of help){
        control?.setKeymapAction(action).setTooltipText(GameState.TLKManager.GetStringById(strref).Value);
      }

      this.setSlotTooltips(TLK_HELP_SLOTS);

      this.BTN_CHAR1.addEventListener('click', (e) => {
        if(!ActionMenuManager.givePartyItem(0)) this.onLeaderPortrait();
      });

      this.BTN_CHAR2.addEventListener('click', (e) => {
        if(!ActionMenuManager.givePartyItem(2)) this.leadFromPortrait(2);
      });

      this.BTN_CHAR3.addEventListener('click', (e) => {
        if(!ActionMenuManager.givePartyItem(1)) this.leadFromPortrait(3);
      });

      this.BTN_CLEARALL.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onClearAllButtonPressed();
      });

      this.BTN_CLEARONE?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onClearOneButtonPressed();
      });

      this.BTN_CLEARONE2?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onClearOneButtonPressed();
      });

      for(let i = 0; i < ActionMenuManager.TARGET_MENU_COUNT; i++){

        this.getControlByName('LBL_TARGET'+i).addEventListener('click', (e) => {
          e.stopPropagation();
          this.clearQueueOnShift();
          ActionMenuManager.onTargetMenuAction(i);
        });

        this.getControlByName('BTN_TARGETUP'+i).addEventListener('click', (e) => {
          e.stopPropagation();
          this.stepArrow(true, i, -1);
          this.UpdateTargetUIIcon(i);
        });

        this.getControlByName('BTN_TARGETDOWN'+i).addEventListener('click', (e) => {
          e.stopPropagation();
          this.stepArrow(true, i, 1);
          this.UpdateTargetUIIcon(i);
        });

      }

      for(let i = 0; i < ActionMenuManager.SELF_MENU_COUNT; i++){

        this.getControlByName('LBL_ACTION'+i).addEventListener('click', (e) => {
          e.stopPropagation();
          this.clearQueueOnShift();
          ActionMenuManager.onSelfMenuAction(i);
        });

        this.getControlByName('BTN_ACTIONUP'+i).addEventListener('click', (e) => {
          e.stopPropagation();
          this.stepArrow(false, i, -1);
          this.UpdateSelfUIIcon(i);
        });

        this.getControlByName('BTN_ACTIONDOWN'+i).addEventListener('click', (e) => {
          e.stopPropagation();
          this.stepArrow(false, i, 1);
          this.UpdateSelfUIIcon(i);
        });

      }

      for(let i = 0; i < ActionMenuManager.TARGET_MENU_COUNT; i++) this.colourSlotFrame('BTN_TARGET'+i);
      for(let i = 0; i < ActionMenuManager.SELF_MENU_COUNT; i++) this.colourSlotFrame('BTN_ACTION'+i);

      //BTN_ACTION buttons alignment fix
      this.BTN_ACTIONUP5.anchor = Anchor.BottomLeft;
      this.BTN_ACTIONDOWN5.anchor = Anchor.BottomLeft;
      this.recalculatePosition();

      //this.lbl_combatbg2.visible = false;

      for(const texture of preloadTextures){
        const tex = await TextureLoader.Load(texture);
        preloadTexturesMap.set(texture, tex);
      }

      this.namePlateArrow = new GUINode();
      this.namePlateArrow.userData.guiSprite = this.namePlateArrowSprite;
      this.namePlateArrow.scale.x = 32;
      this.namePlateArrow.scale.y = 32;
      this.namePlateArrow.renderOrder = 5;
      this.namePlateArrow.visible = true;
      this.tGuiPanel.widget.add(this.namePlateArrow);

      this.captureTargetMenuLayout();

      try{
        await this.xboxHud.load();
      }catch(e){
        console.error('XboxHud', e);
      }

      resolve();
    });
  }


  private colourSlotFrame(name: string) {
    this.getControlByName(name)?.setBorderColor(SLOT_FRAME.r, SLOT_FRAME.g, SLOT_FRAME.b);
  }

  show() {
    super.show();
    EngineModeController.SetEngineMode(EngineMode.INGAME);
    this.BTN_ACTIONDOWN0.flipY();
    this.BTN_ACTIONDOWN1.flipY();
    this.BTN_ACTIONDOWN2.flipY();
    this.BTN_ACTIONDOWN3.flipY();
    this.BTN_ACTIONDOWN4.flipY();
    this.BTN_ACTIONDOWN5.flipY();
    this.BTN_TARGETDOWN0.flipY();
    this.BTN_TARGETDOWN1.flipY();
    this.BTN_TARGETDOWN2.flipY();
  }

  update(delta = 0) {
    pulseJournalMark(this.BTN_JOU);
    super.update(delta);
  }

  resize() {
    super.resize();
  }

}
