import type { Transport } from "@engine/multiplayer/transport/Transport";
import { joinFrames, splitFrames } from "@engine/multiplayer/transport/peerFrames";

const CONNECT_TIMEOUT_MS = 30000;
/** Short losses of the route mend themselves; longer ones count as gone. */
const LOST_AFTER_MS = 15000;

/** What one side tells the other, through the lobby service, to find a direct route. */
export type PeerSignal = { description: RTCSessionDescriptionInit } | { candidate: RTCIceCandidateInit };

/** A direct link between two players over the internet. */
export class PeerTransport implements Transport {
  onMessage?: (data: Uint8Array) => void;
  onClose?: (reason: string) => void;
  #closed = false;
  #join = joinFrames();
  #lost?: ReturnType<typeof setTimeout>;

  private constructor(private peer: RTCPeerConnection, private channel: RTCDataChannel){
    channel.onmessage = ({ data }) => {
      try{
        const whole = this.#join(new Uint8Array(data as ArrayBuffer));
        if(whole) this.onMessage?.(whole);
      }catch(e){
        console.warn('Multiplayer: dropping the link,', e);
        this.close('Unreadable message');
      }
    };
    channel.onclose = () => this.#end('The connection was lost');
    peer.onconnectionstatechange = () => {
      clearTimeout(this.#lost);
      if(peer.connectionState === 'failed') this.#end('The connection was lost');
      else if(peer.connectionState === 'disconnected') this.#lost = setTimeout(() => this.#end('The connection was lost'), LOST_AFTER_MS);
    };
  }

  /**
   * Starts a link. Pass the other side's signals to `receive`; `ready` gives the
   * transport once it is open. The side that joins makes the offer.
   */
  static start(offers: boolean, iceServers: RTCIceServer[], signal: (message: PeerSignal) => void): {
    ready: Promise<PeerTransport>;
    receive(message: PeerSignal): Promise<void>;
    cancel(): void;
  } {
    const peer = new RTCPeerConnection({ iceServers });
    const early: RTCIceCandidateInit[] = [];
    let cancel = () => {};
    const ready = new Promise<PeerTransport>((resolve, reject) => {
      const timer = setTimeout(() => cancel(), CONNECT_TIMEOUT_MS);
      cancel = () => {
        clearTimeout(timer);
        peer.close();
        reject(new Error('No direct route to the other player was found. One of your networks may be blocking it.'));
      };
      const use = (channel: RTCDataChannel) => {
        channel.binaryType = 'arraybuffer';
        const open = () => { clearTimeout(timer); resolve(new PeerTransport(peer, channel)); };
        if(channel.readyState === 'open') open();
        else channel.onopen = open;
      };
      peer.onconnectionstatechange = () => { if(peer.connectionState === 'failed') cancel(); };
      peer.onicecandidate = ({ candidate }) => { if(candidate) signal({ candidate: candidate.toJSON() }); };
      if(offers) use(peer.createDataChannel('game'));
      else peer.ondatachannel = ({ channel }) => use(channel);
    });
    if(offers) void (async () => {
      await peer.setLocalDescription();
      if(peer.localDescription) signal({ description: peer.localDescription.toJSON() });
    })().catch(() => cancel());
    return {
      ready,
      cancel: () => cancel(),
      receive: async (message) => {
        if('candidate' in message){
          if(peer.remoteDescription) await peer.addIceCandidate(message.candidate);
          else early.push(message.candidate);
          return;
        }
        await peer.setRemoteDescription(message.description);
        for(const candidate of early.splice(0)) await peer.addIceCandidate(candidate);
        if(message.description.type !== 'offer') return;
        await peer.setLocalDescription();
        if(peer.localDescription) signal({ description: peer.localDescription.toJSON() });
      },
    };
  }

  get isOpen(): boolean {
    return !this.#closed && this.channel.readyState === 'open';
  }

  get bufferedBytes(): number {
    return this.channel.bufferedAmount;
  }

  send(data: Uint8Array): void {
    if(!this.isOpen) return;
    for(const frame of splitFrames(data)) this.channel.send(frame as Uint8Array<ArrayBuffer>);
  }

  #end(reason: string): void {
    if(this.#closed) return;
    this.#closed = true;
    clearTimeout(this.#lost);
    this.peer.close();
    this.onClose?.(reason);
  }

  close(reason = 'closed'): void {
    if(this.#closed) return;
    this.#closed = true;
    clearTimeout(this.#lost);
    // Closing at once would drop a goodbye that is still queued.
    this.channel.close();
    setTimeout(() => this.peer.close(), 1000);
    this.onClose?.(reason);
  }
}
