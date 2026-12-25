import { describe, expect, it } from '@jest/globals';
import { emptyObjectState, ReplicaFlag, ReplicaKind } from '@engine/multiplayer/world/ObjectState';
import type { ObjectState } from '@engine/multiplayer/world/ObjectState';
import { readFields } from '@engine/multiplayer/world/objectStateDelta';
import { ByteWriter } from '@engine/multiplayer/wire/ByteWriter';
import { readWorldRecords } from '@engine/multiplayer/world/WorldRecordWriter';
import { WorldView } from '@engine/multiplayer/world/WorldView';

const creature = (values: Partial<ObjectState>): ObjectState => ({ ...emptyObjectState(ReplicaKind.Creature), ...values });

/** A guest that keeps what it is told. */
class Replica {
  states = new Map<number, ObjectState>();
  created: number[] = [];
  updates = 0;
  constructor(ids: number[] = []){
    for(const id of ids) this.states.set(id, emptyObjectState(ReplicaKind.Creature));
  }
  apply(batches: Uint8Array[]){
    for(const batch of batches) readWorldRecords(batch, {
      update: (id, _kind, reader) => { this.updates++; readFields(reader, this.states.get(id)!); },
      create: (id, kind) => { this.created.push(id); this.states.set(id, emptyObjectState(kind)); },
      remove: (id) => { this.states.delete(id); },
    });
  }
}

const VIEWER = { x: 0, y: 0 };
const template = () => new Uint8Array([1]);

describe('WorldView', () => {
  it('brings a guest to the same state as the host', () => {
    const states = new Map([[1, creature({
      x: 1.5, y: -2.25, z: 0.5, facing: 1, hp: 30, maxHp: 40, fp: 5, maxFp: 10, flags: ReplicaFlag.Combat,
      pose: 10001, clip: 'g8a1', clipSerial: 3, clipSpeed: 1.5, overlay: 'tlknorm', overlaySerial: 2, target: 7, faction: 3,
    })]]);
    const guest = new Replica([1]);
    new WorldView([[1, ReplicaKind.Creature]]).update({ states, template }, 0, VIEWER);
    guest.apply(new WorldView([[1, ReplicaKind.Creature]]).update({ states, template }, 0, VIEWER));
    expect(guest.states.get(1)).toEqual(states.get(1));
  });

  it('sends nothing while nothing changes', () => {
    const states = new Map([[1, creature({ x: 5, hp: 10 })]]);
    const view = new WorldView([[1, ReplicaKind.Creature]]);
    expect(view.update({ states, template }, 0, VIEWER)).toHaveLength(1);
    expect(view.update({ states, template }, 10, VIEWER)).toHaveLength(0);
  });

  it('adds up moves too small to send alone', () => {
    const state = creature({ x: 1 });
    const states = new Map([[1, state]]);
    const guest = new Replica([1]);
    const view = new WorldView([[1, ReplicaKind.Creature]]);
    for(let i = 0; i < 50; i++){
      guest.apply(view.update({ states, template }, i, VIEWER));
      expect(Math.abs(guest.states.get(1)!.x - state.x)).toBeLessThanOrEqual(0.011);
      state.x += 0.004;
    }
    expect(guest.updates).toBeLessThan(25);
  });

  it('creates what the guest lacks and removes what is gone', () => {
    const states = new Map([[1, creature({ x: 1 })], [2, creature({ x: 2 })]]);
    const guest = new Replica([1]);
    const view = new WorldView([[1, ReplicaKind.Creature]]);
    guest.apply(view.update({ states, template }, 0, VIEWER));
    expect(guest.created).toEqual([2]);
    states.delete(1);
    guest.apply(view.update({ states, template }, 1, VIEWER));
    expect([...guest.states.keys()]).toEqual([2]);
  });

  it('updates far objects less often, but tells of a death at once', () => {
    const near = creature({ x: 1 });
    const far = creature({ x: 200 });
    const states = new Map([[1, near], [2, far]]);
    const guest = new Replica([1, 2]);
    const view = new WorldView([[1, ReplicaKind.Creature], [2, ReplicaKind.Creature]]);
    guest.apply(view.update({ states, template }, 0, VIEWER));
    near.y = far.y = 5;
    guest.apply(view.update({ states, template }, 0.2, VIEWER));
    expect([guest.states.get(1)!.y, guest.states.get(2)!.y]).toEqual([5, 0]);
    far.flags |= ReplicaFlag.Dead;
    guest.apply(view.update({ states, template }, 0.3, VIEWER));
    expect(guest.states.get(2)!.flags).toBe(ReplicaFlag.Dead);
  });

  it('splits large updates into several messages', () => {
    const states = new Map(Array.from({ length: 20 }, (_, i) => [i + 1, creature({ x: i + 1 })] as const));
    const batches = new WorldView([]).update({ states, template: () => new Uint8Array(20000) }, 0, VIEWER);
    expect(batches.length).toBeGreaterThan(5);
    expect(Math.max(...batches.map((b) => b.length))).toBeLessThan(80000);
    const guest = new Replica();
    guest.apply(batches);
    expect(guest.states.size).toBe(20);
  });

  it('skips records from a later build', () => {
    const later = new ByteWriter().u8(99).block((w) => w.string('new')).u8(3).block((w) => w.u32(1)).finish();
    const guest = new Replica([1]);
    guest.apply([later]);
    expect(guest.states.size).toBe(0);
  });
});
