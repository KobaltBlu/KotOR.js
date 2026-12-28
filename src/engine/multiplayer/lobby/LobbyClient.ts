import { PeerTransport } from "@engine/multiplayer/transport/PeerTransport";
import type { PeerSignal } from "@engine/multiplayer/transport/PeerTransport";
import type { Transport } from "@engine/multiplayer/transport/Transport";

/** Often enough that the service, and the routers on the way, keep the link. */
const PING_INTERVAL_MS = 4 * 60 * 1000;
const RETRY_MS = 5000;
const ANSWER_TIMEOUT_MS = 10000;

type FromService =
  | { type: 'hosting'; code: string; token: string }
  | { type: 'guest'; guest: number; iceServers: RTCIceServer[] }
  | { type: 'guestLeft'; guest: number }
  | { type: 'joined'; iceServers: RTCIceServer[] }
  | { type: 'signal'; guest: number; data: PeerSignal }
  | { type: 'error'; reason: string };

const ERRORS: Record<string, string> = {
  notFound: 'No game has that invite code. Check it with your friend, and that they are still hosting.',
  full: 'Too many players are joining that game. Try again in a moment.',
  tooMany: 'Too many tries. Wait a minute, then try again.',
};

/** `greeting` says who is there, which the service needs to hear first. */
function openSocket(service: string, greeting: () => object, onMessage: (message: FromService) => void): WebSocket {
  const socket = new WebSocket(service);
  socket.addEventListener('open', () => socket.send(JSON.stringify(greeting())));
  const ping = setInterval(() => { if(socket.readyState === WebSocket.OPEN) socket.send('ping'); }, PING_INTERVAL_MS);
  socket.addEventListener('close', () => clearInterval(ping));
  socket.addEventListener('message', ({ data }) => {
    if(data === 'pong') return;
    let message: FromService;
    try{ message = JSON.parse(String(data)); }catch{ return; }
    onMessage(message);
  });
  return socket;
}

/** Registers a game with the lobby service and links up with whoever uses its code. */
export class HostedLobby {
  code = '';
  #token = '';
  #socket?: WebSocket;
  #retry?: ReturnType<typeof setTimeout>;
  #stopped = false;
  #linking = new Map<number, ReturnType<typeof PeerTransport.start>>();

  private constructor(private service: string, private onLink: (transport: Transport) => void, private onCodeChanged: (code: string) => void){}

  static async open(service: string, onLink: (transport: Transport) => void, onCodeChanged: (code: string) => void): Promise<HostedLobby> {
    const lobby = new HostedLobby(service, onLink, onCodeChanged);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { lobby.stop(); reject(new Error('The lobby service did not answer.')); }, ANSWER_TIMEOUT_MS);
      lobby.#connect((error) => {
        clearTimeout(timer);
        if(error){ lobby.stop(); reject(new Error(error)); }
        else resolve();
      });
    });
    return lobby;
  }

  #connect(answered?: (error?: string) => void): void {
    const socket = this.#socket = openSocket(this.service, () => ({ type: 'host', code: this.code, token: this.#token }), (message) => {
      switch(message.type){
        case 'hosting':
          this.#token = message.token;
          if(this.code !== message.code) this.onCodeChanged(this.code = message.code);
          answered?.();
          // From here on a lost link is made again.
          answered = undefined;
          return;
        case 'guest': this.#link(message.guest, message.iceServers); return;
        case 'signal': void this.#linking.get(message.guest)?.receive(message.data).catch((e) => console.warn('Multiplayer: bad signal', e)); return;
        case 'guestLeft':
          // Its link may already be up; only an unfinished one is given up.
          this.#linking.get(message.guest)?.cancel();
          return;
        case 'error':
          // The room is gone after too long away: ask for a new one.
          if(message.reason === 'notFound') this.code = this.#token = '';
          answered?.(ERRORS[message.reason] ?? 'The lobby service refused.');
      }
    });
    socket.addEventListener('close', () => {
      answered?.('The lobby service could not be reached.');
      if(!this.#stopped) this.#retry = setTimeout(() => this.#connect(), RETRY_MS);
    });
  }

  #link(guest: number, iceServers: RTCIceServer[]): void {
    const link = PeerTransport.start(false, iceServers, (data) => {
      if(this.#socket?.readyState === WebSocket.OPEN) this.#socket.send(JSON.stringify({ type: 'signal', guest, data }));
    });
    this.#linking.set(guest, link);
    link.ready.then(this.onLink, () => {}).finally(() => this.#linking.delete(guest));
  }

  /** Withdraws the code. Links already made stay up. */
  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#retry);
    if(this.#socket?.readyState === WebSocket.OPEN) this.#socket.send(JSON.stringify({ type: 'close' }));
    this.#socket?.close();
    for(const link of this.#linking.values()) link.cancel();
  }
}

/** Finds the game with this code and links up with its host. */
export function joinHostedLobby(service: string, code: string, onFound?: () => void): Promise<Transport> {
  return new Promise((resolve, reject) => {
    let link: ReturnType<typeof PeerTransport.start> | undefined;
    const fail = (why: string) => { reject(new Error(why)); clearTimeout(timer); link?.cancel(); socket.close(); };
    const timer = setTimeout(() => fail('The lobby service did not answer.'), ANSWER_TIMEOUT_MS);
    const socket = openSocket(service, () => ({ type: 'join', code }), (message) => {
      if(message.type === 'error') fail(ERRORS[message.reason] ?? 'The lobby service refused.');
      else if(message.type === 'signal') void link?.receive(message.data).catch((e) => console.warn('Multiplayer: bad signal', e));
      else if(message.type === 'joined' && !link){
        clearTimeout(timer);
        onFound?.();
        try{
          link = PeerTransport.start(true, message.iceServers, (data) => {
            if(socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'signal', data }));
          });
        }catch(e){
          console.warn('Multiplayer: could not open a link,', e);
          return fail('This computer could not open a connection.');
        }
        link.ready.then((transport) => { resolve(transport); socket.close(); }, (e: Error) => fail(e.message));
      }
    });
    // Before the link is up the service is the only way to the host.
    socket.addEventListener('close', () => { if(!link) fail('The lobby service could not be reached.'); });
  });
}
