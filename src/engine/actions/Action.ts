import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { GameObjectConstant } from "@core/enums/module/GameObjectConstant";
import { GameState } from "@engine/runtime/GameState";
import { ICombatAction } from "@engine/interface/combat/ICombatAction";
// import { GameObjectManager, PartyManager } from "@engine/managers";
import { type GameObject } from "@engine/module/game-object/GameObject";
// import type { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import { GFFStruct } from "@core/resource/GFFStruct";
import { ActionParameter } from "@engine/actions/ActionParameter";
import { ActionQueue } from "@engine/actions/ActionQueue";
import { ActionParameterSerializer } from "@engine/module/serialization/ActionParameterSerializer";
import { ComputedPath } from "@engine/pathfinding/ComputedPath";
import {
  CreatureLocoState,
  setCreatureLocoState,
} from "@engine/pathfinding/creatureLoco";
import { isCreature } from "@engine/module/guards/isCreature";
import { isGameObject } from "@engine/module/guards/isGameObject";
import { openBag, stoodInFor } from "@engine/multiplayer/bags/guestBags";
import { privateSpeaker } from "@engine/multiplayer/private-talks/privateTalk";

/**
 * Base class for all game actions in the engine.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @remarks
 * Actions represent discrete behaviors that game objects can perform. They are managed
 * by the ActionQueue system and can be chained together to create complex behaviors.
 * Each action type extends this base class and implements its own update logic.
 * 
 * @file Action.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class Action {
  
  /** Reference to the ActionQueue class */
  static ActionQueue: typeof ActionQueue = ActionQueue;

  /** The type identifier for this action */
  type: ActionType;

  /** Group identifier for related actions */
  groupId: number = ActionQueue.AUTO_INCREMENT_GROUP_ID;

  /** The guest's bag in use when this was asked for, which its items go to and come from. */
  readonly bag = openBag();

  /** The guest's bag that counted as the host's character's when this was asked for. */
  readonly stoodInFor = stoodInFor();

  /** The player whose private talk this was asked for in. */
  readonly privateSpeaker = privateSpeaker();

  /** The object performing the action */
  owner: GameObject;

  /** The target of the action, if any */
  target: GameObject;

  /** Array of parameters controlling the action's behavior */
  parameters: ActionParameter[];

  /** Pathfinding data for movement-based actions */
  path: any;

  /** Unused — no surround/openSpot attack slot picker. */
  openSpot: any;

  /** Whether this action can be cleared from the queue */
  clearable: boolean = true;

  /** Associated combat action data */
  combatAction: ICombatAction;

  /** The queue this action belongs to */
  queue: ActionQueue;

  /** Whether this action was initiated by user input */
  isUserAction: boolean = false;

  /**
   * Used to store a reference for a computed path
   */
  computedPath: ComputedPath;

  /**
   * Creates a new action instance.
   * 
   * @param actionId - Unique identifier for this action
   * @param groupId - Identifier for grouping related actions
   */
  constructor(actionId: number = -1, groupId: number = -1) {
    this.type = ActionType.ActionInvalid;
    this.groupId = groupId == -1 ? ActionQueue.AUTO_INCREMENT_GROUP_ID : groupId;
    this.owner = undefined;
    this.target = undefined;
    this.parameters = [];
    this.path = undefined;
    this.openSpot = undefined;
  }

  /**
   * Updates the action state.
   * 
   * @param delta - Time elapsed since last update in seconds
   * @returns Current status of the action
   * @virtual
   */
  update(delta: number = 0): ActionStatus {
    return ActionStatus.FAILED;
  }

  /**
   * The destructor for this action
   */
  dispose(){
    // Movement actions leave walk / locomotionScale / moveDirOverride sticky otherwise
    if(
      this.type === ActionType.ActionMoveToPoint ||
      this.type === ActionType.ActionFollowLeader ||
      this.type === ActionType.ActionForceFollowObject ||
      this.type === ActionType.ActionDrive
    ){
      // Path sticky only — do not zero cam-relative playerControl (WASD re-asserts each frame)
      if(isCreature(this.owner)) {
        this.owner.clearLocomotionState(false);
        // ResetAtEndOfPath → field438 = 1 (paused)
        setCreatureLocoState(this.owner, CreatureLocoState.Paused);
        const computedPath = this.owner.getComputedPath();
        if(!!computedPath && computedPath === this.computedPath){
          this.owner.setComputedPath(undefined);
        }
        // A half-finished plot belongs to this move; the next one starts fresh.
        this.owner.area?.path?.clearOwnerPlanState?.(this.owner.id);
      }
    }
  }

  /**
   * Sets the owner of this action.
   * 
   * @param owner - The object that will perform this action
   */
  setOwner(owner: GameObject) {
    this.owner = owner;
  }

  /**
   * Gets the owner of this action.
   * 
   * @returns The object performing this action
   */
  getOwner() {
    return this.owner;
  }

  /**
   * Sets the target of this action.
   * 
   * @param target - The object this action is targeting
   */
  setTarget(target: GameObject) {
    this.target = target;
  }

  /**
   * Gets the target of this action.
   * 
   * @returns The target of this action
   */
  getTarget() {
    return this.target;
  }

  setComputedPath(path: ComputedPath){
    this.computedPath = path;
    this.owner.setComputedPath(path);
  }

  /**
   * Sets multiple parameters for this action from GFF structs.
   * 
   * @param params - Array of GFF structs containing parameter data
   * @param count - Number of parameters to set
   */
  setParameters(params: GFFStruct[] = [], count = 0) {
    if (count) {
      if (Array.isArray(params)) {
        for (let i = 0; i < count; i++) {
          this.parameters[i] = ActionParameter.FromStruct(params[i]);
        }
      }
    }
  }

  /** The parameters a save keeps. */
  protected getSavedParameters(): ActionParameter[] {
    return this.parameters;
  }

  /**
   * Serialize this action to a GFF ActionList child struct.
   */
  toStruct(): GFFStruct {
    const struct = new GFFStruct(0);
    struct.addField(new GFFField(GFFDataType.DWORD, 'ActionId', this.type));
    struct.addField(new GFFField(GFFDataType.WORD, 'GroupActionId', this.groupId));

    // NumParams must match list length (LoadActionQueue loops NumParams)
    const savedParams = Array.from(this.getSavedParameters());
    while(savedParams.length && !savedParams[savedParams.length - 1]) savedParams.pop();
    struct.addField(new GFFField(GFFDataType.WORD, 'NumParams', savedParams.length));

    const params = struct.addField(new GFFField(GFFDataType.LIST, 'Paramaters'));
    for(const param of savedParams){
      params.addChildStruct(param ? param.toStruct() : ActionParameterSerializer.writeEmpty());
    }

    return struct;
  }

  /**
   * Gets the value of a parameter at the specified index.
   * 
   * @param index - Index of the parameter to retrieve
   * @returns The parameter value, converted to appropriate type
   */
  getParameter<T>(index = 0): T {
    let param = this.parameters[index];
    if (!param) { return; }
    switch (param.type) {
      case ActionParameterType.DWORD:
        // Client/action resolve — include party (removed from area.creatures).
        return (
          GameState.GameObjectManager.GetClientObjectById?.(param.value as number) ||
          GameState.GameObjectManager.GetObjectById(param.value as number)
        ) as T;
      case ActionParameterType.SCRIPT_SITUATION:
        return param.scriptInstance as T;
      default:
        return param.value as T;
    }
  }

  /**
   * Sets a parameter value at the specified index.
   * 
   * @param index - Index of the parameter to set
   * @param type - Type of the parameter from ActionParameterType
   * @param value - Value to set
   * @returns The converted parameter value
   * @throws Error if parameter type is invalid
   */
  setParameter<T>(index = 0, type = 0, value: any = 0): T {
    let param = this.parameters[index];

    if (typeof param == 'undefined') {
      param = this.parameters[index] = new ActionParameter(type);
    }

    switch (param.type) {
      case ActionParameterType.INT:
        param.value = !isNaN((value | 0)) ? (value | 0) : 0;
        break;
      case ActionParameterType.FLOAT:
        // A number is itself; anything else is read as text.
        if (typeof value === 'number') param.value = isNaN(value) ? 0 : value + 0;
        else param.value = !isNaN(parseFloat(value)) ? parseFloat(value) : 0;
        break;
      case ActionParameterType.DWORD:
        if (isGameObject(value)) {
          param.value = value.id ? value.id : GameObjectConstant.OBJECT_INVALID;
        } else {
          param.value = !isNaN(parseInt(value)) ? parseInt(value) : 0;
        }
        break;
      case ActionParameterType.STRING:
        param.value = value.toString();
        break;
      case ActionParameterType.SCRIPT_SITUATION:
        if (value instanceof GameState.NWScript.NWScriptInstance)
          param.scriptInstance = value;
        break;
      default:
        throw 'setParameter: Invalid type: (' + type + ')';
    }
    return param.value as T;
  }
}
