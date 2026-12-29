import { copiedInviteCode } from "@engine/multiplayer/lobby/clipboard";
import { Lobby } from "@engine/multiplayer/lobby/Lobby";
import { lobbyService, MAX_NAME, playerName, readServiceAddress, setLobbyService, setPlayerName } from "@engine/multiplayer/lobby/lobbySettings";
import { MultiplayerManager } from "@engine/multiplayer/game/MultiplayerManager";
import { joinSteps } from "@engine/multiplayer/lobby/joinSteps";
import { LINK_WORDS } from "@engine/multiplayer/lobby/linkState";
import { listNames } from "@engine/multiplayer/shared/ConversationSeat";
import { LanHost } from "@engine/multiplayer/transport/LanHost";
import type { PlayerEntry } from "@engine/multiplayer/wire/messages";
import { GameState } from "@engine/runtime/GameState";

/** What the rows need from the screen that shows them. */
export interface LobbyScreen {
  playerId?: number;
  openPlayer(playerId: number | undefined): void;
  /** On the second page of ways to play. */
  otherWays: boolean;
  showOtherWays(shown: boolean): void;
  ask(title: string, value: string, maxLength: number, onDone: (text: string) => void): void;
  refresh(): void;
}

export interface LobbyRow {
  getName(): string;
  help: string;
  act?: () => void;
}

/** The game reads <...> in its text as a token to fill in. */
const plain = (text: string): string => text.replace(/[<>]/g, '');
const row = (name: string, help: string, act?: () => void): LobbyRow => ({ getName: () => plain(name), help: plain(help), act });

function characterOf(player: PlayerEntry): string {
  const creature = player.creatureId ? GameState.PartyManager.party.find((c) => c?.id === player.creatureId) : undefined;
  return creature?.getName() ?? '';
}

function playerRow(player: PlayerEntry, act?: () => void): LobbyRow {
  const isMaking = !!MultiplayerManager.host?.isMaking(player.id);
  const state = !player.connected ? 'away' : isMaking ? 'making a character' : player.isHost ? 'host' : player.ready ? 'ready' : 'not ready';
  const character = characterOf(player);
  const plays = character ? `${player.name} plays ${character}.`
    : isMaking ? `${player.name} is making a character.` : `${player.name} has no character in the game yet.`;
  return row(`${player.name} (${state})`, act ? `${plays}\n\nPick to change this or to remove them.` : plays, act);
}

function homeRows(screen: LobbyScreen): LobbyRow[] {
  const rows = [
    row('Host a Game', 'Gives you an invite code to pass on. You decide who comes in. Then start a new game or load one: the others play your party members.',
      () => void Lobby.host('internet')),
    row('Join a Game', 'Enter the invite code from the host. You both need your own copy of the game and the same mods.', () => {
      void copiedInviteCode().then((code) => screen.ask('Invite code or address', code, 64, (text) => { if(text) void Lobby.join(text); }));
    }),
    row(`Name: ${playerName()}`, 'What other players see.', () => screen.ask('Your name', playerName(), MAX_NAME, setPlayerName)),
    row('Other Ways to Play', 'On your own network, in a second window, or with a lobby service of your own.', () => screen.showOtherWays(true)),
  ];
  if(Lobby.canRejoin) rows.unshift(row('Rejoin', 'Goes back to the game you were in. Your place is kept.', () => void Lobby.rejoin()));
  return rows;
}

function otherRows(screen: LobbyScreen): LobbyRow[] {
  const rows = [
    row('Host Other Window', 'For a second window of this browser on this computer.', () => void Lobby.host('window')),
    row('Join Other Window', 'Joins the game hosted in another window of this browser.', () => void Lobby.joinWindow()),
    row('Lobby Service', `Invite codes come from:\n${lobbyService()}\n\nOnly change this if you or a friend runs one. You both need the same.`, () => askService(screen)),
  ];
  if(LanHost.isAvailable) rows.unshift(row('Host on This Network', 'For players on the same network, even without internet. They join with your computer\'s address.', () => void Lobby.host('lan')));
  return rows;
}

function askService(screen: LobbyScreen): void {
  screen.ask('Lobby service address', lobbyService(), 120, (text) => {
    // Blank goes back to the usual one.
    const address = text && readServiceAddress(text);
    if(address === undefined) GameState.MenuManager.InGameConfirm.fromString('That is not the address of a lobby service. It should look like wss://lobby.example.com');
    else setLobbyService(address);
  });
}

function removeRow(player: PlayerEntry, onDone?: () => void): LobbyRow {
  return row(`Remove ${player.name}`, 'Sends them out of the game. They have to ask again to come back.', () => {
    GameState.MenuManager.InGameConfirm.showConfirmString(plain(`Remove ${player.name} from the game?`), () => { Lobby.remove(player.id); onDone?.(); });
  });
}

function blockRow(player: PlayerEntry, onDone?: () => void): LobbyRow {
  return row(`Block ${player.name}`, 'Sends them out of the game. They are turned away without asking you, until you stop hosting or unblock them here.', () => {
    GameState.MenuManager.InGameConfirm.showConfirmString(plain(`Remove ${player.name} from the game and block them?`), () => { Lobby.block(player.id); onDone?.(); });
  });
}

/** What keeps others out, for the host. */
function doorRows(): LobbyRow[] {
  const session = MultiplayerManager.host?.session;
  if(!session) return [];
  return [
    ...(Lobby.canRenewInvite ? [row('New Invite Code', 'Makes the old code stop working. Players who are in the game stay in it.', () => {
      const away = Lobby.players.filter((p) => !p.connected).map((p) => p.name);
      const warning = away.length ? `\n\n${listNames(away)} will need the new code to come back.` : '';
      GameState.MenuManager.InGameConfirm.showConfirmString(plain(`Get a new invite code? The old one stops working.${warning}`), () => void Lobby.renewInvite());
    })] : []),
    ...[...session.blocked].map(([key, name]) => row(`Unblock ${name}`, 'They are turned away without asking you. Pick to let them ask again.', () => session.unblock(key))),
  ];
}

function guestPage(screen: LobbyScreen, player: PlayerEntry): LobbyRow[] {
  return [
    row(`Plays: ${characterOf(player) || 'nobody'}`, 'To let them have a companion too, leave a place open on the party screen.'),
    removeRow(player, () => screen.openPlayer(undefined)),
    blockRow(player, () => screen.openPlayer(undefined)),
  ];
}

const chatRow = (screen: LobbyScreen): LobbyRow =>
  row('Send a Message', 'Everyone in the game sees it.', () => screen.ask('Message', '', 120, (text) => Lobby.chat(text)));

function hostRows(screen: LobbyScreen): LobbyRow[] {
  const mayPause = !!MultiplayerManager.host?.session.guestsMayPause;
  const invites = Lobby.invite.map((invite) => row(`Copy Invite: ${invite}`, 'Copies it, for you to send to the players you want in your game.', () => void Lobby.copyInvite(invite)));
  const players = Lobby.players.map((p) => playerRow(p, p.isHost ? undefined : () => screen.openPlayer(p.id)));
  return [
    ...(invites.length ? invites : [row('Open to other windows', 'A second window of this browser can join now.')]),
    ...players,
    chatRow(screen),
    row(`Others may pause: ${mayPause ? 'Yes' : 'No'}`, 'Whether players other than you can pause the game.', () => Lobby.setGuestsMayPause(!mayPause)),
    ...doorRows(),
    row('Stop Hosting', 'Ends the game for the other players. You can go on alone.', () => {
      GameState.MenuManager.InGameConfirm.showConfirmString('Stop hosting? The other players return to their main menu.', () => Lobby.leave());
    }),
  ];
}

function guestRows(screen: LobbyScreen): LobbyRow[] {
  const leave = row('Leave', 'Goes back to your main menu. The game plays for you while you are away.', () => Lobby.leaveHost());
  const guest = MultiplayerManager.guest;
  const session = guest?.session;
  if(!session?.lobby) return [row('Waiting for the host', 'The host has to let you in.'), leave];
  return [
    ...(GameState.module ? [] : [
      row(guest?.heroName ? `Character: ${guest.heroName}` : 'Make Your Character',
        `${guest?.heroName ? 'Pick to make another. ' : ''}You play them in a new game, and in any game you were not part of before. In a game you were in, you get back who you had.`, () => guest?.makeHero()),
      row(session.self?.ready ? 'Ready: Yes' : 'Ready: No', 'Tells the host you are ready. The game starts for you when the host starts or loads one.', () => Lobby.toggleReady()),
    ]),
    ...Lobby.players.map((p) => playerRow(p)),
    chatRow(screen),
    leave,
  ];
}

/** What can be set from the lobby. Nothing once it is over. */
export function settingsRows(): LobbyRow[] {
  if(!Lobby.hasRoom) return [];
  const session = MultiplayerManager.host?.session;
  const mayPause = session?.guestsMayPause ?? MultiplayerManager.guest?.session.lobby?.guestsMayPause;
  const other = Lobby.players.find((p) => p.isHost !== !!session && p.connected);
  return [
    ...(other ? [row(`Connection: ${LINK_WORDS[Lobby.linkOf(other)]}`, `${other.name} answers after ${Lobby.delay} milliseconds. Above 250 they visibly lag behind.`)] : []),
    row(`Others may pause: ${mayPause ? 'Yes' : 'No'}`, session ? 'Whether players other than you can pause the game.' : 'Whether players other than the host can pause the game. The host decides.',
      session && (() => Lobby.setGuestsMayPause(!mayPause))),
    // The lobby itself shows the first.
    ...Lobby.invite.slice(1).map((invite) => row(`Copy Address: ${invite}`, 'Another address of this computer. Try it if the first one does not work.', () => void Lobby.copyInvite(invite))),
    ...(session ? Lobby.players.filter((p) => !p.isHost).flatMap((p) => [removeRow(p), blockRow(p)]) : []),
    ...doorRows(),
    // In the game they are a step away already.
    ...(GameState.module ? [] : [row('Game Options', 'Graphics, sound and controls on this computer.', () => GameState.MenuManager.MainOptions.open())]),
  ];
}

/** Everything the multiplayer screen lists right now. */
export function lobbyRows(screen: LobbyScreen): LobbyRow[] {
  if(Lobby.joining){
    const { lines, help } = joinSteps(Lobby.joining);
    return [...lines.map((line) => row(line, help)), row('Cancel', help, () => Lobby.leave())];
  }
  if(Lobby.busy) return [row(Lobby.busy, ''), row('Cancel', '', () => Lobby.leave())];
  if(MultiplayerManager.guest) return guestRows(screen);
  if(!MultiplayerManager.host) return screen.otherWays ? otherRows(screen) : homeRows(screen);
  const player = Lobby.players.find((p) => p.id === screen.playerId && !p.isHost);
  return player ? guestPage(screen, player) : hostRows(screen);
}
