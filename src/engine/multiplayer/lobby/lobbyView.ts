import { CampaignKind } from "@engine/multiplayer/session/campaignInfo";
import type { CampaignInfo, PlayerEntry } from "@engine/multiplayer/wire/messages";

export type Tone = 'plain' | 'ready' | 'waiting';

export interface PlayerCard {
  /** Portrait; empty for the picture of nobody. */
  face: string;
  name: string;
  hero: string;
  /** Class and level; undefined class for none. */
  classId?: number;
  level: number;
  state: string;
  tone: Tone;
}

export interface LobbyState {
  isHost: boolean;
  selfId: number;
  players: readonly PlayerEntry[];
  campaign: CampaignInfo;
  invite: readonly string[];
  /** The guest has made a character already. */
  hasHero: boolean;
  /** Unix time in seconds. */
  now: number;
}

/** Everything on the lobby screen that depends on who is in and what is chosen. */
export interface LobbyView {
  inviteLabel: string;
  code: string;
  canCopy: boolean;
  cards: PlayerCard[];
  game: string;
  info: string[];
  note: string;
  /** Empty when there is nothing to change. */
  change: string;
  main: { label: string; isReady: boolean };
  back: string;
}

const PLACES = 2;

function cardOf(player: PlayerEntry, state: LobbyState): PlayerCard {
  const { hero } = player;
  const [label, tone]: [string, Tone] = !player.connected ? ['Lost Connection', 'waiting']
    : player.ready && !player.isMaking ? ['Ready', 'ready'] : ['Not Ready', 'waiting'];
  return {
    face: hero.portrait, name: `${player.name}${player.id === state.selfId && !state.isHost ? ' (You)' : player.isHost ? ' (Host)' : ''}`,
    hero: hero.name || (player.isMaking ? 'Being created' : state.campaign.kind === CampaignKind.None ? '' : 'New character'),
    classId: hero.name ? hero.classId : undefined, level: hero.level, state: label, tone,
  };
}

/** "Planet - Area", as saves have it, on two lines. */
function splitPlace({ place, title }: CampaignInfo): [string, string] {
  const dash = place.indexOf(' - ');
  return dash < 0 ? [place, title] : [place.slice(0, dash), place.slice(dash + 3)];
}

const played = (seconds: number): string => `${Math.floor(seconds / 3600)}h ${Math.floor(seconds / 60) % 60}m`;

/** The day it was played last, as someone would say it. */
export function lastPlayed(savedAt: number, now: number): string {
  if(!savedAt) return '';
  const day = (time: number) => new Date(time * 1000).setHours(0, 0, 0, 0);
  const days = Math.round((day(now) - day(savedAt)) / 86400000);
  if(days <= 0) return 'Today';
  return days === 1 ? 'Yesterday' : new Date(savedAt * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function noteFor(state: LobbyState): string {
  if(!state.isHost) return 'The host picks this';
  const guest = state.players.find((p) => !p.isHost);
  if(!guest) return 'Waiting for a friend';
  if(state.campaign.kind !== CampaignKind.Save) return '';
  return guest.hero.isReturning ? `${guest.name} continues as ${guest.hero.name}`
    : guest.hero.name ? `${guest.hero.name} joins the party` : `${guest.name} is new here`;
}

export function lobbyView(state: LobbyState): LobbyView {
  const { campaign, isHost, players } = state;
  const others = players.filter((p) => !p.isHost && p.connected);
  const self = players.find((p) => p.id === state.selfId);
  const cards = players.slice(0, PLACES).map((p) => cardOf(p, state));
  while(cards.length < PLACES) cards.push({ face: '', name: 'Open Place', hero: state.invite.length ? 'Share the code' : '', level: 0, state: '', tone: 'plain' });
  const code = state.invite[0] ?? '';
  const isSave = campaign.kind === CampaignKind.Save;
  return {
    // A computer's address has dots or colons in it.
    inviteLabel: !isHost ? '' : /[.:]/.test(code) ? 'Address' : 'Invite Code',
    code: isHost ? code || 'Other windows' : '',
    canCopy: isHost && !!code,
    cards,
    game: campaign.kind === CampaignKind.NewGame ? 'New Game' : 'Campaign',
    info: isSave ? [...splitPlace(campaign), played(campaign.secondsPlayed), lastPlayed(campaign.savedAt, state.now)]
      : campaign.kind === CampaignKind.NewGame ? ['From the', 'beginning', '', ''] : ['', '', '', ''],
    note: noteFor(state),
    change: isHost ? 'Change Campaign' : self?.hero.isReturning ? '' : state.hasHero ? 'Change Character' : 'Make Character',
    main: isHost ? { label: others.length ? 'Launch' : 'Play Alone', isReady: others.length > 0 && others.every((p) => p.ready && !p.isMaking) }
      : { label: self?.ready ? 'Not Ready' : 'Ready', isReady: false },
    back: isHost ? 'Close Lobby' : 'Leave',
  };
}
