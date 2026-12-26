/**
 * @jest-environment node
 *
 * CreateObject always spawns into the module's current area. The location
 * only gives position and facing, so a location made from an invalid object
 * (GetLocation of a missing waypoint has no area) still spawns the object
 * instead of throwing.
 *
 * NWScriptDefK1 pulls in the whole engine, so the action body is read from
 * source and run against stubs.
 */
import { describe, expect, it, jest } from '@jest/globals';
import * as fs from 'fs';
import * as ts from 'typescript';
import { srcPath } from '@/tests/helpers/paths';

const src = fs.readFileSync(srcPath('engine', 'nwscript', 'NWScriptDefK1.ts'), 'utf8');

function createObject(GameState: any): (args: any[]) => any {
  const re = /name: "CreateObject",[\s\S]*?action: function\([^)]*\)\{([\s\S]*?)\r?\n    \}\r?\n  \},/;
  const match = src.match(re);
  if(!match) throw new Error('CreateObject not found');
  const ResourceLoader = { loadCachedResource: () => new Uint8Array(4) };
  const ResourceTypes = { utc: 2027, utp: 2044, utm: 2051 };
  function GFFObject(){}
  const fn = ts.transpileModule(`function f(args){${match[1]}}`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function('GameState', 'ResourceLoader', 'ResourceTypes', 'GFFObject', 'args', `${fn}\nreturn f(args);`)
    .bind(null, GameState, ResourceLoader, ResourceTypes, GFFObject) as any;
}

function makeState(area: any){
  class Creature {
    position = { x: 0, y: 0, z: 0, copy(p: any){ this.x = p.x; this.y = p.y; this.z = p.z; } };
    facing = 0;
    load(){}
    clearAllActions(){}
    setFacing(f: number){ this.facing = f; }
    loadModel(){ return new Promise(() => {}); }
  }
  class Placeable extends Creature {
    bearing = 0;
    rotation = { z: 0, set(_x: number, _y: number, z: number){ this.z = z; } };
    container = {};
    model: any = { name: 'plc_footlker', userData: {} };
    loadModel(): Promise<any> { return Promise.resolve(this.model); }
    loadWalkmesh(){ return Promise.resolve({}); }
    getTag(){ return 'box'; }
    getCurrentRoom(){}
    onSpawn(){}
  }
  return {
    module: area ? { area } : undefined,
    Module: { Area: { Creature, Placeable } },
    group: { creatures: { add(){} }, placeables: { add: jest.fn() } },
  };
}

describe('CreateObject', () => {
  it('attaches the creature to the module area, not the location area', () => {
    const moduleArea = { attachObject: jest.fn() };
    const otherArea = { attachObject: jest.fn() };
    const location = { position: { x: 1, y: 2, z: 3 }, area: otherArea, getFacing: () => 1.5 };
    const creature = createObject(makeState(moduleArea))([1, 'g_gizka016', location, 0]);
    expect(moduleArea.attachObject).toHaveBeenCalledWith(creature);
    expect(otherArea.attachObject).not.toHaveBeenCalled();
    expect(creature.position).toMatchObject({ x: 1, y: 2, z: 3 });
    expect(creature.facing).toBe(1.5);
  });

  it('still spawns from a location with no area (invalid source object)', () => {
    const moduleArea = { attachObject: jest.fn() };
    const emptyLocation = { position: { x: 0, y: 0, z: 0 }, area: undefined, getFacing: () => 0 };
    const creature = createObject(makeState(moduleArea))([1, 'g_gizka016', emptyLocation, 0]);
    expect(creature).toBeDefined();
    expect(moduleArea.attachObject).toHaveBeenCalledWith(creature);
  });

  it('turns a placeable the way it is saved', () => {
    const location = { position: { x: 1, y: 2, z: 3 }, getFacing: () => 1.5 };
    const placeable = createObject(makeState({ attachObject: jest.fn() }))([64, 'plc_footlker', location, 0]);
    expect([placeable.rotation.z, placeable.bearing]).toEqual([1.5, 1.5]);
  });

  it('shows a placeable where it stands', async () => {
    const state = makeState({ attachObject: jest.fn() });
    const placeable = createObject(state)([64, 'plc_footlker', { position: { x: 1, y: 2, z: 3 }, getFacing: () => 0 }, 0]);
    await new Promise((resolve) => setTimeout(resolve));
    expect(state.group.placeables.add).toHaveBeenCalledWith(placeable.container);
  });

  it('returns OBJECT_INVALID with no module loaded', () => {
    expect(createObject(makeState(undefined))([1, 'g_gizka016', {}, 0])).toBeUndefined();
  });
});
