import { Vector3 } from "@math";
import { ScriptHook } from '@core/enums';
import { getSpeakStringNotifyPlan, listenerHearsSpeaker, SILENT_TALK_EARSHOT } from '@engine/combat/speakStringBroadcast';
import { PerceptionMask } from '@engine/enums/engine/PerceptionMask';
import { TalkVolume } from '@engine/enums/engine';
import type { Creature } from '@engine/module/creature/Creature';
import type { GameObject } from '@engine/module/game-object/GameObject';
import { isTooFarToHelp } from '@engine/multiplayer/hero/callsForHelp';
import { isCreature } from '@engine/module/guards/isCreature';
import type { NWScriptInstance } from '@engine/nwscript/NWScriptInstance';
import { hasVisualLos } from '@engine/pathfinding/visualLos';
import { isStaticWalkClearDetailed } from '@engine/pathfinding/staticWalkBlockers';
import {
  getDefaultRuntimeContext,
  type GameObjectRuntimeContext,
} from '@engine/runtime/context';

/** ranges.2da rows that replace a creature's own perception range. */
const PerceptionRow = { DEFAULT: 11, PLAYER: 12, COMBAT: 18 } as const;

export class GameObjectPerceptionService {
  private readonly tmpPositionA = new Vector3();
  private readonly tmpPositionB = new Vector3();

  constructor(
    private readonly host: GameObject,
    private readonly runtime: GameObjectRuntimeContext = getDefaultRuntimeContext(),
  ) {}

  /**
   * The ranges.2da row in use: whoever leads the party looks as far as the
   * player does, companions use the default, and anyone else in a fight looks
   * further than usual.
   */
  private getPerceptionRange(){
    const own = this.host.perceptionRange;
    if(!isCreature(this.host)) return own;
    const ranges = this.runtime.getSWRuleSet?.()?.ranges;
    if(this.host === this.runtime.getCurrentPlayer?.()) return ranges?.[PerceptionRow.PLAYER] ?? own;
    if(this.host.combatData?.combatState) return ranges?.[PerceptionRow.COMBAT] ?? own;
    if(this.host.isPartyMember?.()) return ranges?.[PerceptionRow.DEFAULT] ?? own;
    return own;
  }

  getPerceptionRangePrimary(){
    return this.getPerceptionRange()?.primaryRange ?? 1;
  }

  getPerceptionRangeSecondary(){
    return this.getPerceptionRange()?.secondaryRange ?? 1;
  }

  /**
   * Initialize the perception list.
   * SaveCreature writes every non-null
   * verbatim (including stale / OBJECT_INVALID ids). Resolve object refs when
   * possible, but never prune unresolved nodes — they must round-trip on save.
   */
  initPerceptionList(){
    let length = this.host.perceptionList.length;
    while(length--){
      let perceptionObject = this.host.perceptionList[length];
      if(perceptionObject){
        if(typeof perceptionObject.object == 'undefined' && perceptionObject.objectId){
          const resolved = this.runtime.getById(perceptionObject.objectId);
          if(resolved){
            perceptionObject.object = resolved;
          }
          // else leave object undefined; keep objectId/data for save round-trip
        }
      }
    }
  }

  notifyPerceptionHeardObject(object: GameObject, heard = false){
    if(!object) return;

    let triggerOnNotice = false;
    let exists = this.host.perceptionList.filter( (o) => o.object == object );
    if(exists.length){
      let existingObject = exists[0];
      const wasHeard = !!(existingObject.data & PerceptionMask.HEARD);
      triggerOnNotice = (wasHeard != heard);
      if(heard){
        existingObject.data |= PerceptionMask.HEARD;
      }else{
        existingObject.data &= ~PerceptionMask.HEARD;
      }
    }else{
      if(heard){
        let newObject = {
          object: object,
          objectId: object.id,
          data: PerceptionMask.HEARD
        };
        this.host.perceptionList.push(newObject);
        triggerOnNotice = true;
      }
    }

    let onNotice: NWScriptInstance;
    if(isCreature(this.host)){
      onNotice = this.host.scripts[ScriptHook.CreatureOnNotice];
    }

    if(triggerOnNotice){
      this.host.lastPerceived = {
        object: object,
        objectId: object.id,
        data: heard ? PerceptionMask.HEARD : PerceptionMask.INAUDIBLE
      };
    }

    if(triggerOnNotice && onNotice){
      // sets discrete event flags (0x904 Heard / 0x90c Inaudible) — not cumulative list bits
      onNotice.lastPerceived = this.host.lastPerceived;
      onNotice.run(this.host);
      return true;
    }
  }

  notifyPerceptionSeenObject(object: GameObject, seen = false){
    if(!object) return;

    let triggerOnNotice = false;
    let exists = this.host.perceptionList.filter( (o) => o.object == object );
    if(exists.length){
      let existingObject = exists[0];
      const wasSeen = !!(existingObject.data & PerceptionMask.SEEN);
      triggerOnNotice = (wasSeen != seen);
      if(seen){
        existingObject.data |= PerceptionMask.SEEN;
      }else{
        existingObject.data &= ~PerceptionMask.SEEN;
      }
    }else{
      if(seen){
        let newObject = {
          object: object,
          objectId: object.id,
          data: PerceptionMask.SEEN
        };
        this.host.perceptionList.push(newObject);
        triggerOnNotice = true;
      }
    }

    let onNotice: NWScriptInstance;
    if(isCreature(this.host)){
      onNotice = this.host.scripts[ScriptHook.CreatureOnNotice];
    }

    if(triggerOnNotice){
      this.host.lastPerceived = {
        object: object,
        objectId: object.id,
        data: seen ? PerceptionMask.SEEN : PerceptionMask.INVISIBLE
      };
    }

    if(triggerOnNotice && onNotice){
      // sets discrete event flags (0x908 Seen / 0x910 Vanished)
      onNotice.lastPerceived = this.host.lastPerceived;
      onNotice.run(this.host);
      return true;
    }
  }

  speakString(str: string, volume: TalkVolume){
    const plan = getSpeakStringNotifyPlan(volume);
    const speaker = this.host;
    const notified = new Set<GameObject>([speaker]);

    const tell = (listener: GameObject, inParty: boolean) => {
      if(!listener || notified.has(listener)) return;
      notified.add(listener);
      if(!listener.isListening || listener.isDead?.()) return;
      const distance = speaker.position.distanceTo(listener.position);
      if(distance > plan.range) return;
      // Creatures must already hear one another; companions always do. A thing
      // that speaks is heard within the creature's hearing range, and a thing
      // that listens hears anyone in range.
      if(isCreature(listener) && isCreature(speaker)){
        const needsSight = plan.needsSight && distance >= SILENT_TALK_EARSHOT;
        const companions = inParty && speaker.isPartyMember();
        if(!companions && !listenerHearsSpeaker(listener, speaker, needsSight)) return;
      }else if(isCreature(listener) && distance > listener.getPerceptionRangeSecondary()){
        return;
      }
      // Keep the original case: what a pattern captures is cut from this text.
      listener.heardStrings.push({ speaker, string: str, volume });
    };

    if(plan.notifyParty){
      for(const member of this.runtime.getParty?.() ?? []) if(!isTooFarToHelp(member, this.host)) tell(member, true);
    }
    if(plan.notifyArea && speaker.area){
      const { creatures = [], placeables = [], doors = [] } = speaker.area;
      for(const creature of creatures) tell(creature, false);
      for(const placeable of placeables) tell(placeable, false);
      for(const door of doors) tell(door, false);
    }
  }

  setListening(bListenting = false){
    this.host.isListening = bListenting ? true : false;
  }

  /**
   * Set the listening pattern (SetListenExpression).
   * Re-parses in place when the pattern number already exists.
   */
  setListeningPattern(sString = '', iNum = 0){
    const number = iNum | 0;
    const pattern = typeof sString === 'string' ? sString : '';
    for(let i = 0; i < this.host.listeningPatterns.length; i++){
      if(this.host.listeningPatterns[i].number === number){
        this.host.listeningPatterns[i].pattern = pattern;
        return;
      }
    }
    this.host.listeningPatterns.push({ pattern, number });
  }

  /** Clear matched substrings (ClearMatchedExpressionStrings). */
  clearMatchedSubstrings(){
    this.host.matchedSubstrings = [];
  }

  /** Store listen-match captures for GetMatchedSubstring (EventHandler case 7). */
  setMatchedSubstrings(substrings: string[]){
    this.host.matchedSubstrings = substrings ? substrings.slice() : [];
  }

  getIsListening(){
    return this.host.isListening ? true : false;
  }

  /**
   * Check if the object has line of sight to another object.
   * visual LOS / hasVisualLos (combat / GetIsInUseRange) uses eye
   * height ~1.5 and does not clamp to perception range — pass
   * ignorePerceptionRange for those. GetIsInUseRange rays to the GetUseRange
   * point (doors/placeables), not object origin.
   */
  hasLineOfSight(
    oTarget: GameObject,
    max_distance = 30,
    opts?: {
      ignorePerceptionRange?: boolean;
      eyeHeight?: number;
      /** visual LOS / hasVisualLos excludes source + target object ids from hits. */
      ignoreObject?: GameObject;
      /** End point override (GetIsInUseRange → nearest action point). */
      toPosition?: Vector3;
      /**
       * Skip room walkmesh face tests. Use-range visual LOS / hasVisualLos is
       * static walk blockers (detailed), not a full walkable-face raycast — room meshes
       * false-block short door/placeable interactions.
       */
      skipRoomWalkmesh?: boolean;
      /** Placeables in between do not block the view. */
      seePastPlaceables?: boolean;
      /** Glass and other see-through walls block too. */
      everySurface?: boolean;
    }
  ){
    if(!this.host.spawned || !this.runtime.isReadyToProcessEvents())
      return false;

    if(!oTarget){
      return false;
    }

    const eyeHeight = typeof opts?.eyeHeight === 'number' ? opts.eyeHeight : 1;
    const ignoreObject = opts?.ignoreObject ?? oTarget;
    this.tmpPositionA.copy(this.host.position);
    if(opts?.toPosition){
      this.tmpPositionB.copy(opts.toPosition);
    }else{
      this.tmpPositionB.copy(oTarget.position);
    }
    // Distance check uses eye-adjusted endpoints for range only
    const distance = Math.hypot(
      this.tmpPositionB.x - this.tmpPositionA.x,
      this.tmpPositionB.y - this.tmpPositionA.y,
      (this.tmpPositionB.z + eyeHeight) - (this.tmpPositionA.z + eyeHeight)
    );
    if(distance < 0.05){
      return true;
    }

    if(!opts?.ignorePerceptionRange && this.host.perceptionRange){
      const primaryRange = this.getPerceptionRangePrimary();
      if(distance > primaryRange){
        return false;
      }
      max_distance = primaryRange;
    }else{
      if(distance > max_distance){
        return false;
      }
    }

    if(!this.host.area){
      return false;
    }

    if(opts?.skipRoomWalkmesh){
      // Use-range: Detailed-only (personal_space 0.001), no AABB LOS
      const ignoreIds = [this.host.id, ignoreObject?.id].filter((id) => id != null) as number[];
      if(isCreature(this.host)){
        const ignoreDoor = ((this.host as unknown) as Creature).pathFindIgnoreObjectId | 0;
        if(ignoreDoor) ignoreIds.push(ignoreDoor);
      }
      const a = this.tmpPositionA.clone();
      const b = this.tmpPositionB.clone();
      a.z += eyeHeight;
      b.z += eyeHeight;
      // Only collision faces that reach the line's height can block it, so a
      // low crate beside a locker's use point does not hide the locker.
      return isStaticWalkClearDetailed(this.host.area, a, b, {
        personalSpace: 0.001,
        ignoreObjectIds: ignoreIds,
        skipMesh: true,
        zBand: { min: Math.min(a.z, b.z), max: Math.max(a.z, b.z) },
      }).clear;
    }

    return hasVisualLos(this.host.area, this.tmpPositionA, this.tmpPositionB, {
      eyeHeight,
      ignoreSource: this.host,
      ignoreObject,
      seePastPlaceables: opts?.seePastPlaceables,
      everySurface: opts?.everySurface,
    });
  }
}
