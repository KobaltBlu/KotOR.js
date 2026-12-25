/**
 * A reliable, ordered link to one other player. WebSocket, WebRTC data channel,
 * browser window and in-memory links all look like this to the session.
 */
export interface Transport {
  readonly isOpen: boolean;
  /** Bytes queued but not yet handed to the network. */
  readonly bufferedBytes: number;
  onMessage?: (data: Uint8Array) => void;
  onClose?: (reason: string) => void;
  send(data: Uint8Array): void;
  close(reason?: string): void;
}
