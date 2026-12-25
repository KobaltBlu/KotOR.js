import type { AddressInfo } from "net";
import { networkInterfaces } from "os";
import { WebSocket, WebSocketServer } from "ws";

const MAX_LINKS = 8;
const MAX_LINKS_PER_ADDRESS = 4;
/** Guests only send orders and moves. */
const MAX_MESSAGE_BYTES = 256 * 1024;

export interface LanServerEvents {
  opened(link: number): void;
  message(link: number, data: Uint8Array): void;
  sent(link: number, bytes: number): void;
  closed(link: number): void;
}

/** Networks that exist only inside this computer, for virtual machines and containers. */
const isVirtual = (name: string, mac = '') => /^(vEthernet|docker|br-|virbr|vmnet|VMware|VirtualBox)/i.test(name) || mac.startsWith('0a:00:27');
const isHomeNetwork = (address: string) => /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(address);

/** This computer's addresses other computers can reach, home networks first. */
export function lanAddresses(interfaces = networkInterfaces()): string[] {
  return Object.entries(interfaces).flatMap(([name, list]) => (list ?? []).filter((i) => !isVirtual(name, i.mac)))
    .filter((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'))
    .map((i) => i.address)
    .sort((a, b) => +isHomeNetwork(b) - +isHomeNetwork(a));
}

/**
 * Passes messages between other computers and the game window. It never reads
 * them: the game checks each one, and lets nobody in unasked.
 */
export class LanServer {
  #links = new Map<number, WebSocket>();
  #next = 1;

  private constructor(private server: WebSocketServer, events: LanServerEvents){
    server.on('connection', (socket, request) => {
      const address = request.socket.remoteAddress;
      const same = [...server.clients].filter((c) => (c as { address?: string }).address === address).length;
      if(this.#links.size >= MAX_LINKS || same >= MAX_LINKS_PER_ADDRESS){
        socket.close(1013, 'Too many players');
        return;
      }
      (socket as { address?: string }).address = address;
      const link = this.#next++;
      this.#links.set(link, socket);
      socket.on('message', (data, isBinary) => { if(isBinary) events.message(link, new Uint8Array(data as Buffer)); });
      // A message over the limit is an error; the close that follows is enough.
      socket.on('error', () => undefined);
      socket.on('close', () => { this.#links.delete(link); events.closed(link); });
      this.#sent = events.sent;
      events.opened(link);
    });
  }

  #sent: LanServerEvents['sent'] = () => undefined;

  static listen(port: number, events: LanServerEvents): Promise<LanServer> {
    return new Promise((resolve, reject) => {
      const server = new WebSocketServer({ port, maxPayload: MAX_MESSAGE_BYTES });
      server.once('error', reject);
      server.once('listening', () => { server.off('error', reject); server.on('error', console.error); resolve(new LanServer(server, events)); });
    });
  }

  get port(): number {
    return (this.server.address() as AddressInfo).port;
  }

  send(link: number, data: Uint8Array): void {
    this.#links.get(link)?.send(data, () => this.#sent(link, data.length));
  }

  close(link: number): void {
    this.#links.get(link)?.close(1000);
  }

  stop(): void {
    for(const socket of this.#links.values()) socket.close(1000);
    this.server.close();
  }
}
