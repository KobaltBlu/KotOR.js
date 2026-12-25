import { ProtocolError } from "@engine/multiplayer/wire/ProtocolError";

/** Every browser passes frames of this size between any two others. */
export const FRAME_BYTES = 16 * 1024;
const MAX_MESSAGE_BYTES = 16 * 1024 * 1024;
const LAST = 0;
const MORE = 1;

/** Cuts a message into frames a data channel can carry, each led by whether more follow. */
export function splitFrames(message: Uint8Array): Uint8Array[] {
  const frames: Uint8Array[] = [];
  let offset = 0;
  do{
    const part = message.subarray(offset, offset + FRAME_BYTES - 1);
    offset += part.length;
    const frame = new Uint8Array(part.length + 1);
    frame[0] = offset < message.length ? MORE : LAST;
    frame.set(part, 1);
    frames.push(frame);
  }while(offset < message.length);
  return frames;
}

/** Gives back each message once its last frame is in. */
export function joinFrames(): (frame: Uint8Array) => Uint8Array | undefined {
  let parts: Uint8Array[] = [];
  let bytes = 0;
  return (frame) => {
    if(!frame.length || frame[0] > MORE) throw new ProtocolError('Bad frame');
    const part = frame.subarray(1);
    bytes += part.length;
    if(bytes > MAX_MESSAGE_BYTES) throw new ProtocolError('Message too long');
    parts.push(part);
    if(frame[0] === MORE) return undefined;
    const whole = parts.length === 1 ? part : new Uint8Array(bytes);
    if(parts.length > 1){
      let at = 0;
      for(const p of parts){ whole.set(p, at); at += p.length; }
    }
    parts = [];
    bytes = 0;
    return whole;
  };
}
