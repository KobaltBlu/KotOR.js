import { GameState } from "@engine/runtime/GameState";

/** Take back the feats picked on the feat step. */
export function clearCharacterFeats(){
  GameState.MenuManager.CharGenFeats?.revertChosenFeats?.();
}

/**
 * Put the abilities back to 8 with 30 points to spend. The skill ranks and
 * feats picked after them go too.
 */
export function clearCharacterAbilities(){
  const manager = GameState.MenuManager;
  const creature = GameState.CharGenManager.selectedCreature;
  if(manager.CharGenAbilities){
    manager.CharGenAbilities.setCreature(creature);
    manager.CharGenAbilities.reset();
  }
  manager.CharGenSkills?.reset?.();
  if(creature?.skills){
    for(const skill of creature.skills){
      if(skill) skill.rank = 0;
    }
  }
  clearCharacterFeats();
  manager.CharGenMain?.updateAttributes?.();
}

/**
 * Cancel on the Quick or Custom character panel: start the character over at
 * the Quick or Custom choice. When there is progress to lose the player
 * confirms first.
 */
export function cancelCharacter(hasProgress: boolean, warningStrRef?: number){
  const manager = GameState.MenuManager;
  const restart = () => {
    clearCharacterAbilities();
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
