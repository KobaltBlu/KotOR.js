import { Lobby } from "@engine/multiplayer/lobby/Lobby";
import { lobbyService, playerName, readServiceAddress, setLobbyService, setPlayerName } from "@engine/multiplayer/lobby/lobbySettings";
import { MultiplayerManager } from "@engine/multiplayer/game/MultiplayerManager";
import { LanHost } from "@engine/multiplayer/transport/LanHost";
import type { PlayerEntry } from "@engine/multiplayer/wire/messages";
import { GameState } from "@engine/runtime/GameState";

/** What the rows need from the screen that shows them. */
export interface LobbyScreen {
  playerId?: number;
  openPlayer(playerId: number | undefined): void;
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
  const state = !player.connected ? 'away' : player.isHost ? 'host' : player.ready ? 'ready' : 'not ready';
  const character = characterOf(player);
  const plays = character ? `${player.name} plays ${character}.`
    : MultiplayerManager.host?.isMaking(player.id) ? `${player.name} is making a character.` : `${player.name} has no character in the game yet.`;
  return row(`${player.name} (${state})`, act ? `${plays}\n\nPick to change this or to remove them.` : plays, act);
}

function homeRows(screen: LobbyScreen): LobbyRow[] {
  const service = lobbyService();
  const rows = [
    row('Host a Game', service
      ? 'Gives you an invite code to pass on. You decide who comes in. Then start a new game or load one: the others play your party members.'
      : 'Needs a lobby service, which hands out invite codes. Set one below.', () => {
      if(service) void Lobby.host('internet');
      else askService(screen);
    }),
    row('Join a Game', 'Enter the invite code from the host, or the address of a computer on your network. You both need the same game, mods and version.',
      () => screen.ask('Invite code or address', '', 64, (text) => { if(text) void Lobby.join(text); })),
  ];
  if(Lobby.canRejoin) rows.unshift(row('Rejoin', 'Goes back to the game you were in. Your place is kept.', () => void Lobby.rejoin()));
  if(LanHost.isAvailable) rows.push(row('Host on This Network', 'For players on the same network. No invite code or lobby service needed.', () => void Lobby.host('lan')));
  rows.push(
    row('Host Other Window', 'For a second window of this browser on this computer.', () => void Lobby.host('window')),
    row('Join Other Window', 'Joins the game hosted in another window of this browser.', () => void Lobby.joinWindow()),
    row(`Name: ${playerName()}`, 'What other players see.', () => screen.ask('Your name', playerName(), 24, setPlayerName)),
    row('Lobby Service', service ? `Invite codes come from:\n${service}` : 'None set. Enter the address of one that you or a friend runs.', () => askService(screen)),
  );
  return rows;
}

function askService(screen: LobbyScreen): void {
  screen.ask('Lobby service address', lobbyService(), 120, (text) => {
    const address = text && readServiceAddress(text);
    if(address === undefined) GameState.MenuManager.InGameConfirm.fromString('That is not the address of a lobby service. It should look like wss://lobby.example.com');
    else setLobbyService(address);
  });
}

function guestPage(screen: LobbyScreen, player: PlayerEntry): LobbyRow[] {
  return [
    row(`Plays: ${characterOf(player) || 'nobody'}`, GameState.module ? 'Pick to give them the next party member.' : 'You can choose once your game is running.', () => Lobby.changeCharacter(player.id)),
    row(`Remove ${player.name}`, 'Sends them out of the game. They have to ask again to come back.', () => {
      GameState.MenuManager.InGameConfirm.showConfirmString(plain(`Remove ${player.name} from the game?`), () => { Lobby.remove(player.id); screen.openPlayer(undefined); });
    }),
  ];
}

const chatRow = (screen: LobbyScreen): LobbyRow =>
  row('Send a Message', 'Everyone in the game sees it.', () => screen.ask('Message', '', 120, (text) => Lobby.chat(text)));

function hostRows(screen: LobbyScreen): LobbyRow[] {
  const mayPause = !!MultiplayerManager.host?.session.guestsMayPause;
  const invites = Lobby.invite.map((invite) => row(invite, 'Give this to the players you want in your game.'));
  return [
    ...(invites.length ? invites : [row('Open to other windows', 'A second window of this browser can join now.')]),
    ...Lobby.requests.map((request) => row(`${request.name} wants to join`, 'Pick to answer.', () => {
      GameState.MenuManager.InGameConfirm.showConfirmString(plain(`Let ${request.name} into your game?`), request.approve, request.decline);
    })),
    ...Lobby.players.map((p) => playerRow(p, p.isHost ? undefined : () => screen.openPlayer(p.id))),
    chatRow(screen),
    row(`Others may pause: ${mayPause ? 'Yes' : 'No'}`, 'Whether players other than you can pause the game.', () => Lobby.setGuestsMayPause(!mayPause)),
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

/** Everything the multiplayer screen lists right now. */
export function lobbyRows(screen: LobbyScreen): LobbyRow[] {
  if(Lobby.busy) return [row(Lobby.busy, ''), row('Cancel', '', () => Lobby.leave())];
  if(MultiplayerManager.guest) return guestRows(screen);
  if(!MultiplayerManager.host) return homeRows(screen);
  const player = Lobby.players.find((p) => p.id === screen.playerId && !p.isHost);
  return player ? guestPage(screen, player) : hostRows(screen);
}
