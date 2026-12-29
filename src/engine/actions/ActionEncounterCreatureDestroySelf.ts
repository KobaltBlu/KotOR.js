import { Action } from "@engine/actions/Action";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { GameState } from "@engine/runtime/GameState";
import { isCreature } from "@engine/module/guards/isCreature";

/**
 * ActionEncounterCreatureDestroySelf class.
 * encounter destroy-self:
 * unregisters from encounter, clears commandable, schedules destroy 5 s later in game time.
 *
 * @file ActionEncounterCreatureDestroySelf.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ActionEncounterCreatureDestroySelf extends Action {

  private static DESTROY_DELAY_SECONDS = 5;

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionEncounterCreatureDestroySelf;

    //PARAMS
    // none
  }

  update(delta: number = 0): ActionStatus {
    if(!isCreature(this.owner)){
      return ActionStatus.ERROR;
    }

    if(this.owner.isDead() || this.owner.getDeadTemp()){
      return ActionStatus.ERROR;
    }

    // : unlink from encounter active list, then mark encounter-unlinked
    this.owner.unlinkFromEncounter(true);

    // clears commandable and queues the destroy
    this.owner.setCommandable(false);

    // On the game clock, so a paused game doesn't lose the creature early.
    const when = GameState.module.timeManager.getFutureTimeFromSeconds(ActionEncounterCreatureDestroySelf.DESTROY_DELAY_SECONDS);
    const event = new GameState.GameEventFactory.EventDestroyObject();
    event.setObject(this.owner);
    event.setDay(when.pauseDay);
    event.setTime(when.pauseTime);
    GameState.module.addEvent(event);

    return ActionStatus.COMPLETE;
  }

}
