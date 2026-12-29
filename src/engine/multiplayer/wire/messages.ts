import { bool, bytes, f32, list, struct, text, u16, u32, u8 } from "@engine/multiplayer/wire/codec";
import type { Codec, CodecValue } from "@engine/multiplayer/wire/codec";
import { ByteReader } from "@engine/multiplayer/wire/ByteReader";
import { ByteWriter } from "@engine/multiplayer/wire/ByteWriter";
import { MessageKind } from "@engine/multiplayer/wire/MessageKind";
import { ProtocolError } from "@engine/multiplayer/wire/ProtocolError";

export const MAX_NAME_BYTES = 64;
export const MAX_CHAT_BYTES = 512;
export const MAX_PLACE_BYTES = 256;
const ABILITY_COUNT = 6;
const SKILL_COUNT = 8;

/** A character as the lobby shows it. Without a name there is none yet. */
const heroLook = struct({
  name: text(MAX_NAME_BYTES),
  classId: u8,
  level: u8,
  portrait: text(32),
  /** They were in this campaign before, and get this character back. */
  isReturning: bool,
});

const campaign = struct({
  /** A `CampaignKind`. */
  kind: u8,
  /** What the save calls the area, as in "Dantooine - Courtyard". */
  place: text(MAX_PLACE_BYTES),
  title: text(MAX_PLACE_BYTES),
  secondsPlayed: u32,
  /** Unix time in seconds. */
  savedAt: u32,
  /** The game's own picture of the area, for when the save has none. */
  art: text(32),
  /** Number of the picture that was sent along; 0 without one. */
  picture: u32,
});

const player = struct({
  id: u8,
  name: text(MAX_NAME_BYTES),
  isHost: bool,
  ready: bool,
  connected: bool,
  /** Object id of the party member this player controls; 0 when none is assigned. */
  creatureId: u32,
  /** Everyone this player may play: their hero, and a companion if they have one. */
  characters: list(u32, 2),
  isMaking: bool,
  hero: heroLook,
});

/** The body layout of every message kind. */
export const MESSAGE_CODECS = {
  [MessageKind.Hello]: struct({
    gameKey: text(16),
    /** The game files that both need, as `packNames` writes them. */
    files: bytes,
    playerName: text(MAX_NAME_BYTES),
    /** Tells this player from others, whatever name they use. */
    playerKey: text(64),
    /** From an earlier Welcome, to take the same place again after a dropped link. */
    rejoinToken: text(64),
  }),
  [MessageKind.Asking]: struct({ hostName: text(MAX_NAME_BYTES) }),
  [MessageKind.Welcome]: struct({ playerId: u8, rejoinToken: text(64) }),
  [MessageKind.Refused]: struct({ reason: u8, detail: text(256) }),
  [MessageKind.Lobby]: struct({
    /** The code to come back with after a lost link; empty when the game has none. */
    invite: text(16),
    guestsMayPause: bool,
    /** A `HostStage`. */
    stage: u8,
    /** The area the host is loading, for its load screen. */
    area: text(32),
    players: list(player, 16),
    campaign,
  }),
  [MessageKind.SetReady]: struct({ ready: bool }),
  [MessageKind.Chat]: struct({ playerId: u8, text: text(MAX_CHAT_BYTES) }),
  [MessageKind.SnapshotStart]: struct({ transferId: u32, totalBytes: u32, checksum: u32 }),
  [MessageKind.SnapshotChunk]: struct({ transferId: u32, offset: u32, data: bytes }),
  [MessageKind.SaveStart]: struct({ transferId: u32, totalBytes: u32, checksum: u32 }),
  [MessageKind.SaveChunk]: struct({ transferId: u32, offset: u32, data: bytes }),
  [MessageKind.ModsStart]: struct({ transferId: u32, totalBytes: u32, checksum: u32 }),
  [MessageKind.ModsChunk]: struct({ transferId: u32, offset: u32, data: bytes }),
  [MessageKind.PictureStart]: struct({ transferId: u32, totalBytes: u32, checksum: u32 }),
  [MessageKind.PictureChunk]: struct({ transferId: u32, offset: u32, data: bytes }),
  [MessageKind.Movie]: struct({
    serial: u32, name: text(64), skippable: bool, playing: bool,
    audience: list(u8, 16), done: list(u8, 16), skips: list(u8, 16),
  }),
  [MessageKind.MovieAnswer]: struct({ serial: u32, skip: bool }),
  /** `reason` says what was wrong with the last one, if there was one. */
  [MessageKind.HeroAsked]: struct({ reason: text(256) }),
  /** What the guest picked; the host works out the character from it. */
  [MessageKind.Hero]: struct({
    /** The place on the class screen, which stands for a class and a sex. */
    slot: u8,
    portrait: u16,
    name: text(MAX_NAME_BYTES),
    abilities: list(u8, ABILITY_COUNT),
    skills: list(u8, SKILL_COUNT),
    feats: list(u16, 64),
  }),
  [MessageKind.MakingHero]: struct({ open: bool }),
  [MessageKind.SnapshotLoaded]: struct({ transferId: u32 }),
  [MessageKind.World]: struct({ snapshotId: u32, time: f32, records: bytes }),
  [MessageKind.Move]: struct({
    snapshotId: u32,
    input: u32,
    x: f32,
    y: f32,
    z: f32,
    facing: f32,
    moving: bool,
    pose: u16,
    pace: f32,
  }),
  [MessageKind.MoveResult]: struct({ snapshotId: u32, input: u32, corrected: bool, x: f32, y: f32, z: f32, facing: f32 }),
  [MessageKind.Command]: struct({ snapshotId: u32, commandId: u32, type: u16, body: bytes }),
  [MessageKind.CommandRefused]: struct({ commandId: u32, reason: text(256) }),
  [MessageKind.PauseRequest]: struct({ paused: bool }),
  [MessageKind.Pause]: struct({ paused: bool, reason: u8 }),
  [MessageKind.WorldEvent]: struct({ snapshotId: u32, type: u16, body: bytes }),
  [MessageKind.Ping]: struct({ stamp: u32 }),
  [MessageKind.Pong]: struct({ stamp: u32 }),
  [MessageKind.Bye]: struct({ reason: text(256) }),
} satisfies Record<MessageKind, Codec<any>>;

export type MessageBody<K extends MessageKind> = CodecValue<(typeof MESSAGE_CODECS)[K]>;
export type PlayerEntry = CodecValue<typeof player>;
export type HeroLook = CodecValue<typeof heroLook>;
export type CampaignInfo = CodecValue<typeof campaign>;
export type HeroChoices = MessageBody<MessageKind.Hero>;
export type LobbyBody = MessageBody<MessageKind.Lobby>;

export function encodeBody<K extends MessageKind>(kind: K, body: MessageBody<K>): Uint8Array {
  const writer = new ByteWriter();
  (MESSAGE_CODECS[kind] as Codec<MessageBody<K>>).write(writer, body);
  return writer.finish();
}

export function decodeBody<K extends MessageKind>(kind: K, body: Uint8Array): MessageBody<K> {
  const codec = MESSAGE_CODECS[kind] as Codec<MessageBody<K>> | undefined;
  if(!codec) throw new ProtocolError(`Unknown message kind ${kind}`);
  return codec.read(new ByteReader(body));
}

/** Cuts text to a byte limit without splitting a character. */
export function clipText(value: string, maxBytes: number): string {
  const encoder = new TextEncoder();
  let clipped = '';
  let used = 0;
  for(const char of value){
    used += encoder.encode(char).length;
    if(used > maxBytes) break;
    clipped += char;
  }
  return clipped;
}
