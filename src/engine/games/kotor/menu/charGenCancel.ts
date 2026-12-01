import { GameState } from "@engine/runtime/GameState";

/**
 * Cancel on the Quick or Custom character panel: start the character over at
 * the Quick or Custom choice. When there is progress to lose and the game has
 * a warning for it, the player confirms first.
 */
export function cancelCharacter(hasProgress: boolean, warningStrRef?: number){
  const manager = GameState.MenuManager;
  const restart = () => {
    GameState.CharGenManager.resetChargenProgress();
    manager.CharGenMain.close();
    manager.CharGenMain.childMenu = manager.CharGenQuickOrCustom;
    manager.CharGenMain.open();
  };
  if(hasProgress && warningStrRef !== undefined){
    manager.InGameConfirm.showConfirmDialog(warningStrRef, restart);
    return;
  }
  restart();
}
