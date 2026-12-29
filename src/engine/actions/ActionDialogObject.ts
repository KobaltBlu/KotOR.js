import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { GameObjectConstant } from "@core/enums/module/GameObjectConstant";
import { GameState } from "@engine/runtime/GameState";
import { resolveBeginConversationDialog, resolveDialogStartOwner } from "@engine/actions/dialogStart";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { DLGObject } from "@engine/dialog/DLGObject";
import type { Creature } from "@engine/module/creature/Creature";
import { getUseRange, isInUseRange } from "@engine/actions/useRange";
import { Action } from "@engine/actions/Action";
import { isMultiplayerHost } from "@engine/multiplayer/multiplayerRole";

import { isCreature } from "@engine/module/guards/isCreature";
import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import { isGameObject } from "@engine/module/guards/isGameObject";

/**
 * ActionDialogObject class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file ActionDialogObject.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ActionDialogObject extends Action {
  validate_conversation_resref: boolean = false;
  conversation: DLGObject;

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionDialogObject;

    //PARAMS
    // 0 - dword: oTarget (speaker / target object id to converse with)
    // 1 - string: sDialogResRef (conversation dialog resref)
    // 2 - int: bPrivate (private conversation flag)
    // 3 - int: walk up until in use range (cleared once that walk is queued)
    // 4 - int: bIgnoreStartRange (1 = ignore start distance check)
    // 5 - dword: oListener (listener object id; OBJECT_INVALID = use owner)
    // 6 - string: sNameObjectToIgnore1 (dialog non-dependant list item 1)
    // 7 - string: sNameObjectToIgnore2 (dialog non-dependant list item 2)
    // 8 - string: sNameObjectToIgnore3 (dialog non-dependant list item 3)
    // 9 - string: sNameObjectToIgnore4 (dialog non-dependant list item 4)
    // 10 - string: sNameObjectToIgnore5 (dialog non-dependant list item 5)
    // 11 - string: sNameObjectToIgnore6 (dialog non-dependant list item 6)
    // 12 - float: fBarkScreenX (TSL bark screen coordinate X, -1 default)
    // 13 - float: fBarkScreenY (TSL bark screen coordinate Y, -1 default)
    // 14 - int: bUseLeader (TSL: the party leader is the listener;
    //      K1: the party leader is shown while the replies are up)
  }

  /**
   * Nobody talks to or as the dead, to someone who takes no orders, or while
   * the whole party is down. A downed party member is not dead.
   */
  private canConverse(): boolean {
    const party = GameState.PartyManager.party;
    const isGone = (object: GameObject) => {
      if(isCreature(object)) return party.indexOf(object) < 0 && object.isDead();
      if(isPlaceable(object) || isDoor(object)) return !object.plot && object.isDead();
      return false;
    };
    if(isGone(this.owner) || isGone(this.target)) return false;
    if(party.length && party.every((member) => member?.isDead())) return false;
    return this.target.getCommadable();
  }

  /**
   * A click walks up until in use range, once. Whoever cannot get that close
   * (Greeta behind the counter) still talks from within 10 m.
   */
  private needsWalkUp(owner: Creature): boolean {
    if(this.getParameter<number>(3)){
      this.setParameter(3, ActionParameterType.INT, 0);
      return !isInUseRange(owner, this.target, 1);
    }
    return owner.position.distanceTo(this.target.position) > 10;
  }

  /**
   * Both games save only the first six and have room for thirteen when loading;
   * the rest is about the conversation screen and is not kept.
   */
  protected getSavedParameters(){
    return this.parameters.slice(0, 6);
  }

  update(delta: number = 0): ActionStatus {
    this.target = this.getParameter<GameObject>(0);
    const conversation_resref: string = this.getParameter<string>(1) || '';
    const bPrivate = !!this.getParameter<number>(2);
    const ignoreStartRange = this.getParameter<number>(4) || 0;
    const useLeader = !!this.getParameter<number>(14);
    const isTSL = GameState.GameKey == GameEngineType.TSL;
    const listenerParam = this.getParameter<GameObject>(5);
    const listener = (isTSL || !useLeader) && isGameObject(listenerParam) &&
      (listenerParam as any).id !== GameObjectConstant.OBJECT_INVALID
      ? listenerParam
      : this.owner;

    const ignoreNames: string[] = [];
    for(let i = 0; i < 6; i++){
      const name = this.getParameter<string>(6 + i);
      if(typeof name === 'string' && name.trim().length > 0){
        ignoreNames.push(name);
      }
    }
    const barkX = this.getParameter<number>(12);
    const barkY = this.getParameter<number>(13);
    const barkScreenX = typeof barkX === 'number' ? barkX : -1;
    const barkScreenY = typeof barkY === 'number' ? barkY : -1;
    const bUseLeader = useLeader && isTSL;

    if(!this.target){
      if(GameState.Mode != EngineMode.DIALOG) GameState.CutsceneManager.releaseWorldFadeHold();
      return ActionStatus.FAILED;
    }

    // Only resolve an explicit ActionStartConversation resref here.
    // Blank leaves this.conversation unset so OnDialog → BeginConversation uses
    // StartDialog GetDialogResref on the dialog owner (often the last speaker).
    if(!this.validate_conversation_resref){
      this.validate_conversation_resref = true;
      if(conversation_resref){
        this.conversation = DLGObject.FromResRef(conversation_resref);
      }
    }

    // Wait out an active conversation instead of discarding the action.
    // end_m01aa: k_pend_trastk_en AssignCommand(Trask, ActionWait(2) +
    // ActionStartConversation(PC)) often becomes ready while m01aa_c01 still
    // holds DIALOG mode; failing here drops Trask's post-cutscene talk.
    if(GameState.Mode == EngineMode.DIALOG){
      return ActionStatus.IN_PROGRESS;
    }

    if(!this.canConverse()){
      // Nothing will be said, so a fade held for the conversation lifts.
      GameState.CutsceneManager.releaseWorldFadeHold();
      return ActionStatus.FAILED;
    }

    // TSL bUseLeader — force party leader as the conversation listener
    let effectiveListener = listener;
    if(bUseLeader && GameState.PartyManager?.party?.[0]){
      effectiveListener = GameState.PartyManager.party[0];
    }

    if(isCreature(this.owner))
    {
      if(!ignoreStartRange && this.needsWalkUp(this.owner)){
        const use = getUseRange(this.owner, this.target);
        const actionMoveToTarget = new GameState.ActionFactory.ActionMoveToPoint();
        actionMoveToTarget.setParameter(0, ActionParameterType.FLOAT, use.point.x);
        actionMoveToTarget.setParameter(1, ActionParameterType.FLOAT, use.point.y);
        actionMoveToTarget.setParameter(2, ActionParameterType.FLOAT, use.point.z);
        actionMoveToTarget.setParameter(3, ActionParameterType.DWORD, this.owner.area?.id ?? this.target.area?.id ?? 0);
        actionMoveToTarget.setParameter(4, ActionParameterType.DWORD, this.target.id);
        actionMoveToTarget.setParameter(5, ActionParameterType.INT, 1);
        actionMoveToTarget.setParameter(6, ActionParameterType.FLOAT, use.range + 1);
        actionMoveToTarget.setParameter(7, ActionParameterType.INT, 0);
        // Untimed: a walk-up that cannot reach the speaker gives up instead
        // of placing the walker on the speaker's spot.
        actionMoveToTarget.setParameter(8, ActionParameterType.FLOAT, 0);
        this.owner.actionQueue.addFront(actionMoveToTarget);

        return ActionStatus.IN_PROGRESS;
      }

      this.owner.setAnimationState(ModuleCreatureAnimState.IDLE);
      // Zero path + cam-relative locomotion (WASD/stick axes survive mode change otherwise)
      this.owner.clearLocomotionState?.(true);
    }

    this.owner.heardStrings = [];
    this.target.heardStrings = [];

    if(GameState.GameKey == GameEngineType.TSL && isCreature(this.target) && GameState.PartyManager.party.indexOf(this.target) >= 0){
      this.target.rememberDialogFacing();
    }

    // ActionDialogObject fires OnDialog on oObjectToConverseWith (creatures,
    // doors, placeables). Pass only an explicit resref DLG; blank leaves
    // instance.conversation unset so BeginConversation matches StartDialog.
    // If OnDialog runs but does not enter dialog (e.g. GetCommandable failed),
    // fall through to direct start — Deadeye invis speaker depends on this.
    // Bark one-liners endConversation immediately (active=false, Mode stays INGAME),
    // so also watch conversationEpoch for BeginConversation that already barked.
    GameState.CutsceneManager.setDialogNonDependantNames(ignoreNames);
    GameState.CutsceneManager.ignoreBarkRange = !!ignoreStartRange;
    GameState.CutsceneManager.leaderShownForReplies = useLeader && !isTSL;
    if(typeof this.target.onDialog === 'function'){
      const epoch = GameState.CutsceneManager.conversationEpoch;
      // OnDialog starts the conversation without being told whether it is private.
      GameState.CutsceneManager.startsPrivately = bPrivate;
      try{
        this.target.onDialog(this.owner, -1, this.conversation);
      }finally{
        GameState.CutsceneManager.startsPrivately = false;
      }
      if(
        // onDialog may have switched the mode, so don't trust the narrowing from above.
        (GameState.Mode as EngineMode) == EngineMode.DIALOG ||
        GameState.CutsceneManager?.active ||
        GameState.CutsceneManager.conversationEpoch !== epoch
      ){
        return ActionStatus.COMPLETE;
      }
    }

    if(this.isAnsweredPrivately()) return ActionStatus.COMPLETE;

    // No OnDialog script / dialog not started — same ownership/resref rules as BeginConversation.
    const dialogOwner = resolveDialogStartOwner(this.target, this.owner);
    const other = dialogOwner === this.target ? (effectiveListener || this.owner) : this.target;
    const dialog = resolveBeginConversationDialog('', this.conversation, dialogOwner);
    if(!dialog){
      return ActionStatus.FAILED;
    }
    GameState.CutsceneManager.startConversation(dialog, dialogOwner, other, bPrivate, ignoreNames, barkScreenX, barkScreenY);
    return ActionStatus.COMPLETE;
  }

  /** Whether the target is about to start a private conversation instead of the one asked for here. */
  private isAnsweredPrivately(): boolean {
    return isMultiplayerHost() && !!this.target.actionQueue?.some((action) => action instanceof ActionDialogObject && !!action.getParameter<number>(2));
  }

}
