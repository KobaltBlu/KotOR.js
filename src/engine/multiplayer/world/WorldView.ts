import type { ReplicaKind, ObjectState } from "@engine/multiplayer/world/ObjectState";
import { emptyObjectState, ReplicaFlag } from "@engine/multiplayer/world/ObjectState";
import { changedFields, copyFields } from "@engine/multiplayer/world/objectStateDelta";
import { WorldRecordWriter } from "@engine/multiplayer/world/WorldRecordWriter";

/** Seconds between updates of an object, by how far it is from the guest's character. */
export const NEAR_INTERVAL = 0.1;
const MIDDLE_INTERVAL = 0.3;
const FAR_INTERVAL = 1;
const NEAR_DISTANCE = 40;
const MIDDLE_DISTANCE = 100;

export interface WorldSource {
  /** Every object a guest may be told about, by id. */
  states: ReadonlyMap<number, ObjectState>;
  /** The object as it would be saved, for a guest who does not have it. */
  template(id: number): Uint8Array | undefined;
}

/** What a guest has been told of a new object: nothing, so all its flags are sent even when none is set. */
const untold = (kind: ReplicaKind): ObjectState => ({ ...emptyObjectState(kind), flags: 0xffff });

interface Known {
  sent: ObjectState;
  due: number;
}

/**
 * What one guest has been told about the area. The link is reliable and
 * ordered, so the last state sent is the state the guest has.
 */
export class WorldView {
  #known = new Map<number, Known>();

  /** `present`: the objects in the snapshot the guest loaded. */
  constructor(present: Iterable<[number, ReplicaKind]>){
    // An empty state differs from a real one everywhere it matters, so the first update carries it all.
    for(const [id, kind] of present) this.#known.set(id, { sent: untold(kind), due: 0 });
  }

  /** What to send now, split into messages. */
  update(source: WorldSource, now: number, viewer: { x: number; y: number }): Uint8Array[] {
    const out = new WorldRecordWriter();
    for(const id of [...this.#known.keys()]){
      if(source.states.has(id)) continue;
      this.#known.delete(id);
      out.remove(id);
    }
    for(const [id, state] of source.states){
      let known = this.#known.get(id);
      if(!known){
        const template = source.template(id);
        if(!template) continue;
        out.create(id, state.kind, template);
        known = { sent: untold(state.kind), due: 0 };
        this.#known.set(id, known);
      }
      // A death is always worth telling at once.
      const died = (state.flags & ReplicaFlag.Dead) !== (known.sent.flags & ReplicaFlag.Dead);
      if(now < known.due && !died) continue;
      const mask = changedFields(known.sent, state);
      if(!mask) continue;
      out.update(id, state, mask);
      copyFields(state, known.sent, mask);
      const distance = Math.hypot(state.x - viewer.x, state.y - viewer.y);
      known.due = now + (distance < NEAR_DISTANCE ? NEAR_INTERVAL : distance < MIDDLE_DISTANCE ? MIDDLE_INTERVAL : FAR_INTERVAL);
    }
    return out.finish();
  }
}
