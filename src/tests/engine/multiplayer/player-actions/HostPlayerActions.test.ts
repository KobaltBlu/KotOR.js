import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { HostPlayerActions } from '@engine/multiplayer/player-actions/HostPlayerActions';
import type { PlayerActionKind } from '@engine/multiplayer/player-actions/HostPlayerActions';
import { actionsOn } from '@engine/multiplayer/player-actions/playerAction';
import { decodeShared, SharedEvent } from '@engine/multiplayer/shared/sharedEvents';

const HOST = 0;
const GUEST = 1;
let obstacle: string | undefined;
let act: jest.Mock<(from: number, to: number) => void>;
let actForScript: jest.Mock<(from: number, to: number) => void>;
let actions: HostPlayerActions;

beforeEach(() => {
  obstacle = '';
  act = jest.fn();
  actForScript = jest.fn();
  const kind = (id: string, more: Partial<PlayerActionKind> = {}): PlayerActionKind => ({ id, name: id, icon: `i_${id}`, obstacle: () => '', act, ...more });
  actions = new HostPlayerActions([
    kind('trade', { obstacle: () => obstacle, event: 21001, actForScript }), kind('wave', { event: 5 }), kind('dance'), kind('duel'),
  ], () => [{ player: HOST, characters: [10] }, { player: GUEST, characters: [11, 12] }]);
});

const seen = (from: number, creature: number) =>
  actionsOn(decodeShared(SharedEvent.PlayerActions, actions.topicFor(from).encode(new Map(), new Set())), { id: creature });

describe('what players can do with each other', () => {
  it('is offered on any character of another player, and on nobody else', () => {
    expect(seen(HOST, 12)?.map(({ id }) => id)).toEqual(['trade', 'wave', 'dance', 'duel']);
    expect(seen(HOST, 10)).toBeUndefined();
    expect(seen(GUEST, 11)).toBeUndefined();
    expect(seen(GUEST, 10)).toHaveLength(4);
    expect(seen(HOST, 99)).toBeUndefined();
  });

  it('is greyed with a reason, or left out', () => {
    obstacle = 'Not now';
    expect(seen(HOST, 11)?.[0]).toEqual({ id: 'trade', name: 'trade', icon: 'i_trade', obstacle: 'Not now' });
    expect(() => actions.take(GUEST, 10, 'trade')).toThrow('Not now');
    obstacle = undefined;
    expect(seen(HOST, 11)?.map(({ id }) => id)).toEqual(['wave', 'dance', 'duel']);
    expect(() => actions.take(GUEST, 10, 'trade')).toThrow('You can\'t do that now');
    expect(act).not.toHaveBeenCalled();
  });

  it('is up to the host, who checks everything that is asked', () => {
    actions.take(GUEST, 10, 'trade');
    expect(act).toHaveBeenCalledWith(GUEST, HOST);
    expect(() => actions.take(GUEST, 11, 'trade')).toThrow();
    expect(() => actions.take(GUEST, 10, 'nonsense')).toThrow();
    expect(() => actions.take(GUEST, 50, 'trade')).toThrow();
    expect(act).toHaveBeenCalledTimes(1);
  });

  it('can be asked for by a script, from one player to another', () => {
    expect(actions.signalled(12, 10, 21001)).toBe(true);
    expect(actForScript).toHaveBeenCalledWith(GUEST, HOST);
    expect(actions.signalled(10, 11, 5)).toBe(true);
    expect(act).toHaveBeenCalledWith(HOST, GUEST);
    // An event of the module's own.
    for(const [from, to, event] of [[10, 11, 1001], [50, 11, 21001], [10, 50, 21001], [11, 12, 21001]]) expect(actions.signalled(from, to, event)).toBe(false);
  });
});
