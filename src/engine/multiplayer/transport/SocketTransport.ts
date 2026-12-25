import type { Transport } from "@engine/multiplayer/transport/Transport";

const CONNECT_TIMEOUT_MS = 8000;
export const LAN_PORT = 27960;

/** "192.168.1.5", "192.168.1.5:28000" or "my-pc" as a socket address; undefined when it is none of these. */
export function lanAddressUrl(address: string): string | undefined {
  const match = /^([a-z0-9.-]+|\[[0-9a-f:]+\])(?::(\d{1,5}))?$/i.exec(address.trim());
  if(!match) return undefined;
  const port = match[2] ? +match[2] : LAN_PORT;
  return port > 0 && port < 65536 ? `ws://${match[1]}:${port}/` : undefined;
}

/** A guest's link to a host on the same network. */
export class SocketTransport implements Transport {
  onMessage?: (data: Uint8Array) => void;
  onClose?: (reason: string) => void;
  #closed = false;

  private constructor(private socket: WebSocket){
    socket.onmessage = ({ data }) => { if(data instanceof ArrayBuffer) this.onMessage?.(new Uint8Array(data)); };
    socket.onclose = ({ reason }) => this.#end(reason || 'The connection was lost');
  }

  static connect(url: string): Promise<SocketTransport> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      socket.binaryType = 'arraybuffer';
      const fail = () => { clearTimeout(timer); socket.onclose = null; socket.close(); reject(new Error('No game answered at that address')); };
      const timer = setTimeout(fail, CONNECT_TIMEOUT_MS);
      socket.onerror = socket.onclose = fail;
      socket.onopen = () => {
        clearTimeout(timer);
        socket.onerror = null;
        resolve(new SocketTransport(socket));
      };
    });
  }

  get isOpen(): boolean {
    return this.socket.readyState === WebSocket.OPEN;
  }

  get bufferedBytes(): number {
    return this.socket.bufferedAmount;
  }

  #end(reason: string): void {
    if(this.#closed) return;
    this.#closed = true;
    this.onClose?.(reason);
  }

  send(data: Uint8Array): void {
    if(this.isOpen) this.socket.send(data as Uint8Array<ArrayBuffer>);
  }

  close(reason = 'closed'): void {
    if(this.#closed) return;
    this.socket.close(1000);
    this.#end(reason);
  }
}
