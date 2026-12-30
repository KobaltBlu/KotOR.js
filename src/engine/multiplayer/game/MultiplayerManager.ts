import { gameIdentity } from "@engine/multiplayer/game/gameIdentity";
import { GuestGame } from "@engine/multiplayer/game/GuestGame";
import { HostGame } from "@engine/multiplayer/game/HostGame";
import { onLeaveMultiplayer } from "@engine/multiplayer/multiplayerRole";
import type { GuestGameEvents } from "@engine/multiplayer/game/GuestGame";
import type { HostEvents } from "@engine/multiplayer/session/HostSession";
import { addToRunningModule, readHostMods, useMods } from "@engine/multiplayer/mods/multiplayerMods";
import { zipFiles } from "@engine/multiplayer/snapshot/zippedFiles";
import type { Transport } from "@engine/multiplayer/transport/Transport";
import { WindowTransport } from "@engine/multiplayer/transport/WindowTransport";
import { GameState } from "@engine/runtime/GameState";
import { GameStateEvents } from "@engine/runtime/GameStateEvents";

/** Keeps the link alive while a load or a movie holds up the game loop. */
const BACKGROUND_INTERVAL_MS = 100;

/** The one multiplayer game this window is in, if any. */
export class MultiplayerManager {
  static host?: HostGame;
  static guest?: GuestGame;
  static #stopListening?: () => void;
  static #timer?: ReturnType<typeof setInterval>;

  static #start(): void {
    void GameState.MenuManager.loadTalkNotice();
    void GameState.MenuManager.loadWaitScreen();
    void GameState.MenuManager.loadWaitBox();
    GameStateEvents.addEventListener('afterUpdate', MultiplayerManager.update);
    onLeaveMultiplayer(() => MultiplayerManager.stop());
    MultiplayerManager.#timer = setInterval(() => {
      MultiplayerManager.host?.session.update();
      MultiplayerManager.host?.tellStage();
      MultiplayerManager.guest?.session.update();
    }, BACKGROUND_INTERVAL_MS);
  }

  static update = (): void => {
    MultiplayerManager.host?.update();
    MultiplayerManager.guest?.update();
  };

  static async startHost(name: string, events: HostEvents = {}): Promise<HostGame> {
    MultiplayerManager.stop();
    const [identity, mods] = await Promise.all([gameIdentity(), readHostMods()]);
    const zipped = await zipFiles(mods);
    const host = new HostGame(identity, name, events);
    host.session.mods = zipped;
    useMods(mods);
    MultiplayerManager.host = host;
    MultiplayerManager.#start();
    await addToRunningModule();
    return host;
  }

  /** Lets other windows of this browser join. */
  static listenToWindows(room: string): void {
    MultiplayerManager.#stopListening?.();
    MultiplayerManager.#stopListening = WindowTransport.listen(room, (link) => MultiplayerManager.host?.session.accept(link));
  }

  static async join(transport: Transport, player: { name: string; key: string }, events: GuestGameEvents = {}, rejoinToken = ''): Promise<GuestGame> {
    MultiplayerManager.stop();
    const guest = new GuestGame(transport, await gameIdentity(), player, {
      ...events,
      closed: (reason, isLost) => { MultiplayerManager.#clear(); events.closed?.(reason, isLost); },
    }, rejoinToken);
    MultiplayerManager.guest = guest;
    MultiplayerManager.#start();
    return guest;
  }

  static async joinWindow(room: string, player: { name: string; key: string }, events: GuestGameEvents = {}, rejoinToken = ''): Promise<GuestGame> {
    return MultiplayerManager.join(await WindowTransport.connect(room), player, events, rejoinToken);
  }

  static #clear(): void {
    onLeaveMultiplayer(undefined);
    GameStateEvents.removeEventListener('afterUpdate', MultiplayerManager.update);
    clearInterval(MultiplayerManager.#timer);
    MultiplayerManager.guest = undefined;
    MultiplayerManager.host = undefined;
    useMods(new Map());
  }

  static stop(reason?: string): void {
    MultiplayerManager.guest?.close(reason);
    MultiplayerManager.host?.close(reason);
    MultiplayerManager.#stopListening?.();
    MultiplayerManager.#stopListening = undefined;
    MultiplayerManager.#clear();
  }
}
