import type { Transport } from "@engine/multiplayer/transport/Transport";

/** Two linked ends in one process. Messages are copied and arrive on a later microtask, as on a real link. */
export class MemoryTransport implements Transport {
  isOpen = true;
  bufferedBytes = 0;
  onMessage?: (data: Uint8Array) => void;
  onClose?: (reason: string) => void;
  #peer!: MemoryTransport;

  static pair(): [MemoryTransport, MemoryTransport] {
    const a = new MemoryTransport();
    const b = new MemoryTransport();
    a.#peer = b;
    b.#peer = a;
    return [a, b];
  }

  send(data: Uint8Array): void {
    if(!this.isOpen) return;
    const copy = data.slice();
    const peer = this.#peer;
    queueMicrotask(() => {
      if(peer.isOpen) peer.onMessage?.(copy);
    });
  }

  close(reason = 'closed'): void {
    if(!this.isOpen) return;
    this.isOpen = false;
    this.onClose?.(reason);
    const peer = this.#peer;
    // After anything already sent, so a parting message is still read.
    queueMicrotask(() => {
      if(!peer.isOpen) return;
      peer.isOpen = false;
      peer.onClose?.(reason);
    });
  }
}
