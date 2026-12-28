/**
 * Who hears a spoken line.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/pathfinding/visualLos', () => ({ hasVisualLos: () => true }));
jest.mock('@engine/pathfinding/staticWalkBlockers', () => ({ isStaticWalkClearDetailed: () => true }));
let party: unknown[] = [];
jest.mock('@engine/runtime/context', () => ({ getDefaultRuntimeContext: () => ({ getParty: () => party }) }));

import { Vector3 } from '@math';
import { GameObjectPerceptionService } from '@engine/module/game-object/GameObjectPerceptionService';
import { matchNextHeardString } from '@engine/combat/speakStringBroadcast';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { TalkVolume } from '@engine/enums/engine/TalkVolume';
import { PerceptionMask } from '@engine/enums/engine/PerceptionMask';

function make(kind: GameObjectType, x: number, extra: Record<string, unknown> = {}): any {
  return {
    objectType: GameObjectType.GameObject | kind, position: new Vector3(x, 0, 0),
    isListening: true, heardStrings: [], listeningPatterns: [{ pattern: 'HELP', number: 7 }],
    perceptionList: [], getPerceptionRangeSecondary: () => 20,
    isPartyMember: () => party.length > 0 && !!extra.inParty, isDead: () => false, onDialog: jest.fn(), ...extra,
  };
}

function say(speaker: any, listeners: { creatures?: any[], placeables?: any[], doors?: any[] }, volume = TalkVolume.SHOUT){
  speaker.area = listeners;
  new GameObjectPerceptionService(speaker).speakString('HELP', volume);
}

const { Creature, Placeable, Door } = GameObjectType;
const heard = (o: any) => o.heardStrings.length;

describe('who hears a spoken line', () => {
  it('creatures within hearing range hear a placeable they cannot perceive', () => {
    const near = make(Creature, 19);
    const far = make(Creature, 21);
    say(make(Placeable, 0), { creatures: [near, far] });
    expect([heard(near), heard(far)]).toEqual([1, 0]);
  });

  it('placeables and doors hear anyone the voice reaches', () => {
    const placeable = make(Placeable, 100);
    const door = make(Door, 240);
    const beyond = make(Door, 260);
    say(make(Creature, 0), { placeables: [placeable], doors: [door, beyond] });
    expect([heard(placeable), heard(door), heard(beyond)]).toEqual([1, 1, 0]);
  });

  it('a creature must already hear another one', () => {
    const speaker = make(Creature, 0);
    const deaf = make(Creature, 5);
    const hearing = make(Creature, 5, { perceptionList: [{ object: speaker, data: PerceptionMask.HEARD }] });
    say(speaker, { creatures: [deaf, hearing] });
    expect([heard(deaf), heard(hearing)]).toEqual([0, 1]);
  });

  it('companions always hear one another, but not a stranger they cannot hear', () => {
    const friend = make(Creature, 30, { inParty: true });
    party = [friend];
    say(make(Creature, 0, { inParty: true }), {});
    expect(heard(friend)).toBe(1);
    say(make(Creature, 0), {});
    expect(heard(friend)).toBe(1);
    party = [];
  });

  it('is lost on anyone who is not listening when it is said', () => {
    const idle = make(Placeable, 1, { isListening: false });
    say(make(Creature, 0), { placeables: [idle] });
    expect(heard(idle)).toBe(0);
  });

  it('runs the dialog script of the listener for the first matching pattern', () => {
    const speaker = make(Creature, 0);
    const door = make(Door, 1, { listeningPatterns: [{ pattern: 'NO', number: 1 }, { pattern: 'HELP', number: 7 }, { pattern: 'HELP', number: 8 }] });
    say(speaker, { doors: [door] });
    matchNextHeardString(door);
    matchNextHeardString(door);
    expect(door.onDialog.mock.calls).toEqual([[speaker, 7, undefined, expect.anything()]]);
  });
});
