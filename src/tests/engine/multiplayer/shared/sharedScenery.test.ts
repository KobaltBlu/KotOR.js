import { expect, it, jest } from '@jest/globals';
import { decodeShared, SharedEvent } from '@engine/multiplayer/shared/sharedEvents';
import { roomsTopic, showRooms, showVideoEffect, videoEffectTopic } from '@engine/multiplayer/shared/sharedScenery';
import { GameState } from '@engine/runtime/GameState';

const game = GameState as any;

it('starts the same room animations on the guest', () => {
  game.module = { area: { rooms: [{ roomName: 'M12aa_01', scriptAnimations: ['scriptloop02', 'scriptloop11'] }, { roomName: 'm12aa_02', scriptAnimations: [] }] } };
  const body = decodeShared(SharedEvent.Rooms, roomsTopic()[0].encode(new Map(), new Set()));
  const playScriptAnimation = jest.fn();
  game.module = { area: { rooms: [{ roomName: 'm12aa_01', playScriptAnimation }] } };
  showRooms(body);
  expect(playScriptAnimation.mock.calls).toEqual([[2], [11]]);
});

it('shares a look only while a script holds it', () => {
  const SetVideoEffect = jest.fn();
  const tell = (host: object, guest: object) => {
    game.VideoEffectManager = host;
    const body = decodeShared(SharedEvent.VideoEffect, videoEffectTopic()[0].encode(new Map(), new Set()));
    game.VideoEffectManager = { ...guest, SetVideoEffect };
    showVideoEffect(body);
    return game.VideoEffectManager.setByScript;
  };
  expect(tell({ setByScript: false, videoEffectId: 4 }, { setByScript: false })).toBe(false);
  expect(SetVideoEffect).not.toHaveBeenCalled();
  expect(tell({ setByScript: true, videoEffectId: 2 }, { setByScript: false })).toBe(true);
  expect(SetVideoEffect).toHaveBeenLastCalledWith(2);
  expect(tell({ setByScript: false, videoEffectId: -1 }, { setByScript: true })).toBe(false);
  expect(SetVideoEffect).toHaveBeenLastCalledWith(-1);
});
