import type { Transport } from "@engine/multiplayer/transport/Transport";

type Packet =
  | { type: 'knock'; from: string }
  | { type: 'open'; to: string; from: string }
  | { type: 'data'; to: string; from: string; data: Uint8Array }
  | { type: 'close'; to: string; from: string; reason: string };

const CONNECT_TIMEOUT_MS = 5000;

/** Links two windows of one browser, with no network or server in between. */
export class WindowTransport implements Transport {
  isOpen = true;
  readonly bufferedBytes = 0;
  onMessage?: (data: Uint8Array) => void;
  onClose?: (reason: string) => void;

  private constructor(
    private channel: BroadcastChannel,
    private self: string,
    private peer: string,
    private release: () => void,
  ){}

  /** Waits for other windows to connect. Returns a function that stops waiting. */
  static listen(room: string, onLink: (transport: WindowTransport) => void): () => void {
    const channel = new BroadcastChannel(`multiplayer-${room}`);
    const links = new Map<string, WindowTransport>();
    channel.onmessage = ({ data }: MessageEvent<Packet>) => {
      if(data.type === 'knock'){
        if(links.has(data.from)) return;
        const link = new WindowTransport(channel, `host-${data.from}`, data.from, () => links.delete(data.from));
        links.set(data.from, link);
        onLink(link);
        channel.postMessage({ type: 'open', to: data.from, from: link.self } satisfies Packet);
        return;
      }
      links.get(data.from)?.receive(data);
    };
    return () => {
      for(const link of [...links.values()]) link.close('The host stopped');
      channel.close();
    };
  }

  static connect(room: string): Promise<WindowTransport> {
    const channel = new BroadcastChannel(`multiplayer-${room}`);
    const self = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        channel.close();
        reject(new Error('No game is being hosted in another window'));
      }, CONNECT_TIMEOUT_MS);
      let link: WindowTransport | undefined;
      channel.onmessage = ({ data }: MessageEvent<Packet>) => {
        if(data.type === 'knock' || data.to !== self) return;
        if(data.type === 'open' && !link){
          clearTimeout(timer);
          link = new WindowTransport(channel, self, data.from, () => channel.close());
          resolve(link);
          return;
        }
        link?.receive(data);
      };
      channel.postMessage({ type: 'knock', from: self } satisfies Packet);
    });
  }

  private receive(packet: Packet): void {
    if(!this.isOpen || packet.type === 'knock' || packet.to !== this.self || packet.from !== this.peer) return;
    if(packet.type === 'data') this.onMessage?.(packet.data);
    else if(packet.type === 'close') this.end(packet.reason);
  }

  private end(reason: string): void {
    if(!this.isOpen) return;
    this.isOpen = false;
    this.release();
    this.onClose?.(reason);
  }

  send(data: Uint8Array): void {
    if(this.isOpen) this.channel.postMessage({ type: 'data', to: this.peer, from: this.self, data } satisfies Packet);
  }

  close(reason = 'closed'): void {
    if(!this.isOpen) return;
    this.channel.postMessage({ type: 'close', to: this.peer, from: this.self, reason } satisfies Packet);
    this.end(reason);
  }
}
