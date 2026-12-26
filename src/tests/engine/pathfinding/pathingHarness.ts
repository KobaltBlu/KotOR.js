/**
 * A flat floor with walls and round creatures for the party follow tests.
 * Only the geometry is made up here; the trail and the follow order are real.
 *
 * @file pathingHarness.ts
 */
import { jest } from "@jest/globals";
import { Vector3 } from "@math";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import type { Area } from "@engine/module/area/Area";
import type { Creature } from "@engine/module/creature/Creature";

export const DT = 1 / 30;
/** Room each creature needs. */
export const SPACE = 0.4;

export type Wall = { minX: number; maxX: number; minY: number; maxY: number; id?: number };
export type TestArea = Area & { walls: Wall[]; creatures: Creature[] };

export function makeArea(walls: Wall[] = []): TestArea {
  return { id: 1, rooms: [], doors: [], placeables: [], creatures: [], walls } as unknown as TestArea;
}

export function makeCreature(area: TestArea, id: number, x: number, y: number, extra: Record<string, unknown> = {}): Creature {
  const queue: any[] = [];
  const creature: any = {
    id,
    objectType: GameObjectType.Creature,
    position: new Vector3(x, y, 0),
    rotation: { z: 0 },
    area,
    movementSpeed: 1,
    force: 0,
    speed: 0,
    walk: false,
    headMaxHorizontalAngle: 1.2,
    forceVector: new Vector3(),
    actionQueue: Object.assign(queue, {
      add: (a: any) => { queue.push(a); },
      addFront: (a: any) => { queue.unshift(a); },
    }),
    combatRound: { roundPaused: false },
    getReputation: () => 50,
    getWalkSpeed: () => 1.7,
    getRunSpeed: () => 5.4,
    isDead: () => false,
    isPartyMember: () => false,
    lookAt: jest.fn(),
    setFacing: jest.fn((z: number) => { creature.rotation.z = z; }),
    setAnimationState: jest.fn(),
    clearLocomotionAnimation: jest.fn(),
    setComputedPath: jest.fn(),
    getComputedPath: (): undefined => undefined,
    clearAllActions: jest.fn(() => { queue.length = 0; }),
    onBlocked: jest.fn(),
    setPosition: (v: Vector3) => { creature.position.copy(v); },
    ...extra,
  };
  area.creatures.push(creature);
  return creature as Creature;
}

function wallAt(area: TestArea, x: number, y: number, space: number): Wall | undefined {
  return area.walls.find((w) =>
    x > w.minX - space && x < w.maxX + space && y > w.minY - space && y < w.maxY + space);
}

function* along(from: Vector3, to: Vector3): Generator<{ x: number; y: number }> {
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 0.05));
  for(let i = 0; i <= steps; i++){
    yield { x: from.x + (to.x - from.x) * i / steps, y: from.y + (to.y - from.y) * i / steps };
  }
}

/** Stand-in for probeDriveStepClear. */
export function solidLine(area: TestArea, from: Vector3, to: Vector3, options: { personalSpace?: number } = {}){
  for(const p of along(from, to)){
    const wall = wallAt(area, p.x, p.y, options.personalSpace ?? SPACE);
    if(wall) return { clear: false, blockingObjectId: wall.id };
  }
  return { clear: true };
}

/** Stand-in for isCreatureCapsuleClear; who is touched at the start doesn't count. */
export function creatureLine(party: unknown[]){
  return (area: TestArea, from: Vector3, to: Vector3, options: { owner?: Creature; allowPartyCreatures?: boolean } = {}) => {
    for(const other of area.creatures){
      if(other === options.owner) continue;
      if(options.allowPartyCreatures && party.includes(other)) continue;
      const near = (p: { x: number; y: number }) => Math.hypot(p.x - other.position.x, p.y - other.position.y) < 2 * SPACE;
      if(near(from)) continue;
      for(const p of along(from, to)) if(near(p)) return { clear: false, blockingCreatureId: other.id };
    }
    return { clear: true };
  };
}

/** Stand-in for isSafeWalkPoint. */
export function safePoint(area: TestArea, p: Vector3, owner?: Creature): boolean {
  if(wallAt(area, p.x, p.y, SPACE)) return false;
  return !area.creatures.some((c) => c !== owner && Math.hypot(p.x - c.position.x, p.y - c.position.y) < 2 * SPACE);
}

/** Stand-in for findOpenWalkLocation: the nearest safe point on a few circles. */
export function openSpot(area: TestArea, center: Vector3, out: Vector3, options: { radius?: number; owner?: Creature } = {}): boolean {
  for(let r = 0; r <= (options.radius ?? 0); r += 0.25){
    for(let a = 0; a < 16; a++){
      out.set(center.x + Math.cos(a * Math.PI / 8) * r, center.y + Math.sin(a * Math.PI / 8) * r, center.z);
      if(safePoint(area, out, options.owner)) return true;
    }
  }
  return false;
}
