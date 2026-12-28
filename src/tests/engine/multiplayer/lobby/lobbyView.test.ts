import { describe, expect, it } from '@jest/globals';
import { lastPlayed, lobbyView } from '@engine/multiplayer/lobby/lobbyView';
import type { LobbyState } from '@engine/multiplayer/lobby/lobbyView';
import { CampaignKind, NO_CAMPAIGN, NO_HERO } from '@engine/multiplayer/session/campaignInfo';
import type { PlayerEntry } from '@engine/multiplayer/wire/messages';

const NOW = new Date(2026, 5, 10, 12).getTime() / 1000;
const DAY = 86400;
const player = (id: number, name: string, more: Partial<PlayerEntry> = {}): PlayerEntry =>
  ({ id, name, isHost: !id, ready: !id, connected: true, creatureId: 0, characters: [], isMaking: false, hero: NO_HERO, ...more });
const host = player(0, 'Robin', { hero: { ...NO_HERO, name: 'Dace', classId: 0, level: 4, portrait: 'po_pmhc1', isReturning: true } });
const ren = { ...NO_HERO, name: 'Ren', classId: 1, level: 4 };
const save = { ...NO_CAMPAIGN, kind: CampaignKind.Save, place: 'Dantooine - Courtyard', secondsPlayed: 22320, savedAt: NOW - DAY };
const see = (state: Partial<LobbyState> = {}) =>
  lobbyView({ isHost: true, selfId: 0, players: [host], campaign: save, invite: ['K7SK-6PFU'], hasHero: false, now: NOW, linkOf: (p) => p.connected ? 'good' : 'lost', ...state });

describe('the lobby', () => {
  it('waits for a friend with the code on show', () => {
    const view = see();
    expect(view).toMatchObject({ inviteLabel: 'Invite Code', code: 'K7SK-6PFU', canCopy: true, main: { label: 'Play Alone', isReady: false }, note: 'Waiting for a friend' });
    expect(view.cards[0]).toMatchObject({ name: 'Robin (Host)', hero: 'Dace', classId: 0, level: 4, state: 'Ready' });
    expect(view.cards[1]).toMatchObject({ name: 'Open Place', hero: 'Share the code' });
    expect(view.info).toEqual(['Dantooine', 'Courtyard', '6h 12m', 'Yesterday']);
  });

  it('is ready to launch once everyone is', () => {
    const alex = player(1, 'Alex', { hero: { ...ren, isReturning: true } });
    expect(see({ players: [host, alex] })).toMatchObject({ main: { label: 'Launch', isReady: false }, note: 'Alex continues as Ren' });
    expect(see({ players: [host, { ...alex, ready: true }] }).main.isReady).toBe(true);
    expect(see({ players: [host, { ...alex, ready: true, isMaking: true }] }).main.isReady).toBe(false);
    expect(see({ players: [host, { ...alex, ready: true, connected: false }] })).toMatchObject({ main: { label: 'Play Alone' }, cards: [{}, { state: 'Lost Connection' }] });
  });

  it('gives a guest their own buttons', () => {
    const guest = { isHost: false, selfId: 1, invite: [] as string[] };
    const view = see({ ...guest, players: [host, player(1, 'Alex')] });
    expect(view).toMatchObject({ code: '', canCopy: false, change: 'Make Character', main: { label: 'Ready' }, back: 'Leave', note: 'The host picks this' });
    expect(view.cards.map((c) => c.name)).toEqual(['Robin (Host)', 'Alex (You)']);
    expect(view.cards[1].hero).toBe('New character');
    expect(see({ ...guest, players: [host, player(1, 'Alex', { hero: ren })], hasHero: true }).change).toBe('Change Character');
    // They get back who they had, so there is nothing to change.
    expect(see({ ...guest, players: [host, player(1, 'Alex', { hero: { ...ren, isReturning: true } })] }).change).toBe('');
  });

  it('shows a new game and a computer on the network for what they are', () => {
    expect(see({ campaign: { ...NO_CAMPAIGN, kind: CampaignKind.NewGame }, players: [player(0, 'Robin')], invite: ['192.168.1.5'] }))
      .toMatchObject({ game: 'New Game', inviteLabel: 'Address', cards: [{ hero: 'New character' }, {}] });
  });

  it('shows how everyone is doing once the game is on', () => {
    const alex = player(1, 'Alex', { hero: ren });
    const playing = { place: 'Taris - Apartments', seconds: 3720 };
    const view = see({ players: [host, alex], playing });
    expect(view).toMatchObject({ game: 'Now Playing', change: '', main: { label: 'Back' }, back: 'Stop Hosting', cards: [{ state: 'Connected' }, { state: 'Connected' }] });
    expect(view.info).toEqual(['Taris', 'Apartments', '1h 2m', '']);
    expect(see({ players: [host, alex], playing, linkOf: () => 'slow' }).cards[1].state).toBe('Slow Connection');
    expect(see({ players: [host, { ...alex, connected: false }], playing })).toMatchObject({ note: "Alex's place is kept", cards: [{}, { state: 'Lost Connection' }] });
    // The story has no place for their character right now.
    expect(see({ players: [host, player(1, 'Alex')], playing }).cards[1].hero).toBe('Only watching');
    expect(see({ isHost: false, selfId: 1, players: [host, alex], playing }).back).toBe('Leave Game');
  });

  it('says when a save was last played', () => {
    expect([0, NOW, NOW - DAY].map((time) => lastPlayed(time, NOW))).toEqual(['', 'Today', 'Yesterday']);
    expect(lastPlayed(NOW - 9 * DAY, NOW)).toBe('Jun 1, 2026');
  });
});
