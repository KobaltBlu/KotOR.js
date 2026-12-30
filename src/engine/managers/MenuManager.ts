import * as KOTOR from "@engine/games/kotor/KOTOR";
import * as TSL from "@engine/games/tsl/TSL";
import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine";
import { EngineMode } from "@engine/enums/engine";
import type { GUIControl, GameMenu } from "@engine/gui";
import { MenuVirtualKeyboard } from "@engine/gui/keyboard/MenuVirtualKeyboard";
import { auditGuiMatrices, flushGuiMatrices } from "@engine/gui/guiMatrix";
import { applyGUIScale } from "@engine/gui/guiScaleOption";
import type { TradeDeal } from "@engine/multiplayer/trade/TradeScreen";
import type { TradeOffer } from "@engine/games/TradeOffer";
import type { Item } from "@engine/module/Item";
import { advanceArrowPulse } from "@engine/gui/arrowPulse";
import { ActionMenuManager } from "@engine/menu/ActionMenuManager";
import { EngineState } from "@engine/enums/engine/EngineState";
import { PerformanceMonitor } from "@core/utility/PerformanceMonitor";
import { EventManager } from "@engine/managers/EventManager";
import { AudioEngine } from "@engine/audio/AudioEngine";
import { SoundMode } from "@core/enums/audio/SoundMode";
import { EngineModeController } from '@engine/runtime/EngineModeController';

/**
 * MenuManager class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuManager.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuManager {
  /** m_fPulsingAlpha (0.4 ↔ 1.0). */
  static pulseOpacity: number;
  static activeMenus: GameMenu[];
  static activeModals: GameMenu[];
  /** Gap between menu renderOrder layers (control IDs are small). */
  static readonly GUI_LAYER_STRIDE = 10000;
  /** Base bias for activeModals so they draw above activeMenus. */
  static readonly GUI_MODAL_BASE = 100000;
  /** m_fAlphaPulseTimer — seconds left in current half-cycle. */
  static pulse: number;
  /** m_bAlphaPulsingUp. */
  static pulseAscending: boolean;

  static activeGUIElement: GUIControl;
  static hoveredGUIElement: GUIControl;

  // Dual-title slots typed as K1 class (TSL subclasses extend K1 and remain assignable).
  // TSL-only menus stay TSL.*.
  static CharGenAbilities: KOTOR.CharGenAbilities;
  static CharGenClass: KOTOR.CharGenClass;
  static CharGenCustomPanel: KOTOR.CharGenCustomPanel;
  static CharGenFeats: KOTOR.CharGenFeats;
  static CharGenMain: KOTOR.CharGenMain;
  static CharGenName: KOTOR.CharGenName;
  static CharGenPortCust: KOTOR.CharGenPortCust;
  static CharGenQuickOrCustom: KOTOR.CharGenQuickOrCustom;
  static CharGenQuickPanel: KOTOR.CharGenQuickPanel;
  static CharGenSkills: KOTOR.CharGenSkills;
  static InGameAreaTransition: KOTOR.InGameAreaTransition;
  static InGameBark: KOTOR.InGameBark;
  static InGameTalkNotice: KOTOR.InGameTalkNotice;
  static InGameWaitBox: KOTOR.InGameWaitBox;
  static InGameWaitScreen: KOTOR.InGameWaitScreen;
  static InGameComputer: KOTOR.InGameComputer;
  static InGameComputerCam: KOTOR.InGameComputerCam;
  static InGameConfirm: KOTOR.InGameConfirm;
  static MenuVirtualKeyboard: MenuVirtualKeyboard;
  static InGameDialog: KOTOR.InGameDialog;
  static InGameOverlay: KOTOR.InGameOverlay;
  static InGamePause: KOTOR.InGamePause;
  static LoadScreen: KOTOR.LoadScreen;
  static MainMenu: KOTOR.MainMenu;
  static MainMovies: KOTOR.MainMovies;
  static MainMusic: TSL.MainMusic;
  static MainOptions: KOTOR.MainOptions;
  static MenuCredits: KOTOR.MenuCredits;
  static MenuAbilities: KOTOR.MenuAbilities;
  static MenuAutoPause: KOTOR.MenuAutoPause;
  static MenuCharacter: KOTOR.MenuCharacter;
  static MenuChemicals: TSL.MenuChemicals;
  static MenuComponent: TSL.MenuComponent;
  static MenuDatapad: TSL.MenuDatapad;
  static MenuContainer: KOTOR.MenuContainer;
  static MenuEquipment: KOTOR.MenuEquipment;
  static MenuFeedback: KOTOR.MenuFeedback;
  static MenuGalaxyMap: KOTOR.MenuGalaxyMap;
  static MenuGameplay: KOTOR.MenuGameplay;
  static MenuGameOver: TSL.MenuGameOver;
  static MenuGraphics: KOTOR.MenuGraphics;
  static MenuGraphicsAdvanced: KOTOR.MenuGraphicsAdvanced;
  static GUIOptions: KOTOR.GUIOptions;
  static MenuInventory: KOTOR.MenuInventory;
  static MenuJournal: KOTOR.MenuJournal;
  static MenuLevelUp: KOTOR.MenuLevelUp;
  static MenuPowerLevelUp: KOTOR.MenuPowerLevelUp;
  static MenuMap: KOTOR.MenuMap;
  static MenuMessages: KOTOR.MenuMessages;
  static MenuOptions: KOTOR.MenuOptions;
  static MenuPartySelection: KOTOR.MenuPartySelection;
  static MenuPazaakWager: KOTOR.MenuPazaakWager;
  static MenuPazaakGame: KOTOR.MenuPazaakGame;
  static MenuAmount?: KOTOR.MenuAmount;
  static MenuTrade?: KOTOR.MenuTrade;
  static MenuTradeItems?: KOTOR.MenuTradeItems;
  /** Undefined without the multiplayer mod, which has its layout. */
  static MenuLobby?: KOTOR.MenuLobby;
  static MenuPazaakSetup: KOTOR.MenuPazaakSetup;
  static MenuResolutions: KOTOR.MenuResolutions;
  static MenuSaveLoad: KOTOR.MenuSaveLoad;
  static MenuSaveName: KOTOR.MenuSaveName;
  static MenuSound: KOTOR.MenuSound;
  static MenuSoundAdvanced: KOTOR.MenuSoundAdvanced;
  static MenuStatusSummary: KOTOR.MenuStatusSummary;
  static MenuStore: KOTOR.MenuStore;
  static MenuTop: KOTOR.MenuTop;
  static MenuToolTip: KOTOR.MenuToolTip;
  static MenuMouse: KOTOR.MenuMouse;
  static MenuKeyboardMapping: KOTOR.MenuKeyboardMapping;
  static MenuEnhancedGraphics: KOTOR.MenuEnhancedGraphics;
  static MenuMultiplayer: KOTOR.MenuMultiplayer;
  static MenuTextEntry: KOTOR.MenuTextEntry;
  static MenuKeyboardEntry: KOTOR.MenuKeyboardEntry;
  static MenuQuestItem: KOTOR.MenuQuestItem;
  static MenuScriptSelect: KOTOR.MenuScriptSelect;
  static MenuSkillInfo: KOTOR.MenuSkillInfo;
  static MenuUpgrade: KOTOR.MenuUpgrade;
  static MenuUpgradeItems: KOTOR.MenuUpgradeItems;
  static MenuUpgradeSelect: KOTOR.MenuUpgradeSelect;

  static Init(){

    MenuManager.activeMenus = [];
    MenuManager.activeModals = [];
    MenuManager.pulse = 0.75;
    MenuManager.pulseAscending = false;
    MenuManager.pulseOpacity = 1;

  }

  static Add(menu: GameMenu){
    if(!menu) return;

    EventManager.FireEvent('menu.add', {
      name: menu.constructor.name,
      resref: menu.gui_resref
    });

    MenuManager.MenuToolTip.hide();
    
    if(!menu.isOverlayGUI){
      //Hide the current top most menu in the list before adding the new Menu
      if(MenuManager.activeMenus.length)
        MenuManager.activeMenus[MenuManager.activeMenus.length-1].hide();

      const idx = MenuManager.activeMenus.indexOf(menu);
      if(idx >= 0)
        MenuManager.activeMenus.splice(idx, 1);
      
      MenuManager.activeMenus.push(menu);
  
      MenuManager.Resize();
      // ShowSWInGameGui: SetSoundMode(4). Only when leaving gameplay into a GUI menu.
      // Main menu / title GUI must not pause (ctor clears mode; menu music stays audible).
      if(
        menu.engineMode === EngineMode.GUI && !menu.keepsGameSound &&
        (GameState.Mode === EngineMode.INGAME ||
          GameState.Mode === EngineMode.MINIGAME ||
          GameState.Mode === EngineMode.FREELOOK ||
          GameState.Mode === EngineMode.DIALOG)
      ){
        AudioEngine.SetSoundMode(SoundMode.PAUSE_GUI, 0);
      }
    }else{
      if(MenuManager.activeModals.indexOf(menu) == -1){
        MenuManager.activeModals.push(menu);
        if(menu.acceptsPadInput) MenuManager.takeInputForPopUp(menu);
      }
    }
    MenuManager.syncGuiRenderOrderLayers();
  }

  /** A pop-up takes the keys: from the edit box under it, and from play. */
  private static takeInputForPopUp(menu: GameMenu){
    const focus = MenuManager.activeGUIElement as { editable?: boolean } | undefined;
    // A message box gives the edit box its keys back when it closes.
    if(focus?.editable && menu !== MenuManager.InGameConfirm) MenuManager.activeGUIElement = undefined;
    MenuManager.releasePlayKeys();
  }

  /** Keys held in play are let go when a pop-up opens or closes over it. */
  private static releasePlayKeys(){
    if(GameState.Mode !== EngineMode.GUI) GameState.controls?.keyboard?.releaseAll();
  }

  static Remove(menu: GameMenu){
    if(!menu) return;

    EventManager.FireEvent('menu.remove', {
      name: menu.constructor.name,
      resref: menu.gui_resref
    });

    if(!menu.isOverlayGUI){
      const mIdx = MenuManager.activeMenus.indexOf(menu);
      if(mIdx >= 0)
        MenuManager.activeMenus.splice(mIdx, 1);

      //Reshow the new top most menu in the list
      if(MenuManager.activeMenus.length){
        const currentMenu = MenuManager.GetCurrentMenu();
        currentMenu.show();
        EventManager.FireEvent('menu.show', {
          name: currentMenu.constructor.name,
          resref: currentMenu.gui_resref
        });
      }

      MenuManager.Resize();

      // HideSWInGameGui: SetSoundMode(0) when leaving GUI pause screens.
      // Only pop when no GUI-mode menus remain (nested SetSoundMode(4) is a no-op).
      if(menu.engineMode === EngineMode.GUI && !menu.keepsGameSound && !MenuManager.hasGuiPauseMenu()){
        AudioEngine.SetSoundMode(SoundMode.POP, 0);
      }

      if((!MenuManager.activeMenus.length || MenuManager.activeMenus[MenuManager.activeMenus.length-1].engineMode != EngineMode.GUI) && GameState.Mode !== EngineMode.MOVIE){
        EngineModeController.RestoreEnginePlayMode();
      }
    }else{
      const mIdx = MenuManager.activeModals.indexOf(menu);
      if(mIdx >= 0){
        MenuManager.activeModals.splice(mIdx, 1);
        if(menu.acceptsPadInput) MenuManager.releasePlayKeys();
      }
    }
    // A closed screen's edit box no longer takes the keys.
    if(MenuManager.activeGUIElement?.menu === menu) MenuManager.activeGUIElement = undefined;
    MenuManager.syncGuiRenderOrderLayers();
  }

  /**
   * Assign renderOrder biases so later activeMenus / activeModals draw above earlier ones.
   * Overlays (modals) use GUI_MODAL_BASE so they sit above any non-modal menu.
   * childMenu (e.g. MenuTop) inherits the parent bias via GameMenu.setRenderOrderBias.
   */
  static syncGuiRenderOrderLayers(){
    const stride = MenuManager.GUI_LAYER_STRIDE;
    const menus = MenuManager.activeMenus;
    for(let i = 0, len = menus.length; i < len; i++){
      menus[i].setRenderOrderBias(i * stride);
    }
    const modals = MenuManager.activeModals;
    const modalBase = MenuManager.GUI_MODAL_BASE;
    for(let i = 0, len = modals.length; i < len; i++){
      modals[i].setRenderOrderBias(modalBase + i * stride);
    }
    // Hover help is in neither list, and goes over them all.
    MenuManager.MenuToolTip?.setRenderOrderBias(modalBase + modals.length * stride);
  }

  /** True if any non-overlay active menu uses EngineMode.GUI (in-game pause GUI). */
  static hasGuiPauseMenu(): boolean {
    return MenuManager.activeMenus.some(
      (m) => !m.isOverlayGUI && m.engineMode === EngineMode.GUI && !m.keepsGameSound
    );
  }

  static ClearMenus(){
    while(MenuManager.activeMenus.length){
      MenuManager.activeMenus[0].close();
    }
    while(MenuManager.activeModals.length){
      MenuManager.activeModals[0].close();
    }
    if(GameState.Mode == EngineMode.LOADING){
      GameState.MenuManager.LoadScreen.open();
    }
  }

  /** Cancel the message box or container window that is up, as when the controlled character dies. */
  static CancelPopUps(){
    if(MenuManager.InGameConfirm?.isVisible()) MenuManager.InGameConfirm.triggerEscapePress();
    if(MenuManager.MenuContainer?.isVisible()) MenuManager.MenuContainer.close();
  }

  /** Get the topmost menu in the active menu stack. */
  static GetCurrentMenu() : GameMenu | undefined {
    if(!MenuManager.activeMenus.length) return undefined;
    return MenuManager.activeMenus[MenuManager.activeMenus.length-1];
  }

  /** Topmost menu for input: overlay modals above the regular menu stack. */
  static GetForegroundMenu(): GameMenu | undefined {
    if(MenuManager.activeModals.length){
      return MenuManager.activeModals[MenuManager.activeModals.length - 1];
    }
    if(MenuManager.activeMenus.length){
      return MenuManager.activeMenus[MenuManager.activeMenus.length - 1];
    }
    return undefined;
  }

  /** A menu or modal is open. */
  static hasOpenMenu(): boolean {
    return MenuManager.activeMenus.length > 0 || MenuManager.activeModals.length > 0;
  }

  static Resize(){
    for(let i = 0, len = MenuManager.activeMenus.length; i < len; i++){
      MenuManager.activeMenus[i].resize();
    }
    for(let i = 0, len = MenuManager.activeModals.length; i < len; i++){
      MenuManager.activeModals[i].resize();
    }
    if(MenuManager.InGameOverlay?.bVisible){
      MenuManager.InGameOverlay.resize();
    }
    if(MenuManager.InGamePause?.bVisible){
      MenuManager.InGamePause.resize();
    }
  }

  /** Redraw all text after the small fonts option changed. */
  static updateFontSizes(){
    for(const menu of Object.values(MenuManager)){
      (menu as GameMenu)?.tGuiPanel?.updateFontSize?.();
    }
  }

  static Update(delta = 0){
    GameState.CursorManager.updateCursor();
    GameState.CursorManager.cursor.renderOrder = 9999999;

    // UpdatePulsing — triangle wave between 0.4 and 1.0 over 0.75s half-cycles.
    const HALF_CYCLE = 0.75;
    MenuManager.pulse -= delta;
    if(MenuManager.pulse < 0){
      MenuManager.pulseAscending = !MenuManager.pulseAscending;
      MenuManager.pulse = HALF_CYCLE;
    }
    const from = MenuManager.pulseAscending ? 0.4 : 1.0;
    const to = MenuManager.pulseAscending ? 1.0 : 0.4;
    MenuManager.pulseOpacity = (to - from) * (HALF_CYCLE - MenuManager.pulse) * (1 / HALF_CYCLE) + from;

    advanceArrowPulse(delta);

    // InGameOverlay lives on activeMenus (isOverlayGUI is false). Do not
    // special-case update here — that doubled LBL_MapView 120² RTT each frame.

    if(GameState.Mode == EngineMode.INGAME && GameState.State == EngineState.PAUSED){
      MenuManager.InGamePause.update(delta);
    }

    let activeMenus = MenuManager.activeMenus;
    for(let i = 0, len = activeMenus.length; i < len; i++){
      activeMenus[i].update(delta);
    }

    let activeModals = MenuManager.activeModals;
    for(let i = 0, len = activeModals.length; i < len; i++){
      activeModals[i].update(delta);
    }

    // The cursor is drawn over everything: keep it last.
    if(GameState.scene_gui.children[GameState.scene_gui.children.length - 1] !== GameState.scene_cursor_holder){
      GameState.scene_gui.add(GameState.scene_cursor_holder);
    }

    flushGuiMatrices();
    if(GameState.debugMode && GameState.scene_gui){
      auditGuiMatrices(GameState.scene_gui);
    }

  }

  static async GameMenuLoader(menuConstructor: any): Promise<GameMenu> {
    PerformanceMonitor.start(menuConstructor.name+'.GameMenuLoader');
    const menu: GameMenu = new menuConstructor();
    menu.manager = MenuManager;
    await menu.load();
    PerformanceMonitor.stop(menuConstructor.name+'.GameMenuLoader');
    return menu;
  }  
  
  static async LoadMainGameMenus(){
    try{
      if(GameState.GameKey == GameEngineType.KOTOR){
        [
          MenuManager.LoadScreen,
          MenuManager.MainMenu,
          MenuManager.MainMovies,
          MenuManager.MenuCredits,
          MenuManager.MainOptions,
          MenuManager.MenuResolutions,
          MenuManager.MenuSaveLoad,
          MenuManager.MenuSaveName,
          MenuManager.MenuGameplay,
          MenuManager.MenuGraphics,
          MenuManager.MenuGraphicsAdvanced,
          MenuManager.GUIOptions,
          MenuManager.MenuAutoPause,
          MenuManager.MenuToolTip,
          MenuManager.MenuSound,
          MenuManager.MenuSoundAdvanced,
          MenuManager.MenuFeedback,
          MenuManager.MenuMouse,
          MenuManager.MenuKeyboardMapping,
          MenuManager.MenuEnhancedGraphics,
          MenuManager.MenuMultiplayer,
          MenuManager.MenuTextEntry,
          MenuManager.MenuKeyboardEntry,
          MenuManager.InGameConfirm,
        ] = await Promise.all([
          MenuManager.GameMenuLoader(KOTOR.LoadScreen),
          MenuManager.GameMenuLoader(KOTOR.MainMenu),
          MenuManager.GameMenuLoader(KOTOR.MainMovies),
          MenuManager.GameMenuLoader(KOTOR.MenuCredits),
          MenuManager.GameMenuLoader(KOTOR.MainOptions),
          MenuManager.GameMenuLoader(KOTOR.MenuResolutions),
          MenuManager.GameMenuLoader(KOTOR.MenuSaveLoad),
          MenuManager.GameMenuLoader(KOTOR.MenuSaveName),
          MenuManager.GameMenuLoader(KOTOR.MenuGameplay),
          MenuManager.GameMenuLoader(KOTOR.MenuGraphics),
          MenuManager.GameMenuLoader(KOTOR.MenuGraphicsAdvanced),
          MenuManager.GameMenuLoader(KOTOR.GUIOptions),
          MenuManager.GameMenuLoader(KOTOR.MenuAutoPause),
          MenuManager.GameMenuLoader(KOTOR.MenuToolTip),
          MenuManager.GameMenuLoader(KOTOR.MenuSound),
          MenuManager.GameMenuLoader(KOTOR.MenuSoundAdvanced),
          MenuManager.GameMenuLoader(KOTOR.MenuFeedback),
          MenuManager.GameMenuLoader(KOTOR.MenuMouse),
          MenuManager.GameMenuLoader(KOTOR.MenuKeyboardMapping),
          MenuManager.GameMenuLoader(KOTOR.MenuEnhancedGraphics),
          MenuManager.GameMenuLoader(KOTOR.MenuMultiplayer),
          MenuManager.GameMenuLoader(KOTOR.MenuTextEntry),
          MenuManager.GameMenuLoader(KOTOR.MenuKeyboardEntry),
          MenuManager.GameMenuLoader(KOTOR.InGameConfirm),
        ]) as [
          KOTOR.LoadScreen, KOTOR.MainMenu, KOTOR.MainMovies, KOTOR.MenuCredits, KOTOR.MainOptions,
          KOTOR.MenuResolutions, KOTOR.MenuSaveLoad, KOTOR.MenuSaveName, KOTOR.MenuGameplay,
          KOTOR.MenuGraphics, KOTOR.MenuGraphicsAdvanced, KOTOR.GUIOptions, KOTOR.MenuAutoPause, KOTOR.MenuToolTip,
          KOTOR.MenuSound, KOTOR.MenuSoundAdvanced, KOTOR.MenuFeedback, KOTOR.MenuMouse,
          KOTOR.MenuKeyboardMapping, KOTOR.MenuEnhancedGraphics, KOTOR.MenuMultiplayer, KOTOR.MenuTextEntry, KOTOR.MenuKeyboardEntry, KOTOR.InGameConfirm,
        ];
      }else if(GameState.GameKey == GameEngineType.TSL){
        [
          MenuManager.LoadScreen,
          MenuManager.MainMenu,
          MenuManager.MainMovies,
          MenuManager.MainMusic,
          MenuManager.MenuCredits,
          MenuManager.MainOptions,
          MenuManager.MenuResolutions,
          MenuManager.MenuSaveLoad,
          MenuManager.MenuSaveName,
          MenuManager.MenuGameplay,
          MenuManager.MenuGraphics,
          MenuManager.MenuGraphicsAdvanced,
          MenuManager.GUIOptions,
          MenuManager.MenuAutoPause,
          MenuManager.MenuToolTip,
          MenuManager.MenuSound,
          MenuManager.MenuSoundAdvanced,
          MenuManager.MenuFeedback,
          MenuManager.MenuMouse,
          MenuManager.MenuKeyboardMapping,
          MenuManager.MenuEnhancedGraphics,
          MenuManager.MenuMultiplayer,
          MenuManager.MenuTextEntry,
          MenuManager.MenuKeyboardEntry,
          MenuManager.InGameConfirm,
        ] = await Promise.all([
          MenuManager.GameMenuLoader(TSL.LoadScreen),
          MenuManager.GameMenuLoader(TSL.MainMenu),
          MenuManager.GameMenuLoader(TSL.MainMovies),
          MenuManager.GameMenuLoader(TSL.MainMusic),
          MenuManager.GameMenuLoader(TSL.MenuCredits),
          MenuManager.GameMenuLoader(TSL.MainOptions),
          MenuManager.GameMenuLoader(TSL.MenuResolutions),
          MenuManager.GameMenuLoader(TSL.MenuSaveLoad),
          MenuManager.GameMenuLoader(TSL.MenuSaveName),
          MenuManager.GameMenuLoader(TSL.MenuGameplay),
          MenuManager.GameMenuLoader(TSL.MenuGraphics),
          MenuManager.GameMenuLoader(TSL.MenuGraphicsAdvanced),
          MenuManager.GameMenuLoader(TSL.GUIOptions),
          MenuManager.GameMenuLoader(TSL.MenuAutoPause),
          MenuManager.GameMenuLoader(TSL.MenuToolTip),
          MenuManager.GameMenuLoader(TSL.MenuSound),
          MenuManager.GameMenuLoader(TSL.MenuSoundAdvanced),
          MenuManager.GameMenuLoader(TSL.MenuFeedback),
          MenuManager.GameMenuLoader(TSL.MenuMouse),
          MenuManager.GameMenuLoader(TSL.MenuKeyboardMapping),
          MenuManager.GameMenuLoader(TSL.MenuEnhancedGraphics),
          MenuManager.GameMenuLoader(TSL.MenuMultiplayer),
          MenuManager.GameMenuLoader(TSL.MenuTextEntry),
          MenuManager.GameMenuLoader(TSL.MenuKeyboardEntry),
          MenuManager.GameMenuLoader(TSL.InGameConfirm),
        ]) as [
          KOTOR.LoadScreen, KOTOR.MainMenu, KOTOR.MainMovies, TSL.MainMusic, KOTOR.MenuCredits, KOTOR.MainOptions,
          KOTOR.MenuResolutions, KOTOR.MenuSaveLoad, KOTOR.MenuSaveName, KOTOR.MenuGameplay,
          KOTOR.MenuGraphics, KOTOR.MenuGraphicsAdvanced, KOTOR.GUIOptions, KOTOR.MenuAutoPause, KOTOR.MenuToolTip,
          KOTOR.MenuSound, KOTOR.MenuSoundAdvanced, KOTOR.MenuFeedback, KOTOR.MenuMouse,
          KOTOR.MenuKeyboardMapping, KOTOR.MenuEnhancedGraphics, KOTOR.MenuMultiplayer, KOTOR.MenuTextEntry, KOTOR.MenuKeyboardEntry, KOTOR.InGameConfirm,
        ];
      }
      MenuManager.MenuVirtualKeyboard = await MenuManager.GameMenuLoader(MenuVirtualKeyboard) as MenuVirtualKeyboard;
    }catch(e){
      console.error(e);
    }
  }
  
  static async LoadCharGenGameMenus(){
    try{
      if(GameState.GameKey == GameEngineType.KOTOR){
        [
          MenuManager.CharGenMain,
          MenuManager.CharGenAbilities,
          MenuManager.CharGenClass,
          MenuManager.CharGenCustomPanel,
          MenuManager.CharGenFeats,
          MenuManager.CharGenName,
          MenuManager.CharGenPortCust,
          MenuManager.CharGenQuickOrCustom,
          MenuManager.CharGenQuickPanel,
          MenuManager.CharGenSkills,
        ] = await Promise.all([
          MenuManager.GameMenuLoader(KOTOR.CharGenMain),
          MenuManager.GameMenuLoader(KOTOR.CharGenAbilities),
          MenuManager.GameMenuLoader(KOTOR.CharGenClass),
          MenuManager.GameMenuLoader(KOTOR.CharGenCustomPanel),
          MenuManager.GameMenuLoader(KOTOR.CharGenFeats),
          MenuManager.GameMenuLoader(KOTOR.CharGenName),
          MenuManager.GameMenuLoader(KOTOR.CharGenPortCust),
          MenuManager.GameMenuLoader(KOTOR.CharGenQuickOrCustom),
          MenuManager.GameMenuLoader(KOTOR.CharGenQuickPanel),
          MenuManager.GameMenuLoader(KOTOR.CharGenSkills),
        ]) as [
          KOTOR.CharGenMain, KOTOR.CharGenAbilities, KOTOR.CharGenClass, KOTOR.CharGenCustomPanel,
          KOTOR.CharGenFeats, KOTOR.CharGenName, KOTOR.CharGenPortCust, KOTOR.CharGenQuickOrCustom,
          KOTOR.CharGenQuickPanel, KOTOR.CharGenSkills,
        ];
      }else if(GameState.GameKey == GameEngineType.TSL){
        [
          MenuManager.CharGenAbilities,
          MenuManager.CharGenClass,
          MenuManager.CharGenCustomPanel,
          MenuManager.CharGenFeats,
          MenuManager.CharGenMain,
          MenuManager.CharGenName,
          MenuManager.CharGenPortCust,
          MenuManager.CharGenQuickOrCustom,
          MenuManager.CharGenQuickPanel,
          MenuManager.CharGenSkills,
        ] = await Promise.all([
          MenuManager.GameMenuLoader(TSL.CharGenAbilities),
          MenuManager.GameMenuLoader(TSL.CharGenClass),
          MenuManager.GameMenuLoader(TSL.CharGenCustomPanel),
          MenuManager.GameMenuLoader(TSL.CharGenFeats),
          MenuManager.GameMenuLoader(TSL.CharGenMain),
          MenuManager.GameMenuLoader(TSL.CharGenName),
          MenuManager.GameMenuLoader(TSL.CharGenPortCust),
          MenuManager.GameMenuLoader(TSL.CharGenQuickOrCustom),
          MenuManager.GameMenuLoader(TSL.CharGenQuickPanel),
          MenuManager.GameMenuLoader(TSL.CharGenSkills),
        ]) as [
          KOTOR.CharGenAbilities, KOTOR.CharGenClass, KOTOR.CharGenCustomPanel, KOTOR.CharGenFeats,
          KOTOR.CharGenMain, KOTOR.CharGenName, KOTOR.CharGenPortCust, KOTOR.CharGenQuickOrCustom,
          KOTOR.CharGenQuickPanel, KOTOR.CharGenSkills,
        ];
      }
    }catch(e){
      console.error(e);
    }
  }

  /** Lazy-load skill-info box (/ CharGen ShowGranted). */
  static async EnsureSkillInfoMenu(){
    if(MenuManager.MenuSkillInfo) return;
    const isTSL = GameState.GameKey == GameEngineType.TSL;
    try{
      MenuManager.MenuSkillInfo = await MenuManager.GameMenuLoader(
        isTSL ? TSL.MenuSkillInfo : KOTOR.MenuSkillInfo
      ) as KOTOR.MenuSkillInfo;
    }catch(e){
      console.error(e);
    }
  }

  /**
   * Lazy-load in-game level-up UI.
   * ShowLevelUpGUI → GUI (MAINCG)
   * with child GUI (LEVELUPPNL), plus step panels.
   */
  static async EnsureLevelUpMenus(){
    const isTSL = GameState.GameKey == GameEngineType.TSL;
    try{
      if(!MenuManager.CharGenMain){
        MenuManager.CharGenMain = await MenuManager.GameMenuLoader(
          isTSL ? TSL.CharGenMain : KOTOR.CharGenMain
        ) as KOTOR.CharGenMain;
      }
      if(!MenuManager.CharGenAbilities){
        MenuManager.CharGenAbilities = await MenuManager.GameMenuLoader(
          isTSL ? TSL.CharGenAbilities : KOTOR.CharGenAbilities
        ) as KOTOR.CharGenAbilities;
      }
      if(!MenuManager.CharGenSkills){
        MenuManager.CharGenSkills = await MenuManager.GameMenuLoader(
          isTSL ? TSL.CharGenSkills : KOTOR.CharGenSkills
        ) as KOTOR.CharGenSkills;
      }
      if(!MenuManager.CharGenFeats){
        MenuManager.CharGenFeats = await MenuManager.GameMenuLoader(
          isTSL ? TSL.CharGenFeats : KOTOR.CharGenFeats
        ) as KOTOR.CharGenFeats;
      }
      if(!MenuManager.MenuPowerLevelUp){
        MenuManager.MenuPowerLevelUp = await MenuManager.GameMenuLoader(
          isTSL ? TSL.MenuPowerLevelUp : KOTOR.MenuPowerLevelUp
        ) as KOTOR.MenuPowerLevelUp;
      }
      if(!MenuManager.MenuLevelUp){
        MenuManager.MenuLevelUp = await MenuManager.GameMenuLoader(
          isTSL ? TSL.MenuLevelUp : KOTOR.MenuLevelUp
        ) as KOTOR.MenuLevelUp;
      }
    }catch(e){
      console.error(e);
    }
  }

  /** The steps of a new character. In a running game only multiplayer needs them. */
  static async ensureCustomPanel(): Promise<void> {
    MenuManager.CharGenCustomPanel ??= await MenuManager.GameMenuLoader(
      GameState.GameKey == GameEngineType.TSL ? TSL.CharGenCustomPanel : KOTOR.CharGenCustomPanel
    ) as KOTOR.CharGenCustomPanel;
  }

  static #ingameMenusLoaded = false;
  static #talkNotice?: Promise<GameMenu>;
  /** Also needed before the first area: players in the lobby see the opening movie. */
  static async loadTalkNotice(): Promise<void> {
    MenuManager.#talkNotice ??= MenuManager.GameMenuLoader(
      GameState.GameKey == GameEngineType.TSL ? TSL.InGameTalkNotice : KOTOR.InGameTalkNotice
    );
    MenuManager.InGameTalkNotice = await MenuManager.#talkNotice as KOTOR.InGameTalkNotice;
  }

  static #waitScreen?: Promise<GameMenu>;
  /** Only multiplayer games need it. */
  static async loadWaitScreen(): Promise<void> {
    MenuManager.#waitScreen ??= MenuManager.GameMenuLoader(
      GameState.GameKey == GameEngineType.TSL ? TSL.InGameWaitScreen : KOTOR.InGameWaitScreen
    );
    MenuManager.InGameWaitScreen = await MenuManager.#waitScreen as KOTOR.InGameWaitScreen;
  }

  static #waitBox?: Promise<GameMenu>;
  /** Only multiplayer games need it. */
  static async loadWaitBox(): Promise<void> {
    MenuManager.#waitBox ??= MenuManager.GameMenuLoader(
      GameState.GameKey == GameEngineType.TSL ? TSL.InGameWaitBox : KOTOR.InGameWaitBox
    );
    MenuManager.InGameWaitBox = await MenuManager.#waitBox as KOTOR.InGameWaitBox;
  }

  static #amount?: Promise<GameMenu>;
  /** Only multiplayer games need it, so it is loaded when first asked for. */
  static async askAmount(question: KOTOR.AmountQuestion): Promise<void> {
    MenuManager.#amount ??= MenuManager.GameMenuLoader(
      GameState.GameKey == GameEngineType.TSL ? TSL.MenuAmount : KOTOR.MenuAmount
    );
    MenuManager.MenuAmount = await MenuManager.#amount as KOTOR.MenuAmount;
    MenuManager.MenuAmount.ask(question);
  }

  /** Opens the trade window. False without the multiplayer mod, which has its layout. */
  static async openTrade(deal: TradeDeal): Promise<boolean> {
    if(!MenuManager.MenuTrade){
      const menu = await MenuManager.GameMenuLoader(
        GameState.GameKey == GameEngineType.TSL ? TSL.MenuTrade : KOTOR.MenuTrade
      ) as KOTOR.MenuTrade;
      if(!menu.tGuiPanel) return false;
      MenuManager.MenuTrade = menu;
    }
    MenuManager.MenuTrade.openFor(deal);
    return true;
  }

  static #lobby?: Promise<GameMenu>;
  /** Opens the lobby once its layout is read, if it is still wanted by then. */
  static async openLobby(isWanted: () => boolean): Promise<void> {
    MenuManager.#lobby ??= MenuManager.GameMenuLoader(
      GameState.GameKey == GameEngineType.TSL ? TSL.MenuLobby : KOTOR.MenuLobby
    );
    const menu = await MenuManager.#lobby as KOTOR.MenuLobby;
    if(!menu.tGuiPanel) return;
    MenuManager.MenuLobby = menu;
    if(isWanted() && !menu.isVisible()) menu.open();
  }

  static #tradeItems?: Promise<GameMenu>;
  static async openTradeItems(offer: TradeOffer, add: (item: Item) => void): Promise<void> {
    MenuManager.#tradeItems ??= MenuManager.GameMenuLoader(
      GameState.GameKey == GameEngineType.TSL ? TSL.MenuTradeItems : KOTOR.MenuTradeItems
    );
    MenuManager.MenuTradeItems = await MenuManager.#tradeItems as KOTOR.MenuTradeItems;
    if(MenuManager.MenuTrade?.isVisible()) MenuManager.MenuTradeItems.openFor(offer, add);
  }

  static async LoadInGameMenus(){
    if(MenuManager.#ingameMenusLoaded) return;
    MenuManager.#ingameMenusLoaded = true;
    ActionMenuManager.InitActionMenuPanels();
    try{
      if(GameState.GameKey == GameEngineType.KOTOR){
        [
          MenuManager.InGameAreaTransition,
          MenuManager.InGameBark,
          MenuManager.InGameComputer,
          MenuManager.InGameComputerCam,
          MenuManager.InGameDialog,
          MenuManager.InGameOverlay,
          MenuManager.InGamePause,
          MenuManager.MenuAbilities,
          MenuManager.MenuCharacter,
          MenuManager.MenuContainer,
          MenuManager.MenuEquipment,
          MenuManager.MenuGalaxyMap,
          MenuManager.MenuInventory,
          MenuManager.MenuJournal,
          MenuManager.MenuQuestItem,
          MenuManager.MenuScriptSelect,
          MenuManager.MenuLevelUp,
          MenuManager.MenuMap,
          MenuManager.MenuMessages,
          MenuManager.MenuOptions,
          MenuManager.MenuPartySelection,
          MenuManager.MenuStore,
          MenuManager.MenuTop,
          MenuManager.MenuUpgrade,
          MenuManager.MenuUpgradeItems,
          MenuManager.MenuUpgradeSelect,
          MenuManager.MenuPazaakWager,
          MenuManager.MenuPazaakGame,
          MenuManager.MenuPazaakSetup,
        ] = await Promise.all([
          MenuManager.GameMenuLoader(KOTOR.InGameAreaTransition),
          MenuManager.GameMenuLoader(KOTOR.InGameBark),
          MenuManager.GameMenuLoader(KOTOR.InGameComputer),
          MenuManager.GameMenuLoader(KOTOR.InGameComputerCam),
          MenuManager.GameMenuLoader(KOTOR.InGameDialog),
          MenuManager.GameMenuLoader(KOTOR.InGameOverlay),
          MenuManager.GameMenuLoader(KOTOR.InGamePause),
          MenuManager.GameMenuLoader(KOTOR.MenuAbilities),
          MenuManager.GameMenuLoader(KOTOR.MenuCharacter),
          MenuManager.GameMenuLoader(KOTOR.MenuContainer),
          MenuManager.GameMenuLoader(KOTOR.MenuEquipment),
          MenuManager.GameMenuLoader(KOTOR.MenuGalaxyMap),
          MenuManager.GameMenuLoader(KOTOR.MenuInventory),
          MenuManager.GameMenuLoader(KOTOR.MenuJournal),
          MenuManager.GameMenuLoader(KOTOR.MenuQuestItem),
          MenuManager.GameMenuLoader(KOTOR.MenuScriptSelect),
          MenuManager.GameMenuLoader(KOTOR.MenuLevelUp),
          MenuManager.GameMenuLoader(KOTOR.MenuMap),
          MenuManager.GameMenuLoader(KOTOR.MenuMessages),
          MenuManager.GameMenuLoader(KOTOR.MenuOptions),
          MenuManager.GameMenuLoader(KOTOR.MenuPartySelection),
          MenuManager.GameMenuLoader(KOTOR.MenuStore),
          MenuManager.GameMenuLoader(KOTOR.MenuTop),
          MenuManager.GameMenuLoader(KOTOR.MenuUpgrade),
          MenuManager.GameMenuLoader(KOTOR.MenuUpgradeItems),
          MenuManager.GameMenuLoader(KOTOR.MenuUpgradeSelect),
          MenuManager.GameMenuLoader(KOTOR.MenuPazaakWager),
          MenuManager.GameMenuLoader(KOTOR.MenuPazaakGame),
          MenuManager.GameMenuLoader(KOTOR.MenuPazaakSetup),
        ]) as [
          KOTOR.InGameAreaTransition, KOTOR.InGameBark, KOTOR.InGameComputer, KOTOR.InGameComputerCam,
          KOTOR.InGameDialog, KOTOR.InGameOverlay, KOTOR.InGamePause, KOTOR.MenuAbilities,
          KOTOR.MenuCharacter, KOTOR.MenuContainer, KOTOR.MenuEquipment, KOTOR.MenuGalaxyMap,
          KOTOR.MenuInventory, KOTOR.MenuJournal, KOTOR.MenuQuestItem, KOTOR.MenuScriptSelect,
          KOTOR.MenuLevelUp, KOTOR.MenuMap,
          KOTOR.MenuMessages, KOTOR.MenuOptions, KOTOR.MenuPartySelection,
          KOTOR.MenuStore, KOTOR.MenuTop, KOTOR.MenuUpgrade, KOTOR.MenuUpgradeItems,
          KOTOR.MenuUpgradeSelect, KOTOR.MenuPazaakWager, KOTOR.MenuPazaakGame, KOTOR.MenuPazaakSetup,
        ];
      }else if(GameState.GameKey == GameEngineType.TSL){
        [
          MenuManager.InGameAreaTransition,
          MenuManager.InGameBark,
          MenuManager.InGameComputer,
          MenuManager.InGameComputerCam,
          MenuManager.InGameDialog,
          MenuManager.InGameOverlay,
          MenuManager.InGamePause,
          MenuManager.MenuAbilities,
          MenuManager.MenuCharacter,
          MenuManager.MenuChemicals,
          MenuManager.MenuComponent,
          MenuManager.MenuDatapad,
          MenuManager.MenuContainer,
          MenuManager.MenuEquipment,
          MenuManager.MenuGalaxyMap,
          MenuManager.MenuInventory,
          MenuManager.MenuJournal,
          MenuManager.MenuScriptSelect,
          MenuManager.MenuLevelUp,
          MenuManager.MenuMap,
          MenuManager.MenuMessages,
          MenuManager.MenuOptions,
          MenuManager.MenuPartySelection,
          MenuManager.MenuStore,
          MenuManager.MenuTop,
          MenuManager.MenuUpgrade,
          MenuManager.MenuUpgradeItems,
          MenuManager.MenuUpgradeSelect,
          MenuManager.MenuPazaakWager,
          MenuManager.MenuPazaakGame,
          MenuManager.MenuPazaakSetup,
          MenuManager.MenuGameOver,
        ] = await Promise.all([
          MenuManager.GameMenuLoader(TSL.InGameAreaTransition),
          MenuManager.GameMenuLoader(TSL.InGameBark),
          MenuManager.GameMenuLoader(TSL.InGameComputer),
          MenuManager.GameMenuLoader(TSL.InGameComputerCam),
          MenuManager.GameMenuLoader(TSL.InGameDialog),
          MenuManager.GameMenuLoader(TSL.InGameOverlay),
          MenuManager.GameMenuLoader(TSL.InGamePause),
          MenuManager.GameMenuLoader(TSL.MenuAbilities),
          MenuManager.GameMenuLoader(TSL.MenuCharacter),
          MenuManager.GameMenuLoader(TSL.MenuChemicals),
          MenuManager.GameMenuLoader(TSL.MenuComponent),
          MenuManager.GameMenuLoader(TSL.MenuDatapad),
          MenuManager.GameMenuLoader(TSL.MenuContainer),
          MenuManager.GameMenuLoader(TSL.MenuEquipment),
          MenuManager.GameMenuLoader(TSL.MenuGalaxyMap),
          MenuManager.GameMenuLoader(TSL.MenuInventory),
          MenuManager.GameMenuLoader(TSL.MenuJournal),
          MenuManager.GameMenuLoader(TSL.MenuScriptSelect),
          MenuManager.GameMenuLoader(TSL.MenuLevelUp),
          MenuManager.GameMenuLoader(TSL.MenuMap),
          MenuManager.GameMenuLoader(TSL.MenuMessages),
          MenuManager.GameMenuLoader(TSL.MenuOptions),
          MenuManager.GameMenuLoader(TSL.MenuPartySelection),
          MenuManager.GameMenuLoader(TSL.MenuStore),
          MenuManager.GameMenuLoader(TSL.MenuTop),
          MenuManager.GameMenuLoader(TSL.MenuUpgrade),
          MenuManager.GameMenuLoader(TSL.MenuUpgradeItems),
          MenuManager.GameMenuLoader(TSL.MenuUpgradeSelect),
          MenuManager.GameMenuLoader(TSL.MenuPazaakWager),
          MenuManager.GameMenuLoader(TSL.MenuPazaakGame),
          MenuManager.GameMenuLoader(TSL.MenuPazaakSetup),
          MenuManager.GameMenuLoader(TSL.MenuGameOver),
        ]) as [
          KOTOR.InGameAreaTransition, KOTOR.InGameBark, KOTOR.InGameComputer, KOTOR.InGameComputerCam,
          KOTOR.InGameDialog, KOTOR.InGameOverlay, KOTOR.InGamePause, KOTOR.MenuAbilities,
          KOTOR.MenuCharacter, TSL.MenuChemicals, TSL.MenuComponent, TSL.MenuDatapad, KOTOR.MenuContainer, KOTOR.MenuEquipment,
          KOTOR.MenuGalaxyMap, KOTOR.MenuInventory, KOTOR.MenuJournal, KOTOR.MenuScriptSelect,
          KOTOR.MenuLevelUp,
          KOTOR.MenuMap, KOTOR.MenuMessages, KOTOR.MenuOptions,
          KOTOR.MenuPartySelection, KOTOR.MenuStore, KOTOR.MenuTop, KOTOR.MenuUpgrade,
          KOTOR.MenuUpgradeItems, KOTOR.MenuUpgradeSelect, KOTOR.MenuPazaakWager,
          KOTOR.MenuPazaakGame, KOTOR.MenuPazaakSetup, TSL.MenuGameOver,
        ];
      }

      await MenuManager.loadTalkNotice();

      MenuManager.MenuStatusSummary = await MenuManager.GameMenuLoader(
        GameState.GameKey == GameEngineType.TSL ? TSL.MenuStatusSummary : KOTOR.MenuStatusSummary
      ) as KOTOR.MenuStatusSummary;

      MenuManager.MenuJournal.childMenu = GameState.MenuManager.MenuTop;
      MenuManager.MenuInventory.childMenu = GameState.MenuManager.MenuTop;
      MenuManager.MenuEquipment.childMenu = GameState.MenuManager.MenuTop;
      MenuManager.MenuCharacter.childMenu = GameState.MenuManager.MenuTop;
      MenuManager.MenuMessages.childMenu = GameState.MenuManager.MenuTop;
      MenuManager.MenuOptions.childMenu = GameState.MenuManager.MenuTop;
      MenuManager.MenuMap.childMenu = GameState.MenuManager.MenuTop;
      MenuManager.MenuAbilities.childMenu = GameState.MenuManager.MenuTop;

      applyGUIScale();

      if(GameState.GameKey == GameEngineType.TSL){
        MenuManager.MenuPartySelection.childMenu = GameState.MenuManager.MenuTop;
      }
    }catch(e){
      console.error(e);
    }
  }

}

MenuManager.Init();
