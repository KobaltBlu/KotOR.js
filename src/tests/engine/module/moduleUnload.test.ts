/**
 * Unloading a module lets go of its area.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { Vector3 } from '@math';
import { Group, Node } from '@gpu/scene/Node';
import { GameState } from '@engine/runtime/GameState';
import { Module } from '@engine/module/Module';
import { collectBlockingWalkEdgeNormals } from '@engine/movement/wallSlide';

describe('unloading an area', () => {
  it('drops the waypoint markers, which point at the old rooms', () => {
    const waypoints = new Group();
    for(let i = 0; i < 3; i++){
      const marker = new Node();
      marker.userData.area = { room: i };
      waypoints.add(marker);
    }
    const group = GameState.group;
    const party = GameState.PartyManager;
    GameState.group = { ...group, waypoints, emitters: new Group() } as typeof group;
    GameState.PartyManager = {} as typeof party;
    try{
      const area = { dispose: jest.fn() };
      Module.prototype.dispose.call({ effects: [], area } as unknown as Module);
      expect(waypoints.children).toHaveLength(0);
      expect(area.dispose).toHaveBeenCalled();
    }finally{
      GameState.group = group;
      GameState.PartyManager = party;
    }
  });

  it('leaves no rooms or walkmesh behind in the wall check', () => {
    let scratch: any;
    const area = {
      getWalkCandidatesForBox: (_box: unknown, lists: any) => {
        scratch = lists;
        lists.rooms.push({});
        lists.faces.push({});
        lists.edges.push({ transition: 0 });
        return lists;
      },
    };
    collectBlockingWalkEdgeNormals(area as any, new Vector3(), 0.5, []);
    expect([scratch.rooms.length, scratch.faces.length, scratch.edges.length]).toEqual([0, 0, 0]);
  });
});
