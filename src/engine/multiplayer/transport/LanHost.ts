import type { Transport } from "@engine/multiplayer/transport/Transport";

/** What the desktop app offers for hosting on the local network. */
export interface LanBridge {
  /** Starts listening. Gives the addresses other computers can use. */
  listen(port: number, events: {
    opened(link: number): void;
    message(link: number, data: Uint8Array): void;
    /** Bytes that have left this computer. */
    sent(link: number, bytes: number): void;
    closed(link: number): void;
  }): Promise<string[]>;
  send(link: number, data: Uint8Array): void;
  close(link: number): void;
  stop(): void;
}

function lanBridge(): LanBridge | undefined {
  return (globalThis as { lanGames?: LanBridge }).lanGames;
}

class LanLink implements Transport {
  isOpen = true;
  bufferedBytes = 0;
  onMessage?: (data: Uint8Array) => void;
  onClose?: (reason: string) => void;

  constructor(private bridge: LanBridge, private link: number){}

  send(data: Uint8Array): void {
    if(!this.isOpen) return;
    this.bufferedBytes += data.length;
    this.bridge.send(this.link, data);
  }

  close(reason = 'closed'): void {
    if(!this.isOpen) return;
    this.bridge.close(this.link);
    this.end(reason);
  }

  end(reason: string): void {
    if(!this.isOpen) return;
    this.isOpen = false;
    this.onClose?.(reason);
  }
}

/** Takes players from the local network. A web page can't listen, so only the desktop app can host this way. */
export class LanHost {
  #links = new Map<number, LanLink>();

  private constructor(private bridge: LanBridge, readonly addresses: string[]){}

  static get isAvailable(): boolean {
    return !!lanBridge();
  }

  static async listen(port: number, onLink: (transport: Transport) => void): Promise<LanHost> {
    const bridge = lanBridge();
    if(!bridge) throw new Error('Only the desktop app can host on the local network');
    const addresses: string[] = [];
    const host = new LanHost(bridge, addresses);
    addresses.push(...await bridge.listen(port, {
      opened: (id) => {
        const link = new LanLink(bridge, id);
        host.#links.set(id, link);
        onLink(link);
      },
      message: (id, data) => host.#links.get(id)?.onMessage?.(data),
      sent: (id, bytes) => { const link = host.#links.get(id); if(link) link.bufferedBytes -= bytes; },
      closed: (id) => { host.#links.get(id)?.end('The connection was lost'); host.#links.delete(id); },
    }));
    return host;
  }

  stop(): void {
    this.bridge.stop();
    for(const link of [...this.#links.values()]) link.end('The host stopped');
    this.#links.clear();
  }
}
