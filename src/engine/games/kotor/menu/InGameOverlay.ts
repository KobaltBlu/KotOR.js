import { GameState } from "@engine/runtime/GameState";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import { Mouse } from "@engine/controls/Mouse";
import { FollowerCamera } from "@engine/render/FollowerCamera";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { FeedbackOption } from "@engine/enums/engine/FeedbackOption";
import { GameMenu, LBL_MapView, GUIPanelCoordFlags, asExtentInt, truncDiv, commitGuiTransform } from "@engine/gui";
import type { GUILabel, GUIButton, GUICheckBox, GUIProgressBar } from "@engine/gui";
import { TextureLoader } from "@engine/loaders";
import { OdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";
import { Vector3 } from "@math";
import type { GUISprite } from "@engine/gui/GUIDrawState";
import { Anchor } from "@core/enums/gui/Anchor";
import { SSFType } from "@core/enums/resource/SSFType";
import { TalentObject } from "@engine/talents";
import { AutoPauseState } from "@engine/enums/engine/AutoPauseState";
import { KeyMapAction } from "@core/enums/controls/KeyMapAction";
import type { GFFObject } from "@core/resource/GFFObject";
import { askSoloMode } from "@engine/menu/soloModeQuery";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { isCreature } from "@engine/module/guards/isCreature";
import { isGameObject } from "@engine/module/guards/isGameObject";
import { getClientCombatMode } from "@engine/combat/combatEngagement";
import {
  getCombatMessageColor,
  getCombatMessageOpacity,
  getCombatMessageStrRef,
  releaseCombatMessage,
  updateCombatMessage,
} from "@engine/combat/combatMessages";
import {
  TARGET_MENU_EDGE,
  applyActionIconEnabled as applyActionIconEnabledUtil,
  clearActionIcon as clearActionIconUtil,
  clearAllCombatActions,
  clearOneCombatAction,
  getQueuedOrders,
  getReticleScreenPoint as getReticleScreenPointUtil,
  getTargetMenuBounds as getTargetMenuBoundsUtil,
  getTargetMenuPoint as getTargetMenuPointUtil,
  partyPortraitFor,
  placeEdgeArrow,
  positionTargetMenu as positionTargetMenuUtil,
  type MenuPointScratch,
  type TargetMenuBounds,
  type TargetMenuGutters,
  type TargetMenuPoint,
} from "@engine/games/ingameOverlay";
import type { ActionMenuItem } from "@engine/menu/ActionMenuItem";
import { MobileHud } from "@engine/games/mobile-hud/MobileHud";
import { XboxHud } from "@engine/games/xbox-hud/XboxHud";
import { addPartyPortraits, dockPartyPortraits, hidePartyPortraits, PARTY_PORTRAITS } from "@engine/games/partyPortraits";
import { GUINode } from "@engine/gui/GUINode";
import { applyGUIScale } from "@engine/gui/guiScaleOption";
import { EffectArrows } from "@engine/games/effectArrows";
import { portraitMark } from "@engine/games/portraitArrows";
import { portraitToolTip } from "@engine/games/characterMenu";
import type { Creature } from "@engine/module/creature/Creature";
import { EngineState } from "@engine/enums/engine/EngineState";
import { partyVitalityColour, partyVitalityFill } from "@engine/gui/partyVitalityFill";
import { clearOrdersForClick, isWalkingToTalk } from "@engine/controls/clickOrders";
import { menuButtonsHidden } from "@engine/gui/interfaceOptions";
import { stripTextNotes } from "@engine/dialog/gameTextTokens";
import { TooltipGate } from "@engine/gui/tooltipGate";
import { GameEngineType } from "@core/enums/engine/GameEngineType";

const TLK_TOOLTIP_FULL_HEALTH = 42498;
/** "Hover the mouse cursor over a control to see its hot key." */
const TLK_TOOLTIP_KEY = 48458;
const TLK_TOOLTIP_KEY_TSL = 48972;

/** Seconds the target menu stays put after the mouse leaves it. */
const TARGET_MENU_HOLD_SECONDS = 0.5;

const TLK_TOOLTIP_SOLOMODE = 48035;
/** "To use Stealth, you must turn Solo Mode on. Do you wish to turn Solo Mode on?" */
const TLK_STEALTH_NEEDS_SOLO = 37890;
const TLK_TOOLTIP_STEALTH = 247;
const TLK_TOOLTIP_PAUSE = 48019;
/** clear_all_button / CancleCombat tooltip */
const TLK_TOOLTIP_CLEARALL = 48518;
/** clear_one_button / ClearOneAction tooltip */
const TLK_TOOLTIP_CLEARONE = 48456;
/** tutorial.2da row shown before the first queued action is cleared. */
const TUTORIAL_CLEAR_ACTION = 32;
/** tutorial.2da row shown the first time an action slot's arrow is clicked. */
const TUTORIAL_ACTION_ARROWS = 5;

const TLK_TOOLTIP_QUEST     = 48218;
const TLK_TOOLTIP_EQUIPMENT = 48219;
const TLK_TOOLTIP_INVENTORY = 48220;
const TLK_TOOLTIP_MAP       = 48221;
const TLK_TOOLTIP_OPTIONS   = 48222;
const TLK_TOOLTIP_MESSAGES  = 48223;
const TLK_TOOLTIP_ABILITIES = 48224;
const TLK_TOOLTIP_CHARACTER = 48225;

/** Hover help for the action slots and their arrows. */
const MENU_BUTTONS = ['BTN_MSG', 'BTN_JOU', 'BTN_MAP', 'BTN_OPT', 'BTN_CHAR', 'BTN_ABI', 'BTN_INV', 'BTN_EQU', 'LBL_MENUBG'];

export interface SlotTooltips {
  up: number;
  down: number;
  self: number[];
  target: number[];
}

const TLK_TOOLTIP_SLOTS: SlotTooltips = {
  up: 48465,
  down: 48466,
  self: [48486, 48291, 48299, 48295],
  target: [48303, 48307, 48311],
};

const SELF_SLOT_KEYS = [KeyMapAction.PersonalPowerAct, KeyMapAction.PersonalMedicalAct, KeyMapAction.PersonalOtherAct, KeyMapAction.PersonalMinesAct];
const TARGET_SLOT_KEYS = [KeyMapAction.TargetLeftAct, KeyMapAction.TargetMiddleAct, KeyMapAction.TargetRightAct];

/** The frame around an action slot with nothing in it. */
const EMPTY_SLOT_OPACITY = 0.5;

const preloadTextures = ['enemy_bar', 'hostilearrow', 'friend_bar', 'friendlyarrow', 'poison_bar'];
const preloadTexturesMap = new Map<string, OdysseyTexture>();

/** Relative layout captured from GUI extents (Initialize). */
type TargetMenuLayout = {
  menuWidth: number;
  /** LBL_NAME.left / top in GUI local space (AurGUISetupViewport origin). */
  nameOffsetLeft: number;
  nameOffsetTop: number;
  /** PB_HEALTH.top - (LBL_NAME.top + LBL_NAME.height) */
  healthGap: number;
  /** BTN_TARGET0.top - (LBL_NAME.top + LBL_NAME.height) */
  actionGap: number;
  /** BTN_TARGET0.left - LBL_NAME.left (inset under nameplate) */
  actionOffsetLeft: number;
  healthHeight: number;
  actionButtonWidth: number;
  actionButtonHeight: number;
  actionLabelLeft: number;
  actionLabelTop: number;
  actionUpLeft: number;
  actionUpTop: number;
  actionDownLeft: number;
  actionDownTop: number;
  actionSlotStride: number;
};

const PERSONAL_SLOT_PARTS = ['LBL_ACTION', 'BTN_ACTION', 'BTN_ACTIONUP', 'BTN_ACTIONDOWN'];

const numberedNames = new Map<string, string[]>();

/** A control's name with its number (`LBL_CHAR` 1), kept: the HUD asks for the same few dozen every frame. */
function numbered(prefix: string, index: number): string {
  let names = numberedNames.get(prefix);
  if(!names) numberedNames.set(prefix, names = []);
  return names[index] ??= prefix + index;
}

/**
 * InGameOverlay class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file InGameOverlay.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class InGameOverlay extends GameMenu {

  engineMode: EngineMode = EngineMode.INGAME;
  LBL_CMBTMODEMSG: GUILabel;
  LBL_COMBATBG2: GUILabel;
  LBL_COMBATBG3: GUILabel;
  LBL_COMBATBG1: GUILabel;
  LBL_MAP: GUILabel;
  LBL_CMBTMSGBG: GUILabel;
  LBL_MOULDING1: GUILabel;
  LBL_ACTIONDESCBG: GUILabel;
  LBL_ACTIONDESC: GUILabel;
  LBL_MOULDING2: GUILabel;
  TB_STEALTH: GUICheckBox;
  LBL_ARROW_MARGIN: GUILabel;
  TB_SOLO: GUICheckBox;
  LBL_MAPBORDER: GUILabel;
  LBL_MAPVIEW: GUILabel;
  BTN_MINIMAP: GUIButton;
  LBL_MOULDING3: GUILabel;
  LBL_MENUBG: GUILabel;
  TB_PAUSE: GUICheckBox;
  LBL_NAMEBG: GUILabel;
  LBL_HEALTHBG: GUILabel;
  BTN_MSG: GUIButton;
  BTN_JOU: GUIButton;
  BTN_MAP: GUIButton;
  BTN_OPT: GUIButton;
  BTN_CHAR: GUIButton;
  BTN_ABI: GUIButton;
  BTN_INV: GUIButton;
  BTN_EQU: GUIButton;
  LBL_BACK2: GUILabel;
  LBL_BACK3: GUILabel;
  LBL_CHAR3: GUILabel;
  LBL_DISABLE3: GUILabel;
  LBL_DEBILATATED3: GUILabel;
  LBL_LVLUPBG3: GUILabel;
  LBL_LEVELUP3: GUILabel;
  LBL_STEALTHXP: GUILabel;
  BTN_ACTION0: GUIButton;
  BTN_ACTIONUP0: GUIButton;
  BTN_ACTIONDOWN0: GUIButton;
  LBL_ACTION0: GUIButton;
  BTN_ACTION3: GUIButton;
  BTN_ACTIONUP3: GUIButton;
  BTN_ACTIONDOWN3: GUIButton;
  LBL_ACTION3: GUIButton;
  BTN_ACTION2: GUIButton;
  BTN_ACTIONUP2: GUIButton;
  BTN_ACTIONDOWN2: GUIButton;
  LBL_ACTION2: GUIButton;
  BTN_ACTION1: GUIButton;
  BTN_ACTIONUP1: GUIButton;
  BTN_ACTIONDOWN1: GUIButton;
  LBL_ACTION1: GUIButton;
  LBL_DARKSHIFT: GUILabel;
  LBL_BACK1: GUILabel;
  PB_FORCE2: GUIProgressBar;
  PB_VIT2: GUIProgressBar;
  PB_VIT1: GUIProgressBar;
  LBL_CHAR1: GUILabel;
  LBL_DISABLE1: GUILabel;
  LBL_DEBILATATED1: GUILabel;
  LBL_LVLUPBG1: GUILabel;
  LBL_LEVELUP1: GUILabel;
  LBL_CHAR2: GUILabel;
  LBL_DEBILATATED2: GUILabel;
  LBL_DISABLE2: GUILabel;
  PB_FORCE1: GUIProgressBar;
  PB_FORCE3: GUIProgressBar;
  PB_VIT3: GUIProgressBar;
  LBL_NAME: GUILabel;
  LBL_LVLUPBG2: GUILabel;
  PB_HEALTH: GUIProgressBar;
  LBL_LEVELUP2: GUILabel;
  LBL_CMBTEFCTRED1: GUILabel;
  LBL_CMBTEFCTINC1: GUILabel;
  LBL_CMBTEFCTRED2: GUILabel;
  LBL_CMBTEFCTINC2: GUILabel;
  LBL_CMBTEFCTINC3: GUILabel;
  LBL_CMBTEFCTRED3: GUILabel;
  LBL_ARROW: GUILabel;
  LBL_JOURNAL: GUILabel;
  LBL_CASH: GUILabel;
  LBL_PLOTXP: GUILabel;
  LBL_ITEMRCVD: GUILabel;
  LBL_ITEMLOST: GUILabel;
  BTN_CLEARALL: GUIButton;
  LBL_LIGHTSHIFT: GUILabel;
  BTN_CHAR3: GUIButton;
  BTN_CHAR1: GUIButton;
  BTN_CHAR2: GUIButton;
  LBL_QUEUE0: GUILabel;
  LBL_QUEUE1: GUILabel;
  LBL_QUEUE2: GUILabel;
  LBL_QUEUE3: GUILabel;
  BTN_CLEARONE: GUIButton;
  BTN_CLEARONE2: GUIButton;
  BTN_TARGET0: GUIButton;
  BTN_TARGETUP0: GUIButton;
  BTN_TARGETDOWN0: GUIButton;
  LBL_TARGET0: GUIButton;
  BTN_TARGET1: GUIButton;
  BTN_TARGETUP1: GUIButton;
  BTN_TARGETDOWN1: GUIButton;
  LBL_TARGET1: GUIButton;
  BTN_TARGET2: GUIButton;
  BTN_TARGETUP2: GUIButton;
  BTN_TARGETDOWN2: GUIButton;
  LBL_TARGET2: GUIButton;
  miniMap: LBL_MapView;

  /** The target name plate's direction arrow: a plain node carrying {@link namePlateArrowSprite}. */
  namePlateArrow: GUINode;
  /** Its draw data; the texture flips between the friendly and hostile arrow. */
  readonly namePlateArrowSprite: GUISprite = { texture: 'friendlyarrow', color: { r: 1, g: 1, b: 1 }, opacity: 1, minX: -0.5, maxX: 0.5, minY: -0.5, maxY: 0.5 };

  readonly #effectArrows = new EffectArrows(this);

  /** GUI layout gaps / width from GUI init. */
  targetMenuLayout: TargetMenuLayout;
  targetScreenPosition: Vector3 = new Vector3();
  /** Touch layout; rearranges this overlay when playing on a touch screen. */
  mobileHud: MobileHud;
  /** The console HUD, shown instead of this one while a controller is in use. */
  xboxHud: XboxHud;
  reticlePosition: Vector3 = new Vector3();
  reticleScreenPosition: Vector3 = new Vector3();
  #menuPointScratch: MenuPointScratch = {
    world: new Vector3(),
    ndc: new Vector3(),
    camForward: new Vector3(),
  };

  constructor(){
    super();
    // Laid out against the screen edges, not a centred 800x600 panel.
    this.scaleToViewport = false;
    this.#menuPointScratch.reticlePosition = this.reticlePosition;
    this.#menuPointScratch.reticleScreenPosition = this.reticleScreenPosition;
    this.mobileHud = new MobileHud(this);
    this.xboxHud = new XboxHud(this);
    this.gui_resref = 'mipc28x6';
    this.background = '';
    this.voidFill = false;
    this.enablePositionScaling = true;
    // HUD docks to 640×480 letterbox (not centered modal panels).
    this.panelCoordFlags =
      GUIPanelCoordFlags.UseExtentOffset |
      GUIPanelCoordFlags.DockDesignX |
      GUIPanelCoordFlags.DockDesignY;
  }

  protected onMenuGFFLoaded(gff: GFFObject): void {
    addPartyPortraits(gff, 2, { x: 48, y: 0 });
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    dockPartyPortraits(this, 2);
    hidePartyPortraits(this);
    if(skipInit) return;
    return new Promise<void>(async (resolve, reject) => {
      this.tGuiPanel.hideFill();
      //this.TB_STEALTH.hideBorder;
      //this.TB_PAUSE.hideBorder;
      //this.TB_SOLO.hideBorder;

      this.LBL_LIGHTSHIFT?.hide();
      this.LBL_DARKSHIFT?.hide();
      this.LBL_JOURNAL?.hide();
      this.LBL_CASH?.hide();
      this.LBL_PLOTXP?.hide();
      this.LBL_STEALTHXP?.hide();
      this.LBL_ITEMRCVD?.hide();
      this.LBL_ITEMLOST?.hide();

      //Map INIT
      //this.LBL_MAPBORDER.hideBorder;
      this.LBL_MAP?.hide();
      this.LBL_ARROW_MARGIN?.hide();
      this.LBL_ARROW?.hide();
      this.miniMap = new LBL_MapView(this.LBL_MAPVIEW);
      this.miniMap.setControl(this.LBL_MAPVIEW);
      this.miniMap.setSize(120, 120);

      this.LBL_CMBTEFCTRED1?.hide();
      this.LBL_CMBTEFCTINC1?.hide();
      this.LBL_LEVELUP1?.hide();
      this.LBL_LVLUPBG1?.hide();
      this.LBL_DEBILATATED1?.hide();
      this.LBL_DISABLE1?.hide();

      this.LBL_CMBTEFCTRED2?.hide();
      this.LBL_CMBTEFCTINC2?.hide();
      this.LBL_LEVELUP2?.hide();
      this.LBL_LVLUPBG2?.hide();
      this.LBL_DEBILATATED2?.hide();
      this.LBL_DISABLE2?.hide();

      this.LBL_CMBTEFCTRED3?.hide();
      this.LBL_CMBTEFCTINC3?.hide();
      this.LBL_LEVELUP3?.hide();
      this.LBL_LVLUPBG3?.hide();
      this.LBL_DEBILATATED3?.hide();
      this.LBL_DISABLE3?.hide();


      this.LBL_ACTIONDESC?.hide();
      this.LBL_ACTIONDESCBG?.hide();

      this.LBL_NAME?.hide();
      this.LBL_NAMEBG?.hide();
      this.PB_HEALTH?.hide();
      this.LBL_HEALTHBG?.hide();

      this.LBL_CMBTMSGBG?.hide();
      this.LBL_CMBTMODEMSG?.hide();
      // ShowActionQueue(0) — combat queue starts hidden
      this.hideCombatUI();
      //this.BTN_CLEARALL.hideBorder;


      this.BTN_MSG.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuMessages.open();
      }).setKeymapAction(KeyMapAction.Messages).setTooltipText(
        GameState.TLKManager.TLKStrings[TLK_TOOLTIP_MESSAGES].Value
      );

      this.BTN_JOU.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuJournal.open();
      }).setKeymapAction(KeyMapAction.Quests).setTooltipText(
        GameState.TLKManager.TLKStrings[TLK_TOOLTIP_QUEST].Value
      );

      this.BTN_MAP.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuMap.open();
      }).setKeymapAction(KeyMapAction.Map).setTooltipText(
        GameState.TLKManager.TLKStrings[TLK_TOOLTIP_MAP].Value
      );

      this.BTN_OPT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuOptions.open();
      }).setKeymapAction(KeyMapAction.Options).setTooltipText(
        GameState.TLKManager.TLKStrings[TLK_TOOLTIP_OPTIONS].Value
      );

      this.BTN_CHAR.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuCharacter.open();
      }).setKeymapAction(KeyMapAction.Character).setTooltipText(
        GameState.TLKManager.TLKStrings[TLK_TOOLTIP_CHARACTER].Value
      );

      this.BTN_ABI.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuAbilities.open();
      }).setKeymapAction(KeyMapAction.SkillsAndFeats).setTooltipText(
        GameState.TLKManager.TLKStrings[TLK_TOOLTIP_ABILITIES].Value
      );

      this.BTN_INV.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuInventory.open();
      }).setKeymapAction(KeyMapAction.Inventory).setTooltipText(
        GameState.TLKManager.TLKStrings[TLK_TOOLTIP_INVENTORY].Value
      );

      this.BTN_EQU.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuEquipment.open();
      }).setKeymapAction(KeyMapAction.Equip).setTooltipText(
        GameState.TLKManager.TLKStrings[TLK_TOOLTIP_EQUIPMENT].Value
      );

      // OnPauseButtonPressed — SetPausedByCombat toggle reason 4, clear auto-pause
      this.TB_PAUSE.addEventListener('click', (e) => {
        e.stopPropagation();
        GameState.AutoPauseManager.ToggleManualPause();
      }).setKeymapAction(KeyMapAction.Pause).setTooltipText(
        GameState.TLKManager.TLKStrings[TLK_TOOLTIP_PAUSE].Value
      );

      this.TB_SOLO.addEventListener('click', (e) => {
        e.stopPropagation();
        askSoloMode();
      }).setKeymapAction(KeyMapAction.PartyActive).setTooltipText(
        GameState.TLKManager.TLKStrings[TLK_TOOLTIP_SOLOMODE].Value
      );

      this.TB_STEALTH.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onStealthToggle();
      }).setKeymapAction(KeyMapAction.STEALTH).setTooltipText(
        GameState.TLKManager.TLKStrings[TLK_TOOLTIP_STEALTH].Value
      );

      this.BTN_CHAR1.addEventListener('click', (e) => {
        if(GameState.PartyManager.party[0].canLevelUp()){
          this.manager.MenuCharacter.open();
        }else{
          this.manager.MenuEquipment.open();
        }
      });

      this.BTN_CHAR2.addEventListener('click', () => {
        if(this.leadFromPortrait(2)) this.playSelectSound();
      });

      this.BTN_CHAR3.addEventListener('click', () => {
        if(this.leadFromPortrait(3)) this.playSelectSound();
      });

      // OnClearAllButtonPressed → ClearAllActions (keymap CancleCombat / 0xf0)
      this.BTN_CLEARALL.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onClearAllButtonPressed();
      }).setKeymapAction(KeyMapAction.CancleCombat).setTooltipText(
        GameState.TLKManager.TLKStrings[TLK_TOOLTIP_CLEARALL]?.Value ?? ''
      );

      // OnClearOneButtonPressed → OnCombatYButton (keymap ClearOneAction / 0xf5)
      const onClearOne = (e: { stopPropagation: () => void }) => {
        e.stopPropagation();
        this.onClearOneButtonPressed();
      };
      if(this.BTN_CLEARONE){
        this.BTN_CLEARONE.addEventListener('click', onClearOne)
          .setKeymapAction(KeyMapAction.ClearOneAction)
          .setTooltipText(GameState.TLKManager.TLKStrings[TLK_TOOLTIP_CLEARONE]?.Value ?? '');
      }
      if(this.BTN_CLEARONE2){
        this.BTN_CLEARONE2.addEventListener('click', onClearOne)
          .setKeymapAction(KeyMapAction.ClearOneAction)
          .setTooltipText(GameState.TLKManager.TLKStrings[TLK_TOOLTIP_CLEARONE]?.Value ?? '');
      }

      for(let i = 0; i < GameState.ActionMenuManager.TARGET_MENU_COUNT; i++){

        this.getControlByName('LBL_TARGET'+i).addEventListener('click', (e) => {
          e.stopPropagation();
          this.clearQueueOnShift();
          GameState.ActionMenuManager.onTargetMenuAction(i);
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

      for(let i = 0; i < GameState.ActionMenuManager.SELF_MENU_COUNT; i++){

        this.getControlByName('LBL_ACTION'+i).addEventListener('click', (e) => {
          e.stopPropagation();
          this.clearQueueOnShift();
          GameState.ActionMenuManager.onSelfMenuAction(i);
        });

        this.getControlByName('BTN_ACTIONUP'+i).addEventListener('click', (e) => {
          e.stopPropagation();
          this.stepArrow(false, i, -1);
          this.UpdateSelfUIIcon(i);
          this.UpdateActionDescription();
        });

        this.getControlByName('BTN_ACTIONDOWN'+i).addEventListener('click', (e) => {
          e.stopPropagation();
          this.stepArrow(false, i, 1);
          this.UpdateSelfUIIcon(i);
          this.UpdateActionDescription();
        });

      }

      this.setSlotTooltips(TLK_TOOLTIP_SLOTS);

      this.BTN_MINIMAP.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuMap.open();
      }).setKeymapAction(KeyMapAction.Map).setTooltipText(
        GameState.TLKManager.TLKStrings[TLK_TOOLTIP_MAP].Value
      );

      for(const texture of preloadTextures){
        const tex = await TextureLoader.Load(texture);
        preloadTexturesMap.set(texture, tex);
      }

      this.namePlateArrow = new GUINode();
      this.namePlateArrow.userData.guiSprite = this.namePlateArrowSprite;
      this.namePlateArrow.scale.x = 32;
      this.namePlateArrow.scale.y = 32;
      commitGuiTransform(this.namePlateArrow);
      this.namePlateArrow.renderOrder = 5;
      this.namePlateArrow.visible = false;
      this.tGuiPanel.widget.add(this.namePlateArrow);

      this.captureTargetMenuLayout();

      try{
        await this.xboxHud.load();
      }catch(e){
        console.error('XboxHud', e);
      }

      // this.LBL_COMBATBG2.visible = false;
      resolve();
    });
  }

  /**
   * Initialize — store width_ and vertical gaps
   * between name, health bar, and target action buttons from GUI extents.
   */
  captureTargetMenuLayout() {
    const name = this.LBL_NAME;
    const health = this.PB_HEALTH;
    const btn0 = this.BTN_TARGET0;
    if(!name || !health || !btn0){
      return;
    }

    const nameBottom = name.extent.top + name.extent.height;
    const btn1 = this.BTN_TARGET1;
    const lbl0 = this.LBL_TARGET0;
    const up0 = this.BTN_TARGETUP0;
    const down0 = this.BTN_TARGETDOWN0;
    this.targetMenuLayout = {
      menuWidth: name.extent.width,
      nameOffsetLeft: name.extent.left,
      nameOffsetTop: name.extent.top,
      healthGap: health.extent.top - nameBottom,
      actionGap: btn0.extent.top - nameBottom,
      // mipc28x6: name L=0, BTN_TARGET0 L=43 — actions are inset under the plate
      actionOffsetLeft: btn0.extent.left - name.extent.left,
      healthHeight: health.extent.height,
      actionButtonWidth: btn0.extent.width,
      actionButtonHeight: btn0.extent.height,
      actionLabelLeft: (lbl0?.extent.left ?? btn0.extent.left) - btn0.extent.left,
      actionLabelTop: (lbl0?.extent.top ?? btn0.extent.top) - btn0.extent.top,
      actionUpLeft: (up0?.extent.left ?? btn0.extent.left) - btn0.extent.left,
      actionUpTop: (up0?.extent.top ?? btn0.extent.top) - btn0.extent.top,
      actionDownLeft: (down0?.extent.left ?? btn0.extent.left) - btn0.extent.left,
      actionDownTop: (down0?.extent.top ?? btn0.extent.top) - btn0.extent.top,
      actionSlotStride: btn1
        ? (btn1.extent.left - btn0.extent.left)
        : (btn0.extent.width + 5),
    };
  }

  /**
   * ClearAllActions
   * (OnClearAllButtonPressed / CancleCombat keymap).
   * Client SetCombatMode(0) → restore combat camera, then ClearAllActions(1)
   * + RemoveAllActions (server ClearAllActions path). Does not CancelCombat
   * SetCombatState(0).
   */
  onClearAllButtonPressed() {
    clearAllCombatActions(GameState.PartyManager.getCurrentPlayer());
    releaseCombatMessage();
    GameState.ActionMenuManager.clearFeedback();
  }

  /** The row of menu buttons goes away with the Hide In-Game GUI option. The touch HUD handles its own. */
  protected updateMenuButtons() {
    if(this.mobileHud?.active) return;
    const wanted = !menuButtonsHidden();
    for(const name of MENU_BUTTONS){
      const control = this.getControlByName(name);
      if(!control || control.isVisible() === wanted) continue;
      if(wanted) control.show();
      else control.hide();
    }
  }

  /** Clicking portrait 2 or 3 gives that companion the lead, unless they are down. */
  protected leadFromPortrait(portrait: number): boolean {
    const party = GameState.PartyManager.party;
    const index = party.length < 3 ? 1 : portrait - 1;
    if(!party[index] || party[index].isDead()) return false;
    GameState.PartyManager.SwitchLeaderAtIndex(index);
    return true;
  }

  private playSelectSound() {
    const lines = [SSFType.SELECT_1, SSFType.SELECT_2, SSFType.SELECT_3];
    GameState.PartyManager.party[0].playSoundSet(lines[Math.floor(Math.random() * lines.length)]);
  }

  /** Give the slots and their arrows hover help. They make their own sounds, so no click. */
  protected setSlotTooltips(text: SlotTooltips) {
    const set = (name: string, strRef: number, key?: KeyMapAction) => {
      const control = this.getControlByName(name);
      if(!control) return;
      if(key !== undefined) control.setKeymapAction(key);
      control.setTooltipText(GameState.TLKManager.GetStringById(strRef)?.Value ?? '');
      control.clickSound = '';
    };
    const slots = (kind: string, icons: number[], keys: KeyMapAction[]) => icons.forEach((strRef, i) => {
      set('LBL_' + kind + i, strRef, keys[i]);
      set('BTN_' + kind + 'UP' + i, text.up, KeyMapAction.ActionMenuUp);
      set('BTN_' + kind + 'DOWN' + i, text.down, KeyMapAction.ActionMenuDown);
    });
    slots('ACTION', text.self, SELF_SLOT_KEYS);
    slots('TARGET', text.target, TARGET_SLOT_KEYS);
  }

  /** Light a slot's frame when it holds an action, and dim it when it doesn't. */
  protected dimSlotFrame(name: string, filled: boolean) {
    const frame = this.getControlByName(name);
    if(frame) frame.borderAlpha = filled ? 1 : EMPTY_SLOT_OPACITY;
  }

  /** Shift and a click on an action slot drops every order first, even when the slot is empty. */
  protected clearQueueOnShift() {
    if(Mouse.shiftKey) this.onClearAllButtonPressed();
  }

  protected drawActionQueue(pc: Creature) {
    const orders = getQueuedOrders(pc);
    [this.LBL_QUEUE0, this.LBL_QUEUE1, this.LBL_QUEUE2, this.LBL_QUEUE3].forEach((label, i) => {
      const icon = orders[i]?.icon;
      if(!icon){
        label.clearFillTexture();
        return;
      }
      if(label.getFillTextureName() != icon){
        void label.setFillTextureName(icon, true, { transparent: true });
      }
      label.setChromeOpacity(orders[i].opacity);
    });
  }

  /** An action slot's arrow was clicked. The first click also explains the arrows. */
  protected stepArrow(isTarget: boolean, index: number, direction: number) {
    GameState.ActionMenuManager.stepSlot(isTarget, index, direction);
    GameState.TutorialManager?.showWindow?.(TUTORIAL_ACTION_ARROWS);
  }

  /**
   * OnCombatYButton (OnClearOneButtonPressed / ClearOneAction).
   * RemoveLastAction from the combat round; if the schedule was empty, ClearAllActions(1).
   */
  onClearOneButtonPressed() {
    GameState.ActionMenuManager.cancelPartyItem();
    const clear = () => clearOneCombatAction(GameState.PartyManager.getCurrentPlayer());
    if(this.BTN_CLEARONE?.isVisible() && GameState.TutorialManager?.showWindow?.(TUTORIAL_CLEAR_ACTION, clear)) return;
    clear();
  }

  showCombatUI() {
    this.BTN_CLEARALL?.show();
    this.BTN_CLEARONE?.show();
    this.BTN_CLEARONE2?.show();
    this.LBL_COMBATBG1?.show();
    this.LBL_COMBATBG2?.show();
    this.LBL_COMBATBG3?.show();
    this.LBL_QUEUE0?.show();
    this.LBL_QUEUE1?.show();
    this.LBL_QUEUE2?.show();
    this.LBL_QUEUE3?.show();
    this.LBL_CMBTMSGBG?.show();
    this.LBL_CMBTMODEMSG?.show();
  }

  /** The status line's own colour, before a combat message changes it. */
  private statusLineColor: { r: number; g: number; b: number };

  private keepStatusLineColor(label: GUILabel) {
    const { r, g, b } = label.text.color;
    this.statusLineColor ??= { r, g, b };
  }

  /** The status line shown with the action queue: engaged, moving, blocked and so on. */
  drawCombatMessage() {
    const label = this.LBL_CMBTMODEMSG;
    if(!label) return;
    const text = GameState.TLKManager.GetStringById(getCombatMessageStrRef())?.Value || '';
    if(label.text.text != text) label.setText(text);
    this.keepStatusLineColor(label);
    const [r, g, b] = getCombatMessageColor();
    if(label.text.color.r !== r || label.text.color.g !== g || label.text.color.b !== b) label.setTextColor(r, g, b);
    if(label.text.material) label.text.material.uniforms.opacity.value = getCombatMessageOpacity();
  }

  /** With the tooltip key held, the status line says how to see the hot keys instead. */
  drawTooltipKeyMessage() {
    const label = this.LBL_CMBTMODEMSG;
    if(!label) return;
    const strRef = GameState.GameKey == GameEngineType.TSL ? TLK_TOOLTIP_KEY_TSL : TLK_TOOLTIP_KEY;
    const text = GameState.TLKManager.GetStringById(strRef)?.Value || '';
    if(label.text.text != text) label.setText(text);
    this.keepStatusLineColor(label);
    const { r, g, b } = this.statusLineColor;
    label.setTextColor(r, g, b);
    if(label.text.material) label.text.material.uniforms.opacity.value = 1;
    this.LBL_CMBTMSGBG?.show();
    label.show();
  }

  hideCombatUI() {
    this.BTN_CLEARALL?.hide();
    this.BTN_CLEARONE?.hide();
    this.BTN_CLEARONE2?.hide();
    this.LBL_COMBATBG1?.hide();
    this.LBL_COMBATBG2?.hide();
    this.LBL_COMBATBG3?.hide();
    this.LBL_QUEUE0?.hide();
    this.LBL_QUEUE1?.hide();
    this.LBL_QUEUE2?.hide();
    this.LBL_QUEUE3?.hide();
    this.LBL_CMBTMSGBG?.hide();
    this.LBL_CMBTMODEMSG?.hide();
  }

  /** Hide the notices over a party member's portrait; those that apply are shown again right after. */
  hidePartyMemberNotices(nth: number) {
    this.getControlByName(numbered('LBL_CMBTEFCTRED', nth + 1))?.hide();
    this.getControlByName(numbered('LBL_CMBTEFCTINC', nth + 1))?.hide();
    this.getControlByName(numbered('LBL_LVLUPBG', nth + 1))?.hide();
    this.getControlByName(numbered('LBL_DISABLE', nth + 1))?.hide();
  }

  TogglePartyMember(nth = 0, bVisible = false) {
    if (!bVisible) {
      this.getControlByName(numbered('LBL_CMBTEFCTRED', nth + 1))?.hide();
      this.getControlByName(numbered('LBL_CMBTEFCTINC', nth + 1))?.hide();
      this.drawEffectArrows(nth, true, 0);
      this.drawEffectArrows(nth, false, 0);
      this.getControlByName(numbered('LBL_LEVELUP', nth + 1))?.hide();
      this.getControlByName(numbered('LBL_LVLUPBG', nth + 1))?.hide();
      this.getControlByName(numbered('LBL_DEBILATATED', nth + 1))?.hide();
      this.getControlByName(numbered('LBL_DISABLE', nth + 1))?.hide();
      this.getControlByName(numbered('LBL_CHAR', nth + 1))?.hide();
      this.getControlByName(numbered('BTN_CHAR', nth + 1))?.hide();
      this.getControlByName(numbered('LBL_BACK', nth + 1))?.hide();
      this.getControlByName(numbered('PB_FORCE', nth + 1))?.hide();
      this.getControlByName(numbered('PB_VIT', nth + 1))?.hide();
    } else {
      this.getControlByName(numbered('LBL_CHAR', nth + 1))?.show();
      this.getControlByName(numbered('BTN_CHAR', nth + 1))?.show();
      this.getControlByName(numbered('LBL_BACK', nth + 1))?.show();
      this.getControlByName(numbered('PB_FORCE', nth + 1))?.show();
      this.getControlByName(numbered('PB_VIT', nth + 1))?.show();
    }
  }

  /** Mark a party portrait: a waiting level, or else a debilitating effect. */
  protected markPartyMember(nth: number, member: Creature) {
    const mark = portraitMark(member, !GameState.module.area.miniGame);
    const levelUp = this.getControlByName(numbered('LBL_LEVELUP', nth + 1));
    if (mark === 'levelup') {
      // Only the picture pulses, not the frame.
      levelUp?.setPulsingAlpha(true, false, true);
      levelUp?.show();
      this.getControlByName(numbered('LBL_LVLUPBG', nth + 1))?.show();
    } else {
      levelUp?.hide();
      this.getControlByName(numbered('LBL_LVLUPBG', nth + 1))?.hide();
    }
    const debilitated = this.getControlByName(numbered('LBL_DEBILATATED', nth + 1));
    if (mark === 'debilitated') debilitated?.show();
    else debilitated?.hide();

    // One arrow for each helpful and each harmful effect, on an unmarked portrait.
    const icons = mark === 'none' ? member.effectIconList : [];
    this.drawEffectArrows(nth, true, icons.filter((icon) => icon.good === true).length);
    this.drawEffectArrows(nth, false, icons.filter((icon) => icon.good === false).length);
  }

  /** Lay `count` arrows over a party portrait; the layout's own arrow gives their art and size. */
  protected drawEffectArrows(nth: number, good: boolean, count: number) {
    const name = (good ? 'LBL_CMBTEFCTINC' : 'LBL_CMBTEFCTRED') + (nth + 1);
    this.#effectArrows.draw(name, count, {
      base: this.getControlByName(name),
      portrait: this.getControlByName(numbered('LBL_CHAR', nth + 1)),
      // The touch HUD moves and enlarges the real controls.
      baseRect: this.mobileHud?.originalRect(name),
      portraitRect: this.mobileHud?.originalRect('LBL_CHAR' + (nth + 1)),
      good,
      leader: nth === 0,
    });
  }

  /**
   * Keep the pause, solo and stealth buttons in step with the game: solo is
   * there only with companions, stealth only for someone who can use it.
   */
  protected syncToggleButtons() {
    const set = (button: GUICheckBox | undefined, on: boolean, visible = true) => {
      if (!button) return;
      if (visible) button.show();
      else button.hide();
      if (!!Number(button.value) !== on) button.setValue(on);
    };
    const pc = GameState.PartyManager.getCurrentPlayer();
    set(this.TB_PAUSE, GameState.State === EngineState.PAUSED);
    set(this.TB_SOLO, !!GameState.SOLOMODE, GameState.PartyManager.party.length > 1);
    set(this.TB_STEALTH, !!pc?.stealthMode, !!pc?.isStealthCapable?.());
  }

  SetMapTexture(sTexture = '') {
    const areaMap = this.miniMap.areaMap;
    try {
      TextureLoader.Load(sTexture).then((texture: OdysseyTexture) => {
        if(areaMap) areaMap.pictureMissing = !texture;
        this.miniMap.setTexture(texture);
        this.xboxHud?.miniMap?.setTexture(texture);
      });
    } catch (e: any) {
      console.error(e);
    }
  }

  _canShowTargetUI() {
    if (isCreature(GameState.CursorManager.selectedObject) && GameState.CursorManager.selectedObject.isDead())
      return false;
    // still shows edge arrow + nameplate when reticle is off-screen (UpdateIndicator status 2)
    return (
      !this.manager.MenuContainer.bVisible &&
      !!GameState.CursorManager.selectedObject &&
      isGameObject(GameState.CursorManager.selectedObject)
    );
  }

  clearActionIcon(guiControl: GUIButton){
    clearActionIconUtil(guiControl);
  }

  UpdateTargetUIIcon(index = 0) {
    const guiControl = this.getControlByName(numbered('LBL_TARGET', index));
    this.dimSlotFrame('BTN_TARGET' + index, GameState.ActionMenuManager.ActionPanels.targetPanels[index].actions.length > 0);
    if (!GameState.ActionMenuManager.ActionPanels.targetPanels[index].actions.length) {
      this.clearActionIcon(guiControl);
      return;
    }

    const action = GameState.ActionMenuManager.ActionPanels.targetPanels[index].getSelectedAction();
    if (!action) {
      this.clearActionIcon(guiControl);
      return;
    }

    if (guiControl.getFillTextureName() != action.icon) {
      void guiControl.setFillTextureName(action.icon, true, { transparent: true });
    }
    // Nobody can act on the target while the leader is down.
    this.applyActionIconEnabled(guiControl, action.enabled !== false && !GameState.ActionMenuManager.oPC?.isDead?.());
    this.applySlotBlink(guiControl, true, index, action.icon);
  }

  UpdateSelfUIIcon(index = 0) {
    const guiControl = this.getControlByName(numbered('LBL_ACTION', index));
    const action = GameState.ActionMenuManager.ActionPanels.selfPanels[index]?.getSelectedAction();
    this.dimSlotFrame('BTN_ACTION' + index, !!action);
    if (!action) {
      this.clearActionIcon(guiControl);
      return;
    }
    if (guiControl.getFillTextureName() != action.icon) {
      void guiControl.setFillTextureName(action.icon, true, { transparent: true });
    }
    // A dead character's whole personal bar is greyed.
    const pc = GameState.ActionMenuManager.oPC;
    const lit = action.enabled !== false && !pc?.isDead?.();
    applyActionIconEnabledUtil(guiControl, lit);
    this.applySlotBlink(guiControl, false, index, action.icon);
  }

  /** A slot blinks once when its action is used. */
  protected applySlotBlink(guiControl: GUIButton, isTarget: boolean, index: number, icon: string) {
    const opacity = GameState.ActionMenuManager.getSlotBlinkOpacity(isTarget, index, icon);
    if (opacity !== undefined) guiControl.setChromeOpacity(opacity);
  }

  applyActionIconEnabled(guiControl: GUIButton, enabled: boolean){
    applyActionIconEnabledUtil(guiControl, enabled);
  }

  /**
   * OnStealthButtonPressed → PartyMenuStealth (solo-mode query when party > 1).
   */
  onStealthToggle(){
    const pc = GameState.PartyManager.getCurrentPlayer();
    if(!pc?.isStealthCapable?.()) return;

    const partyCount = GameState.PartyManager?.party?.length || 1;
    if(!GameState.SOLOMODE && partyCount > 1 && !pc.stealthMode){
      // Entering stealth with companions requires solo mode confirmation
      this.manager.InGameConfirm.showConfirmDialog(TLK_STEALTH_NEEDS_SOLO, () => {
        GameState.PartyManager.setSoloMode(true);
        pc.toggleStealthMode();
      });
      return;
    }

    pc.toggleStealthMode();
  }

  /** Whether the mouse is over personal slot `index` (icon, frame or arrows). */
  isPersonalSlotHovered(index: number): boolean {
    for(let i = 0; i < PERSONAL_SLOT_PARTS.length; i++){
      const control = this.getControlByName(numbered(PERSONAL_SLOT_PARTS[i], index));
      if(!!control?.hover && control.isVisible?.() !== false) return true;
    }
    return false;
  }

  /** The target slot under the mouse (icon, frame or arrows), or -1. */
  getHoveredTargetSlot(): number {
    for(let i = 0; i < GameState.ActionMenuManager.TARGET_MENU_COUNT; i++){
      const hovered = ['LBL_TARGET', 'BTN_TARGET', 'BTN_TARGETUP', 'BTN_TARGETDOWN'].some((prefix) => {
        const control = this.getControlByName(prefix + i);
        return !!control?.hover && control.isVisible?.() !== false;
      });
      if(hovered) return i;
    }
    return -1;
  }

  /**
   * The line over the target: its name, or the selected action of the target
   * slot under the mouse, with "(N)" for stacks. Why a greyed action was refused comes first.
   */
  getTargetNameLine(target: GameObject): string {
    const told = GameState.FeedbackMessageManager.getTargetText(target);
    if(told) return told;
    const { targetFeedbackTimer, targetFeedbackStrRef } = GameState.ActionMenuManager;
    if(targetFeedbackTimer > 0) return GameState.TLKManager.GetStringById(targetFeedbackStrRef)?.Value || '';
    const slot = this.mobileHud?.active ? -1 : this.getHoveredTargetSlot();
    const action = GameState.ActionMenuManager.ActionPanels.targetPanels[slot]?.getSelectedAction();
    if(!action) return isPlaceable(target) ? target.getTargetName() : target.getName();
    return action.stackSize > 1 ? `${action.name} (${action.stackSize})` : action.name;
  }

  #targetMenuHovered = false;
  #targetMenuHoldTimer = 0;
  #targetMenuHeight = 0;

  /** Whether the mouse is over the target's name or health bar. */
  isMouseOverNamePlate(): boolean {
    return this.isMouseOverAny(['LBL_NAME', 'PB_HEALTH']);
  }

  /** Whether the mouse is over any visible part of the floating target menu. */
  isMouseOverTargetMenu(): boolean {
    const names = ['LBL_NAME', 'PB_HEALTH'];
    if(GameState.ActionMenuManager.targetActionCount()){
      for(let i = 0; i < GameState.ActionMenuManager.TARGET_MENU_COUNT; i++){
        names.push('LBL_TARGET' + i, 'BTN_TARGET' + i, 'BTN_TARGETUP' + i, 'BTN_TARGETDOWN' + i);
      }
    }
    return this.isMouseOverAny(names);
  }

  private isMouseOverAny(names: string[]): boolean {
    if(GameState.controls?.controllerHidesCursor) return false;
    const local = this.tGuiPanel?.getPanelLocalMouse?.();
    if(!local) return false;
    return names.some((name) => {
      const control = this.getControlByName(name);
      return !!control?.isVisible?.() && control.hitCheckMouse(local.x, local.y);
    });
  }

  /** What the slot under the mouse, or lit by the pad, would do with another player. */
  private getHoveredPlayerAction(): ActionMenuItem | undefined {
    if(GameState.Mode !== EngineMode.INGAME) return undefined;
    for(let i = 0; i < GameState.ActionMenuManager.TARGET_MENU_COUNT; i++){
      const isHovered = ['LBL_TARGET', 'BTN_TARGET', 'BTN_TARGETUP', 'BTN_TARGETDOWN'].some((prefix) => {
        const control = this.getControlByName(prefix + i);
        return !!control?.hover && control.isVisible?.() !== false;
      });
      const action = isHovered ? GameState.ActionMenuManager.ActionPanels.targetPanels[i].getSelectedAction() : undefined;
      if(action?.playerAction) return action;
    }
    return undefined;
  }

  /**
   * Whether the target menu stays where it is: while the mouse is on it, so
   * its buttons can't slide out from under the cursor, and briefly after.
   */
  holdsTargetMenu(delta: number): boolean {
    const hovered = this.isMouseOverTargetMenu();
    if(this.#targetMenuHovered && !hovered){
      this.#targetMenuHoldTimer = TARGET_MENU_HOLD_SECONDS;
    }else if(this.#targetMenuHoldTimer > 0){
      this.#targetMenuHoldTimer = Math.max(0, this.#targetMenuHoldTimer - delta);
    }
    this.#targetMenuHovered = hovered;
    return hovered || this.#targetMenuHoldTimer > 0;
  }

  /**
   * The line above the personal bar: a pending feedback message first,
   * otherwise the selected entry of the
   * personal slot under the mouse, with "(N)" for stacks. Empty otherwise.
   */
  UpdateActionDescription(){
    if(!this.LBL_ACTIONDESC) return;
    const manager = GameState.ActionMenuManager;
    let desc = '';
    let opacity = 1;

    if(manager.feedbackTimer > 0 && manager.feedbackStrRef >= 0){
      desc = stripTextNotes(GameState.TLKManager.GetStringById(manager.feedbackStrRef)?.Value || '');
      opacity = manager.getFeedbackOpacity();
    }else{
      let slot = -1;
      for(let i = 0; i < manager.SELF_MENU_COUNT; i++){
        if(this.isPersonalSlotHovered(i)){
          slot = i;
          break;
        }
      }
      if(slot >= 0){
        manager.lastPersonalSlot = slot;
        const selected = manager.ActionPanels.selfPanels[slot]?.getSelectedAction();
        if(selected?.name){
          desc = selected.stackSize > 1 ? `${selected.name} (${selected.stackSize})` : selected.name;
        }
      }else{
        desc = this.getHoveredPlayerAction()?.name ?? '';
      }
    }

    if(desc){
      if(this.LBL_ACTIONDESC.text.text !== desc){
        this.LBL_ACTIONDESC.setText(desc);
        this.fitActionDescription();
      }
      if(this.LBL_ACTIONDESC.text.material) this.LBL_ACTIONDESC.text.material.uniforms.opacity.value = opacity;
      this.LBL_ACTIONDESC.show();
      this.LBL_ACTIONDESCBG?.show();
    }else{
      this.LBL_ACTIONDESC.hide();
      this.LBL_ACTIONDESCBG?.hide();
    }
  }

  /** The text and its box are as tall as the text, and grow upward from where their bottom edges sit. */
  protected fitActionDescription(){
    const label = this.LBL_ACTIONDESC;
    // The touch HUD places the box itself.
    if(this.mobileHud?.active) return;
    const height = label.getIdealHeight();
    if(!(height > 0)) return;
    for(const control of [label, this.LBL_ACTIONDESCBG]){
      if(!control || control.extent.height === height) continue;
      control.extent.top += control.extent.height - height;
      control.extent.height = height;
      control.resizeControl();
      control.recalculate();
    }
    label.updateTextGeometry(label.text.text);
  }

  /**
   * GetMenuPoint / object vtable.
   * Returns the point from the top left, in the panel's own units, and its
   * visibility status (1 front, 2 behind).
   */
  getTargetMenuPoint(selectedObject: GameObject): TargetMenuPoint {
    return getTargetMenuPointUtil(
      selectedObject,
      GameState.currentCamera,
      this.viewWidth,
      this.viewHeight,
      this.#menuPointScratch,
    );
  }

  /**
   * GetReticlePoint screen projection for UpdateIndicator edge arrow
   * (head / head_g / rootdummy — not GetMenuPoint Z offset), in the panel's own units.
   */
  getReticleScreenPoint(selectedObject: GameObject): TargetMenuPoint {
    return getReticleScreenPointUtil(
      selectedObject,
      GameState.currentCamera,
      this.viewWidth,
      this.viewHeight,
      this.#menuPointScratch,
    );
  }

  /**
   * The area the floating target menu stays inside: LBL_ARROW_MARGIN's side
   * inset, below LBL_MENUBG and above TB_PAUSE, read from where those docked
   * controls sit on screen. In the panel's own units, which GUI Scale grows.
   */
  getTargetMenuBounds(): TargetMenuBounds {
    const vpW = this.viewWidth;
    const vpH = this.viewHeight;
    const margin = this.LBL_ARROW_MARGIN, menuBar = this.LBL_MENUBG, pause = this.TB_PAUSE;
    let gutters: TargetMenuGutters | null = null;
    if (margin && menuBar && pause) {
      menuBar.updateBounds();
      pause.updateBounds();
      // The controls' boxes are in screen pixels.
      const scale = this.scale || 1;
      const halfH = vpH / 2;
      gutters = {
        sideInset: margin.extent.left,
        menuBarBottom: halfH - menuBar.box.min.y / scale,
        pauseTop: halfH - pause.box.max.y / scale,
      };
    }
    return getTargetMenuBoundsUtil(vpW, vpH, gutters);
  }

  /**
   * PositionMenu.
   * Positions the floating target menu's top left corner, in the panel's own units.
   */
  positionTargetMenu(point: TargetMenuPoint, menuWidth: number, menuHeight: number): { x: number; y: number } {
    return positionTargetMenuUtil(
      point,
      menuWidth,
      menuHeight,
      this.viewWidth,
      this.viewHeight,
      TARGET_MENU_EDGE,
      this.getTargetMenuBounds(),
    );
  }

  /**
   * The box the off-screen arrow keeps to: LBL_ARROW_MARGIN, which in the
   * layout spans the width and runs from below the minimap to above the
   * bottom HUD. The HUD is docked to the screen edges, so the box keeps its
   * layout insets from each edge rather than its layout coordinates.
   */
  getEdgeArrowBounds(): TargetMenuBounds {
    const vpW = asExtentInt(this.viewWidth);
    const vpH = asExtentInt(this.viewHeight);
    const margin = this.LBL_ARROW_MARGIN;
    if (margin && this.height > 0) {
      const left = asExtentInt(margin.extent.left);
      const top = asExtentInt(margin.extent.top);
      const bottomGap = asExtentInt(this.height) - (top + asExtentInt(margin.extent.height));
      const box = { left, top, width: vpW - left * 2, height: vpH - bottomGap - top };
      if (box.width > 0 && box.height > 0) return box;
    }
    return { left: 0, top: 0, width: vpW, height: vpH };
  }

  placeUserControl(control: GUILabel | GUIButton | GUIProgressBar | undefined, left: number, top: number, width?: number, height?: number) {
    if(!control) return;
    control.scale = false;
    control.anchor = Anchor.User;
    control.extent.left = left;
    control.extent.top = top;
    if(typeof width === 'number') control.extent.width = width;
    if(typeof height === 'number') control.extent.height = height;
    control.recalculate();
  }

  /**
   * UpdateIndicator edge-arrow path when target is
   * outside the viewport (or behind camera). On-screen reticles stay in CursorManager.
   * `point` must be GetReticlePoint screen projection (not GetMenuPoint).
   * The arrow keeps to the LBL_ARROW_MARGIN box ({@link getEdgeArrowBounds}).
   */
  updateArrow(selectedObject: GameObject, point?: TargetMenuPoint) {
    if(!this.namePlateArrow){
      return;
    }
    GameState.CursorManager.edgeArrowShown = false;
    if(!selectedObject || !point || point.status === 0){
      this.namePlateArrow.visible = false;
      return;
    }

    const vpW = asExtentInt(this.viewWidth);
    const vpH = asExtentInt(this.viewHeight);
    const placed = placeEdgeArrow(point, this.getEdgeArrowBounds(), vpW, vpH);
    if(!placed){
      // Inside the arrow box: the world reticle shows instead
      this.namePlateArrow.visible = false;
      return;
    }
    this.namePlateArrow.visible = true;
    // One or the other: the arrow stands in for the selected reticle
    GameState.CursorManager.edgeArrowShown = true;
    GameState.CursorManager.reticle2.visible = false;
    const { left: arrowLeft, top: arrowTop, size, rotation } = placed;

    // Mesh lives in panel-centered GUI space (Y up)
    this.namePlateArrow.position.x = -truncDiv(vpW, 2) + arrowLeft + truncDiv(size, 2);
    this.namePlateArrow.position.y = truncDiv(vpH, 2) - arrowTop - truncDiv(size, 2);
    this.namePlateArrow.rotation.z = rotation;
    this.namePlateArrow.scale.set(size, size, 1);
    commitGuiTransform(this.namePlateArrow);
    this.namePlateArrow.renderOrder = 5;
  }

  UpdateTargetUIPanels(delta = 0) {
    if (!this._canShowTargetUI()) {
      this.#targetMenuHovered = false;
      this.#targetMenuHoldTimer = 0;
      GameState.ActionMenuManager.SetTarget(undefined);
      this.LBL_NAME?.hide();
      this.LBL_NAMEBG?.hide();
      this.PB_HEALTH?.hide();
      this.LBL_HEALTHBG?.hide();
      for (let i = 0; i < 3; i++) {
        this.getControlByName(numbered('BTN_TARGET', i))?.hide();
        this.getControlByName(numbered('LBL_TARGET', i))?.hide();
        this.getControlByName(numbered('BTN_TARGETUP', i))?.hide();
        this.getControlByName(numbered('BTN_TARGETDOWN', i))?.hide();
      }
      this.updateArrow(undefined);
      return;
    }

    const selected = GameState.CursorManager.selectedObject;
    const isHostile = GameState.CursorManager.isReticleHostile(selected);

    const healthBar = selected.isPoisoned?.() ? 'poison_bar' : isHostile ? 'enemy_bar' : 'friend_bar';
    if (this.PB_HEALTH.getFillTextureName() != healthBar) {
      this.PB_HEALTH.setFillTextureName(healthBar);
      const texture = preloadTexturesMap.get(healthBar);
      if (texture) this.PB_HEALTH.setFillTexture(texture);
    }
    this.namePlateArrowSprite.texture = isHostile ? 'hostilearrow' : 'friendlyarrow';
    const slotFrame = isHostile ? 'lbl_miscroll_h' : 'lbl_miscroll_f';
    for (let i = 0; i < GameState.ActionMenuManager.TARGET_MENU_COUNT; i++) {
      const frame = this.getControlByName('BTN_TARGET' + i);
      if (frame && frame.getFillTextureName() != slotFrame) void frame.setFillTextureName(slotFrame);
    }

    const nameLine = this.getTargetNameLine(selected);
    if (this.LBL_NAME.text.text != nameLine) {
      this.LBL_NAME.setText(nameLine, 25);
    }

    let health = 100 * Math.min(Math.max(selected.getHP() / selected.getMaxHP(), 0), 1);
    if (health > 100) health = 100;
    this.PB_HEALTH.setProgress(health);

    const point = this.getTargetMenuPoint(selected);
    const reticlePoint = this.getReticleScreenPoint(selected);
    this.updateArrow(selected, reticlePoint);

    if (this.mobileHud?.active) {
      this.mobileHud.updateTargetPanel(!!GameState.ActionMenuManager.targetActionCount());
      return;
    }

    const layout = this.targetMenuLayout;
    const menuWidth = layout?.menuWidth || this.LBL_NAME.extent.width;
    const nameOffsetLeft = layout?.nameOffsetLeft ?? 0;
    const nameOffsetTop = layout?.nameOffsetTop ?? 0;
    // SetNameLabel: height = GetIdealHeight only, then stack health/actions
    const nameHeight = this.LBL_NAME.getIdealHeight() || this.LBL_NAME.extent.height;
    const healthGap = layout?.healthGap ?? 0;
    const actionGap = layout?.actionGap ?? 0;
    const healthHeight = layout?.healthHeight ?? this.PB_HEALTH.extent.height;
    const actionButtonHeight = layout?.actionButtonHeight ?? 0;
    const hasActions = !!GameState.ActionMenuManager.targetActionCount();
    // field7_0x15b8: action bottom if any target actions, else health bottom
    const nameBottom = nameOffsetTop + nameHeight;
    const menuHeight = hasActions
      ? (nameBottom + actionGap + actionButtonHeight)
      : (nameBottom + healthGap + healthHeight);

    // Held under the mouse, the menu keeps its place and its bottom edge.
    const menuPos = this.holdsTargetMenu(delta)
      ? { x: this.targetScreenPosition.x, y: this.targetScreenPosition.y + this.#targetMenuHeight - menuHeight }
      : this.positionTargetMenu(point, menuWidth, menuHeight);
    this.#targetMenuHeight = menuHeight;
    this.targetScreenPosition.set(menuPos.x, menuPos.y, 0);

    this.LBL_NAME?.show();
    this.LBL_NAMEBG?.show();
    this.PB_HEALTH?.show();
    this.LBL_HEALTHBG?.show();

    const nameLeft = menuPos.x + nameOffsetLeft;
    const nameTop = menuPos.y + nameOffsetTop;
    this.placeUserControl(this.LBL_NAME, nameLeft, nameTop, menuWidth, nameHeight);
    this.placeUserControl(this.LBL_NAMEBG, nameLeft, nameTop, menuWidth, nameHeight);

    const healthTop = nameTop + nameHeight + healthGap;
    this.placeUserControl(this.PB_HEALTH, nameLeft, healthTop, menuWidth, healthHeight);
    this.placeUserControl(this.LBL_HEALTHBG, nameLeft, healthTop, menuWidth, healthHeight);

    if (hasActions) {
      const stride = layout?.actionSlotStride ?? (this.BTN_TARGET0.extent.width + 5);
      const actionOffsetLeft = layout?.actionOffsetLeft ?? 43;
      const actionTop = nameTop + nameHeight + actionGap;
      for (let i = 0; i < GameState.ActionMenuManager.TARGET_MENU_COUNT; i++) {
        const slotLeft = nameLeft + actionOffsetLeft + stride * i;
        const btn = this.getControlByName(numbered('BTN_TARGET', i)) as GUIButton;
        const lbl = this.getControlByName(numbered('LBL_TARGET', i)) as GUIButton;
        const up = this.getControlByName(numbered('BTN_TARGETUP', i)) as GUIButton;
        const down = this.getControlByName(numbered('BTN_TARGETDOWN', i)) as GUIButton;

        this.placeUserControl(btn, slotLeft, actionTop);
        this.placeUserControl(
          lbl,
          slotLeft + (layout?.actionLabelLeft ?? 2),
          actionTop + (layout?.actionLabelTop ?? 14)
        );
        this.placeUserControl(
          up,
          slotLeft + (layout?.actionUpLeft ?? 0),
          actionTop + (layout?.actionUpTop ?? 1)
        );
        this.placeUserControl(
          down,
          slotLeft + (layout?.actionDownLeft ?? 1),
          actionTop + (layout?.actionDownTop ?? 45)
        );
        if (down) {
          down.widget.rotation.z = Math.PI;
        }

        this.UpdateTargetUIIcon(i);
        const action = GameState.ActionMenuManager.ActionPanels.targetPanels[i].getSelectedAction() as ActionMenuItem | undefined;
        const isPlayerRow = !!GameState.ActionMenuManager.ActionPanels.targetPanels[0].actions[0]?.playerAction;
        // What can be done with another player glows, and slots without anything are left out.
        btn?.setPulsingAlpha(!!action?.playerAction && action.enabled, true, false);
        if(isPlayerRow && !action){
          for(const control of [btn, lbl, up, down]) control?.hide();
          continue;
        }
        btn?.show();
        lbl?.show();

        if (GameState.ActionMenuManager.ActionPanels.targetPanels[i].actions.length <= 1) {
          up?.hide();
          down?.hide();
        } else {
          up?.show();
          down?.show();
        }
      }
    } else {
      for (let i = 0; i < 3; i++) {
        this.getControlByName(numbered('BTN_TARGET', i))?.hide();
        this.getControlByName(numbered('LBL_TARGET', i))?.hide();
        this.getControlByName(numbered('BTN_TARGETUP', i))?.hide();
        this.getControlByName(numbered('BTN_TARGETDOWN', i))?.hide();
      }
    }
  }

  /** Per-slot hover last frame, to notice the mouse leaving a mode slot. */
  #personalSlotHovered: boolean[] = [];

  UpdateSelfUIPanels(delta = 0) {
    const manager = GameState.ActionMenuManager;
    manager.updateFeedback(delta);
    // Combat can end stealth without the button being pressed.
    const stealthed = !!GameState.PartyManager.getCurrentPlayer()?.stealthMode;
    if (this.TB_STEALTH && !!this.TB_STEALTH.value !== stealthed) this.TB_STEALTH.setValue(stealthed);
    manager.updateSlotBlinks(delta);
    for (let i = 0; i < manager.SELF_MENU_COUNT; i++) {
      // Leaving a mode slot (behavior, form, implant) without clicking
      // drops the preview and shows the active mode again.
      const hovered = this.isPersonalSlotHovered(i);
      if (this.#personalSlotHovered[i] && !hovered) {
        if (manager.ActionPanels.selfPanels[i]?.getSelectedAction()?.isState) {
          manager.revertActionBarStates();
        }
      }
      this.#personalSlotHovered[i] = hovered;

      this.UpdateSelfUIIcon(i);
      this.getControlByName(numbered('BTN_ACTIONUP', i)).recalculate();
      this.getControlByName(numbered('BTN_ACTIONDOWN', i)).recalculate();

      if(manager.ActionPanels.selfPanels[i].actions.length <= 1){
        this.getControlByName(numbered('BTN_ACTIONUP', i))?.hide();
        this.getControlByName(numbered('BTN_ACTIONDOWN', i))?.hide();
      }else{
        this.getControlByName(numbered('BTN_ACTIONUP', i))?.show();
        this.getControlByName(numbered('BTN_ACTIONDOWN', i))?.show();
      }
    }
  }

  /**
   * Update HUD Notification Icons
   *
   * @param delta
   */
  UpdateHUDNotificationIcons(delta = 0){
    if(GameState.UINotificationManager.bNotificationSoundQueued){
      GameState.UINotificationManager.bNotificationSoundQueued = false;
      GameState.guiAudioEmitter.playSoundFireAndForget('gui_quest');
    }
    /**
     * Item Lost
     */
    // — SetPulsingAlpha(1, 0, 1) fill-only
    if(GameState.UINotificationManager.ItemLostTimer > 0){
      this.LBL_ITEMLOST.show();
      this.LBL_ITEMLOST.setPulsingAlpha(true, false, true);
      GameState.UINotificationManager.ItemLostTimer -= delta;
    }else{
      GameState.UINotificationManager.ItemLostTimer = 0;
      this.LBL_ITEMLOST.hide();
    }

    /**
     * Item Received
     */
    if(GameState.UINotificationManager.ItemReceivedTimer > 0){
      this.LBL_ITEMRCVD.show();
      this.LBL_ITEMRCVD.setPulsingAlpha(true, false, true);
      GameState.UINotificationManager.ItemReceivedTimer -= delta;
    }else{
      GameState.UINotificationManager.ItemReceivedTimer = 0;
      this.LBL_ITEMRCVD.hide();
    }

    /**
     * Credits Received
     */
    if(GameState.UINotificationManager.CreditsReceivedTimer > 0){
      this.LBL_CASH.show();
      this.LBL_CASH.setPulsingAlpha(true, false, true);
      GameState.UINotificationManager.CreditsReceivedTimer -= delta;
    }else{
      GameState.UINotificationManager.CreditsReceivedTimer = 0;
      this.LBL_CASH.hide();
    }

    /**
     * Journal Entry Added
     */
    if(GameState.UINotificationManager.JournalEntryAddedTimer > 0){
      this.LBL_JOURNAL.show();
      this.LBL_JOURNAL.setPulsingAlpha(true, false, true);
      GameState.UINotificationManager.JournalEntryAddedTimer -= delta;
    }else{
      GameState.UINotificationManager.JournalEntryAddedTimer = 0;
      this.LBL_JOURNAL.hide();
    }

    /**
     * Light Shift
     */
    if(GameState.UINotificationManager.LightShiftTimer > 0){
      this.LBL_LIGHTSHIFT.show();
      this.LBL_LIGHTSHIFT.setPulsingAlpha(true, false, true);
      GameState.UINotificationManager.LightShiftTimer -= delta;
    }else{
      GameState.UINotificationManager.LightShiftTimer = 0;
      this.LBL_LIGHTSHIFT.hide();
    }

    /**
     * Dark Shift
     */
    if(GameState.UINotificationManager.DarkShiftTimer > 0){
      this.LBL_DARKSHIFT.show();
      this.LBL_DARKSHIFT.setPulsingAlpha(true, false, true);
      GameState.UINotificationManager.DarkShiftTimer -= delta;
    }else{
      GameState.UINotificationManager.DarkShiftTimer = 0;
      this.LBL_DARKSHIFT.hide();
    }

    /**
     * Plot XP Received
     */
    if(GameState.UINotificationManager.PlotXPReceivedTimer > 0){
      this.LBL_PLOTXP.show();
      this.LBL_PLOTXP.setPulsingAlpha(true, false, true);
      GameState.UINotificationManager.PlotXPReceivedTimer -= delta;
    }else{
      GameState.UINotificationManager.PlotXPReceivedTimer = 0;
      this.LBL_PLOTXP.hide();
    }

    /**
     * Stealth XP Received
     */
    if(GameState.UINotificationManager.StealthXPReceivedTimer > 0){
      this.LBL_STEALTHXP.show();
      this.LBL_STEALTHXP.setPulsingAlpha(true, false, true);
      GameState.UINotificationManager.StealthXPReceivedTimer -= delta;
    }else{
      GameState.UINotificationManager.StealthXPReceivedTimer = 0;
      this.LBL_STEALTHXP.hide();
    }
  }

  /**
   * GetMiniMapVisible / InitializeMap
   * Feedback Mini Map option and minigame gate HUD map border + MapView.
   */
  updateMiniMapVisibility(){
    const hasMap = !!GameState.module?.area?.areaMap?.available;
    const show =
      hasMap &&
      GameState.FeedbackMessageManager.GetFeedbackTypeEnabled(FeedbackOption.MiniMap) &&
      !GameState.module?.area?.miniGame;

    if(show){
      this.LBL_MAPBORDER?.show();
      this.LBL_MAPVIEW?.show();
      this.miniMap?.setVisible(true);
    }else{
      this.LBL_MAPBORDER?.hide();
      this.LBL_MAPVIEW?.hide();
      this.miniMap?.setVisible(false);
    }
  }

  /** Stop drawing this HUD's minimap while the Xbox HUD draws its own. */
  hideMiniMap(){
    this.miniMap?.setVisible(false);
  }

  update(delta = 0) {
    super.update(delta);
    if (!this.bVisible)
      return;

    this.mobileHud?.sync();
    if (this.xboxHud?.sync()) {
      this.hideMiniMap();
      if (GameState.module.area.miniGame) { return; }
      const pc = GameState.PartyManager.getCurrentPlayer();
      GameState.ActionMenuManager.SetPC(pc);
      GameState.ActionMenuManager.SetTarget(this._canShowTargetUI() ? GameState.CursorManager.selectedObject : undefined);
      GameState.ActionMenuManager.UpdateMenuActions();
      GameState.ActionMenuManager.updateFeedback(delta);
      GameState.ActionMenuManager.updateSlotBlinks(delta);
      this.xboxHud.updateHud(delta);
      return;
    }
    this.updateMiniMapVisibility();
    this.updateMenuButtons();
    if (GameState.module.area.miniGame) { return; }

    const oPC = GameState.PartyManager.getCurrentPlayer();
    GameState.ActionMenuManager.SetPC(oPC);
    GameState.ActionMenuManager.SetTarget(GameState.CursorManager.selectedObject);
    GameState.ActionMenuManager.UpdateMenuActions();
    this.UpdateTargetUIPanels(delta);
    this.UpdateSelfUIPanels(delta);
    this.UpdateHUDNotificationIcons(delta);
    const timingBar = GameState.GUITimingBarManager;
    if(timingBar?.isActive()){
      // only shows the bar for the client-controlled creature.
      const ownerId = timingBar.ownerId;
      if(ownerId < 0 || oPC?.id === ownerId){
        timingBar.update(delta, this);
      }else{
        this.UpdateActionDescription();
      }
    }else{
      timingBar?.restoreOverlay?.(this);
      this.UpdateActionDescription();
    }

    // update minimap — DrawMap uses camera yaw + NorthAxis (not creature facing).
    // FollowerCamera.facing is 0 = +X (cos/sin); map arrow / creature yaw is 0 = +Y
    // (−sin/cos). Convert before NorthAxis offsets in setRotation.
    if(this.miniMap?.visible && oPC){
      this.miniMap.setPosition(oPC.position.x, oPC.position.y);
      this.miniMap.setRotation(FollowerCamera.facing - Math.PI / 2);
      this.miniMap.render(delta);
    }

    // Only the empty slots: hiding a member's controls and showing them again is a change every frame.
    const partySize = GameState.PartyManager.party.length;
    if(partySize < 1) this.TogglePartyMember(0, false);
    else this.hidePartyMemberNotices(0);
    if(partySize < 3) this.TogglePartyMember(1, false);
    else this.hidePartyMemberNotices(1);
    if(partySize < 2) this.TogglePartyMember(2, false);
    else this.hidePartyMemberNotices(2);
    for(let i = 3; i < PARTY_PORTRAITS; i++){
      if(partySize > i) this.hidePartyMemberNotices(i);
      else if(this.getControlByName(numbered('LBL_CHAR', i + 1))?.isVisible()) this.TogglePartyMember(i, false);
    }
    // Which member each level-up notice speaks for is settled below; without that member it is off.
    if(partySize < 3){
      this.LBL_LEVELUP2?.hide();
      this.LBL_LEVELUP3?.hide();
    }

    for (let i = 0; i < Math.min(GameState.PartyManager.party.length, PARTY_PORTRAITS); i++) {
      let partyMember = GameState.PartyManager.party[i];
      const id = partyPortraitFor(i, GameState.PartyManager.party.length) - 1;
      this.TogglePartyMember(id, true);
      let pmBG = this.getControlByName(numbered('LBL_CHAR', id + 1));
      const portraitResRef = partyMember.getPortraitResRef();
      if (pmBG.getFillTextureName() != portraitResRef) {
        void pmBG.setFillTextureName(portraitResRef);
      }
      const vitality = this.getControlByName(numbered('PB_VIT', id + 1)) as GUIProgressBar;
      const vitalityFill = partyVitalityFill(partyMember.isPoisoned());
      if (vitalityFill && vitality.getFillTextureName() != vitalityFill) {
        void vitality.setFillTextureName(vitalityFill);
      }
      const vitalityColour = partyVitalityColour(partyMember.isPoisoned());
      if (vitalityColour) vitality.setBarColor(vitalityColour);
      vitality.setProgress(Math.min(Math.max(partyMember.getHP() / partyMember.getMaxHP(), 0), 1) * 100);
      (this.getControlByName(numbered('PB_FORCE', id + 1)) as GUIProgressBar).setProgress(Math.min(Math.max(partyMember.getFP() / partyMember.getMaxFP(), 0), 1) * 100);
      this.markPartyMember(id, partyMember);
      const portrait = this.getControlByName(numbered('BTN_CHAR', id + 1));
      if (portrait?.mouseOver) portrait.setTooltipText(portraitToolTip(partyMember));
    }
    this.syncToggleButtons();
    // ShowActionQueue(GetCombatMode) — client combat mode only
    // (not ExcitedDuration / SetCombatState timer / queue length).
    updateCombatMessage(delta);
    if (getClientCombatMode()) {
      this.showCombatUI();
      this.drawCombatMessage();
      this.drawActionQueue(oPC);
    } else {
      if (this.LBL_QUEUE0?.isVisible()) releaseCombatMessage();
      this.hideCombatUI();
    }
    if (TooltipGate.instant) this.drawTooltipKeyMessage();

    if (this.mobileHud?.active) {
      this.mobileHud.afterUpdate();
    }
  }

  show() {
    super.show();
    if (this.xboxHud?.active) this.xboxHud.show();
    this.BTN_ACTIONDOWN0.flipY();
    this.BTN_ACTIONDOWN1.flipY();
    this.BTN_ACTIONDOWN2.flipY();
    this.BTN_ACTIONDOWN3.flipY();
    this.BTN_TARGETDOWN0.flipY();
    this.BTN_TARGETDOWN1.flipY();
    this.BTN_TARGETDOWN2.flipY();
  }

  hide() {
    super.hide();
    this.xboxHud?.hide();
  }

  resize() {
    applyGUIScale();
    this.recalculatePosition();
    this.xboxHud?.resize();
    if (this.mobileHud?.active) {
      this.mobileHud.relayout(true);
    }
  }

  triggerControllerAPress() {
    if (GameState.CursorManager.selectedObject && !isWalkingToTalk(GameState.PartyManager.getCurrentPlayer())) {
      if (typeof GameState.CursorManager.selectedObject.onClick === 'function') {
        const pc = GameState.PartyManager.getCurrentPlayer();
        clearOrdersForClick(pc, GameState.CursorManager.selectedObject);
        GameState.CursorManager.selectedObject.onClick(pc);
      } else {
        let distance = GameState.PartyManager.getCurrentPlayer().position.distanceTo(GameState.CursorManager.selectedObject.position);
        if (distance > 1.5 && !(GameState.noClickTimer > 0)) {
          GameState.PartyManager.getCurrentPlayer().clearAllActions();
          GameState.CursorManager.selectedObject.clearAllActions();
          GameState.PartyManager.getCurrentPlayer().actionDialogObject(GameState.CursorManager.selectedObject);
        }
      }
    }
  }

}
