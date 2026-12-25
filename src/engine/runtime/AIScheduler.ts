import { AILevel } from "@core/enums/module/AILevel";
import { ActionType } from "@core/enums/actions/ActionType";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { GameState } from "@engine/runtime/GameState";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { GameEvent } from "@engine/events/GameEvent";
import type { Creature } from "@engine/module/creature/Creature";
import { isAreaOfEffect } from "@engine/module/guards/isAreaOfEffect";
import { isCreature } from "@engine/module/guards/isCreature";
import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import { isTrigger } from "@engine/module/guards/isTrigger";
import {
  isForcePushLocoActive,
  isPartyFollowLocoActive,
} from "@engine/pathfinding/creatureLoco";
import { advanceMovementFrame } from "@engine/movement/creatureMovementState";
import { resetPathPlanBudget } from "@engine/pathfinding/pathPlanBudget";

/** Per-frame AI budget (microseconds). */
const AI_BUDGET_US = 10000;
/** Fraction of remaining budget each non-zero level may consume. */
const AI_LEVEL_BUDGET_FRACTION = 0.6;
/** Warn when a single aiUpdate exceeds this (microseconds). */
const AI_OVERFLOW_US = 75000;
/** Objects other than creatures that may run between clock reads. */
const AI_UNTIMED_OBJECTS = 8;

/**
 * Priority AI scheduler for Module.tick — budgeted `aiUpdate`, every-frame
 * locomotion, and delayed-event drain between object updates.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file AIScheduler.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class AIScheduler {

  /** Object lists per AILevel 0..4 (append order via addObject). */
  lists: GameObject[][] = [[], [], [], [], []];
  /** Persistent round-robin cursor per list. */
  listIndex: number[] = [0, 0, 0, 0, 0];
  /** Frame delta passed into update (seconds). */
  frameDelta: number = 0;
  /** Number of the current level pass; each object keeps the last that reached it. */
  private static levelPass = 0;
  /** Number of the current frame; each object keeps the last its aiUpdate ran in, at any level. */
  private static framePass = 0;

  reset(){
    this.lists = [[], [], [], [], []];
    this.listIndex = [0, 0, 0, 0, 0];
    this.frameDelta = 0;
  }

  /**
   * Register at a level (default VERY_LOW).
   * Removes from the previous list if already registered.
   */
  addObject(object: GameObject, level: AILevel = AILevel.VERY_LOW): boolean {
    if(!object) return false;
    if(level < AILevel.VERY_LOW || level > AILevel.VERY_HIGH) return false;

    if(object.aiLevel !== AILevel.INVALID){
      this.removeObject(object);
    }

    const list = this.lists[level];
    if(list.indexOf(object) < 0){
      list.push(object);
    }
    object.aiLevel = level;
    return true;
  }

  removeObject(object: GameObject): boolean {
    if(!object || object.aiLevel === AILevel.INVALID) return false;
    const level = object.aiLevel;
    if(level < AILevel.VERY_LOW || level > AILevel.VERY_HIGH){
      object.aiLevel = AILevel.INVALID;
      return false;
    }
    const list = this.lists[level];
    const idx = list.indexOf(object);
    if(idx >= 0){
      list.splice(idx, 1);
      // Keep round-robin index valid after removal
      // The cursor holds the last object run; removing it or anything
      // before it shifts the rest down, so step back to keep the next
      // advance on the object that would have run next.
      if(this.listIndex[level] >= idx){
        this.listIndex[level]--;
      }
      if(this.listIndex[level] >= list.length){
        this.listIndex[level] = list.length - 1;
      }
    }
    object.aiLevel = AILevel.INVALID;
    return true;
  }

  /** No-op if already at that level. */
  setAILevel(object: GameObject, level: AILevel): boolean {
    if(!object) return false;
    if(object.aiLevel === level) return true;
    if(level < AILevel.VERY_LOW || level > AILevel.VERY_HIGH) return false;
    return this.addObject(object, level);
  }

  /**
   * Promote eligible area objects from VERY_LOW → LOW when players occupy the area.
   */
  increaseAILevelPriority(objects: GameObject[]){
    for(let i = 0; i < objects.length; i++){
      const obj = objects[i];
      if(!obj || obj.aiLevel !== AILevel.VERY_LOW) continue;
      if(this.shouldPromoteOnAreaEntry(obj)){
        this.setAILevel(obj, AILevel.LOW);
      }
    }
  }

  /** Demote level-1 creatures to VERY_LOW when area empties. */
  decreaseAILevelPriority(objects: GameObject[]){
    for(let i = 0; i < objects.length; i++){
      const obj = objects[i];
      if(!obj) continue;
      if(
        isCreature(obj) &&
        obj.aiLevel === AILevel.LOW
      ){
        this.setAILevel(obj, AILevel.VERY_LOW);
      }
    }
  }

  /** Creatures, AoEs, triggers, transition doors, non-static placeables. */
  shouldPromoteOnAreaEntry(obj: GameObject): boolean {
    if(isCreature(obj)) return true;
    if(isAreaOfEffect(obj)) return true;
    if(isTrigger(obj)) return true;
    if(isDoor(obj)){
      const door = obj as any;
      return !!(door.getLinkedToModule?.() || door.linkedToModule);
    }
    if(isPlaceable(obj)){
      return !(obj as any).static;
    }
    return false;
  }

  /**
   * Iterates AI levels 4→0 with a 10ms budget; per list runs creature loco, drains
   * due events, then round-robins aiUpdate until budget or wrap.
   */
  update(delta: number = 0){
    this.frameDelta = delta;
    advanceMovementFrame();
    resetPathPlanBudget();
    const module = GameState.module;
    if(!module?.readyToProcessEvents) return;
    module.area?.frameLosCache?.clear();
    module.area?.frameWalkCandidateCache?.clear();

    let remainingUs = AI_BUDGET_US;
    const frameStart = performance.now();
    const framePass = ++AIScheduler.framePass;

    for(let level = AILevel.VERY_HIGH; level >= AILevel.VERY_LOW; level--){
      const list = this.lists[level];
      if(!list.length) continue;

      // Level 0 gets the remainder; levels 1–4 take up to 60% of remaining.
      let levelBudgetUs: number;
      if(level === AILevel.VERY_LOW){
        levelBudgetUs = remainingUs;
      }else{
        levelBudgetUs = remainingUs * AI_LEVEL_BUDGET_FRACTION;
      }

      // (a) Creature loco pass — every moving creature, every frame (not budgeted).
      this.creatureLocoPass(list, delta);

      // (b) Round-robin AIUpdate with event drain + budget. The budget only
      // covers aiUpdate time; at least one object always runs so a slow loco
      // pass or an over-budget level can never stall a whole level (stalled
      // action queues freeze scripted waits and cutscenes).
      const levelStart = performance.now();
      // Objects can leave or join this list during the pass (combat moves a
      // creature to another level at the end of its aiUpdate), so a wrap is
      // any object already run this pass, not just the first one.
      const levelPass = ++AIScheduler.levelPass;
      let wrapped = false;
      let budgetExhausted = false;
      let ranThisLevel = 0;
      // One clock read per creature, or per few of the rest (doors, placeables,
      // triggers do next to nothing): the end of one aiUpdate is the start of the
      // next unless events ran in between (the clock is slow to read in some browsers).
      let now = levelStart;
      let untimed = 0;

      while(!budgetExhausted && !wrapped){
        if(this.drainDueEvents()){ now = performance.now(); untimed = 0; }

        const elapsedUs = (now - levelStart) * 1000;
        if(ranThisLevel > 0 && elapsedUs >= levelBudgetUs){
          budgetExhausted = true;
          break;
        }

        const obj = this.nextObject(level);
        if(!obj){
          wrapped = true;
          break;
        }

        if(obj._aiLevelPass === levelPass){
          wrapped = true;
          break;
        }
        obj._aiLevelPass = levelPass;
        // Ran at a higher level before moving down to this one.
        if(obj._aiFramePass === framePass) continue;
        obj._aiFramePass = framePass;

        ranThisLevel++;
        const aiStart = now;
        try{
          const aiDelta = this.computeObjectAIDelta(obj, delta);
          obj.aiUpdate(aiDelta);
        }catch(e){
          console.error('AIScheduler.aiUpdate', obj, e);
        }
        if(++untimed < AI_UNTIMED_OBJECTS && !isCreature(obj)) continue;
        untimed = 0;
        now = performance.now();
        const aiElapsedUs = (now - aiStart) * 1000;
        if(aiElapsedUs > AI_OVERFLOW_US){
          console.warn(
            `AIScheduler: AIUpdate overflow ${aiElapsedUs.toFixed(0)}us > ${AI_OVERFLOW_US}us`,
            obj?.tag ?? obj?.id
          );
        }
      }

      const levelElapsedUs = (now - levelStart) * 1000;
      remainingUs = Math.max(0, remainingUs - levelElapsedUs);
    }

    void frameStart; // reserved for future profiling
  }

  /**
   * Run TimeStop-exclusion aiUpdates while the game is paused.
   */
  updatePaused(delta: number = 0){
    this.frameDelta = delta;
    if(!GameState.module?.readyToProcessEvents) return;
    if(!GameState.timeStopActive || !GameState.timeStopExclusions?.size) return;

    for(let level = AILevel.VERY_HIGH; level >= AILevel.VERY_LOW; level--){
      const list = this.lists[level];
      for(let i = 0; i < list.length; i++){
        const obj = list[i];
        if(!obj || !GameState.timeStopExclusions.has(obj.id)) continue;
        try{
          const aiDelta = this.computeObjectAIDelta(obj, delta);
          obj.aiUpdate(aiDelta);
        }catch(e){
          console.error('AIScheduler.aiUpdatePaused', obj, e);
        }
      }
    }
  }

  /** Advance round-robin cursor and return the next object (or undefined if empty). */
  private nextObject(level: AILevel): GameObject | undefined {
    const list = this.lists[level];
    if(!list.length) return undefined;
    let idx = this.listIndex[level] + 1;
    if(idx >= list.length) idx = 0;
    this.listIndex[level] = idx;
    return list[idx];
  }

  /**
   * Accumulated world delta for an object that may have skipped frames.
   * Falls back to frame delta on first update.
   */
  private computeObjectAIDelta(obj: GameObject, frameDelta: number): number {
    const nowMs = this.getWorldTimeMs();
    let delta = frameDelta;
    if(obj._lastAIUpdateWorldMs > 0 && nowMs >= obj._lastAIUpdateWorldMs){
      delta = (nowMs - obj._lastAIUpdateWorldMs) / 1000;
    }
    obj._lastAIUpdateWorldMs = nowMs;
    // Clamp absurd spikes (e.g. after pause / load)
    if(delta > 1) delta = 1;
    if(delta < 0) delta = frameDelta;
    return delta;
  }

  private getWorldTimeMs(): number {
    const tm = GameState.module?.timeManager;
    if(!tm) return performance.now();
    // pauseTime is the in-module millisecond clock used by event scheduling
    return (tm.pauseDay ?? 0) * 86400000 + (tm.pauseTime ?? 0);
  }

  /**
   * Drain all due module events.
   * Called before each aiUpdate so AssignCommand side-effects land first.
   * True when any event was due (and so time may have passed).
   */
  drainDueEvents(): boolean {
    const module = GameState.module;
    if(!module?.eventQueue?.length) return false;
    const tm = module.timeManager;
    if(!tm) return false;

    // Due events run oldest first, so commands assigned one after another
    // reach their subject's queue in the order the script gave them. Events
    // added while these run wait for the next drain.
    const queue = module.eventQueue;
    let due: GameEvent[] | null = null;
    for(let i = 0; i < queue.length;){
      const event = queue[i];
      if(event && tm.getMilisecondsElapsed(event.day, event.time) >= 0){
        (due ??= []).push(event);
        queue.splice(i, 1);
      }else{
        i++;
      }
    }
    if(!due) return false;
    for(let i = 0; i < due.length; i++){
      if(GameState.module !== module){ break; }
      // An event whose object has since been removed is dropped unrun.
      if(due[i].isObjectRemoved()){ continue; }
      try{
        due[i].execute();
      }catch(e){
        console.error('AIScheduler.drainDueEvents', e);
      }
    }
    return true;
  }

  /**
   * Every-frame locomotion pass for movers in the list.
   * Head action MoveToPoint / FollowLeader / ForceFollow / Drive,
   * or creature currently in a locomotion animation.
   */
  private creatureLocoPass(list: GameObject[], delta: number){
    for(let i = 0; i < list.length; i++){
      const obj = list[i];
      if(!obj || !isCreature(obj)) continue;
      const creature = obj as Creature;
      if(creature.destroyed || creature.willDestroy) continue;
      if(!this.creatureNeedsLoco(creature)) continue;
      try{
        creature.creatureLocoUpdate(delta);
      }catch(e){
        console.error('AIScheduler.creatureLoco', creature, e);
      }
    }
  }

  private creatureNeedsLoco(creature: Creature): boolean {
    // Force Push creature loco even while debilitated.
    if(isForcePushLocoActive(creature)){
      return true;
    }
    // FollowLeader loco mode (field438 == 3)
    if(isPartyFollowLocoActive(creature)){
      return true;
    }
    const action = creature.actionQueue?.[0] ?? creature.action;
    const type = action?.type;
    if(
      type === ActionType.ActionMoveToPoint ||
      type === ActionType.ActionFollowLeader ||
      type === ActionType.ActionForceFollowObject ||
      type === ActionType.ActionDrive
    ){
      return true;
    }
    // Animation-only creature loco can skip idle movers.
    if(!creature.forceVector || creature.forceVector.lengthSq() <= 0.000001){
      return false;
    }
    const anim = creature.animationState?.index;
    if(
      anim === ModuleCreatureAnimState.WALKING ||
      anim === ModuleCreatureAnimState.WALKING_BACK ||
      anim === ModuleCreatureAnimState.RUNNING
    ){
      return true;
    }
    return false;
  }

}
