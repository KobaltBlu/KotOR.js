import { PAZAAK_BOARD, PAZAAK_NEWS } from "@engine/multiplayer/pazaak/pazaakBoard";
import { PLAYER_ACTIONS } from "@engine/multiplayer/player-actions/playerAction";
import { PLAYER_NEWS, REQUEST, WAGER_PROMPT } from "@engine/multiplayer/player-actions/playerRequest";
import { OFFERED_ITEMS } from "@engine/multiplayer/trade/tradeTypes";
import { bool, bytes, f32, i32, list, struct, text, u16, u32, u8 } from "@engine/multiplayer/wire/codec";
import type { Codec, CodecValue } from "@engine/multiplayer/wire/codec";
import { ByteReader } from "@engine/multiplayer/wire/ByteReader";
import { ByteWriter } from "@engine/multiplayer/wire/ByteWriter";

/** Things guests are told that are not objects in the area. Sent, so never reuse a number. */
export enum SharedEvent {
  Queue = 1,
  Gear = 2,
  Stock = 3,
  Container = 4,
  Journal = 5,
  Experience = 6,
  Dialog = 7,
  Bark = 8,
  Reputation = 9,
  /** Opens a menu, or brings the store in it up to date. */
  Screen = 10,
  /** A party member's level, skills, feats and powers. */
  Growth = 11,
  /** How fast something moves, and the visuals that stay on it. */
  Looks = 12,
  /** A visual that plays once, or one set down at a place. */
  Flash = 13,
  /** A shot in flight. */
  Bolt = 14,
  /** Someone starts a power, or throws or uses an item. */
  Cast = 15,
  /** A held throw is let go, or a cast is broken off. */
  CastChange = 16,
  /** Why the world stands still for longer than a pause. */
  Away = 17,
  /** Another player handed this one something. */
  Gift = 18,
  /** The credits roll. */
  Credits = 19,
  /** A game of Pazaak, as this player sees it. */
  Pazaak = 20,
  /** A sound or a message from that game. */
  PazaakNews = 21,
  /** The host left a place in the party for this player to fill. */
  OpenPlace = 22,
  /** The companions in the party. */
  Party = 23,
  /** Whether a companion can be picked. */
  Roster = 24,
  /** What this player can do with the others. */
  PlayerActions = 25,
  /** The trade this player is in, as they see it. */
  Trade = 26,
  /** How something between players went. */
  PlayerNews = 27,
  /** What another player asks this one. */
  Request = 28,
  /** Pick a wager for a challenge. */
  PickWager = 29,
  /** What raises or lowers a party member's numbers for now. */
  Effects = 30,
  /** The area's map, and whether the party can leave. */
  Area = 31,
  /** A line for the messages screen. */
  Log = 32,
  /** How much each companion is swayed (TSL). */
  Influence = 33,
  /** A companion was swayed just now, which players are told of. */
  InfluenceChange = 34,
  /** A companion plays the main character's part from here on. */
  StandIn = 35,
  /** The words scripts have put in place of <CUSTOM0> and the like. */
  Tokens = 36,
  /** Whether gear can be changed in this area. */
  Restricted = 37,
  /** How a script has faded the screen. */
  Fade = 38,
  /** A line of the talk table that a script put on screen. */
  BarkLine = 39,
  /** A tutorial message came up. */
  Tip = 40,
  /** The tutorial messages this guest has seen. */
  SeenTips = 41,
  /** A melee blow landed. */
  Hit = 42,
  /** Something made a sound. */
  Sound = 43,
  /** Damage, healing or a miss, for the text that floats over a fight. */
  Float = 44,
  /** The area's music and background sound. */
  AreaSound = 45,
  /** The sound objects in the area. */
  SoundObjects = 46,
  /** The animations scripts have started on rooms. */
  Rooms = 47,
  /** The full-screen look a script has switched on. */
  VideoEffect = 48,
  /** A script keeps players from using things for a moment. */
  NoClicks = 49,
  /** A script's message box (TSL). */
  MessageBox = 50,
  /** A script shows what a datapad says (TSL). */
  Datapad = 51,
  /** This player got or lost credits or an item. */
  BagNews = 52,
  /** This player may start their character over, for credits. */
  Respec = 53,
}

export enum FadeKind {
  Clear = 0,
  ToColor = 1,
  FromColor = 2,
}

export enum AwayReason {
  Back = 0,
  Minigame = 1,
  Pazaak = 2,
  Defeated = 3,
  /** The story is over and the host is back in the main menu. */
  Ended = 4,
}

export enum FlashPlace {
  OnObject = 0,
  AtPlace = 1,
  /** The mark a missed shot leaves. */
  Ground = 2,
}

/** `data` is empty when the guest already has this item as it is now. */
const item = struct({ id: u32, stack: u16, data: bytes });
const queueEntry = struct({ serial: u32, type: u8, target: u32, item: u32, talent: i32 });

export const SHARED_CODECS = {
  [SharedEvent.Queue]: struct({ creature: u32, fighting: bool, current: list(queueEntry, 1), entries: list(queueEntry, 16) }),
  [SharedEvent.Gear]: struct({ creature: u32, slots: list(struct({ slot: u32, item }), 32) }),
  [SharedEvent.Stock]: struct({ gold: u32, chemicals: u32, components: u32, items: list(item, 8192) }),
  [SharedEvent.Container]: struct({ object: u32, open: bool, items: list(item, 1024) }),
  [SharedEvent.Journal]: struct({ entries: list(struct({ plot: text(256), state: i32, date: u32, time: u32 }), 1024) }),
  [SharedEvent.Experience]: struct({ creature: u32, experience: u32 }),
  [SharedEvent.Dialog]: struct({
    open: bool, conversation: u32, resref: text(32), owner: u32, listener: u32,
    /** Whose private conversation it is, by object id; 0 when it is everyone's. */
    speaker: u32,
    line: u32, entry: i32, waiting: bool, replies: list(u16, 256),
    /** Everyone picks a reply and rolls for it. */
    voting: bool,
    /** Left to pick in; 0 before the first pick. */
    seconds: f32,
    voters: list(struct({ player: u8, picked: bool }), 16),
    /** Who wants to skip this line, and who wants to end the conversation. */
    skips: list(u8, 16), leaves: list(u8, 16),
    /** The replies on offer that cost credits, and the only player who can pick those; -1 when they have left. */
    costly: list(u8, 256), payer: i32,
    /** The area camera the scene is seen from, which a script may have picked; -1 for none. */
    camera: i32,
  }),
  [SharedEvent.Bark]: struct({ resref: text(32), entry: i32, screenX: i32, screenY: i32 }),
  [SharedEvent.Screen]: struct({
    screen: u8, open: bool, target: u32, markUp: i32, markDown: i32, noCreate: bool, noUpgrade: bool, recipes: text(32),
    stock: list(item, 1024),
    /** Items in it that never run out. */
    endless: list(u32, 1024),
    /** Which planets are on the galaxy map and can be picked, as a save has them, and the one picked. */
    planets: u32, planet: i32,
  }),
  [SharedEvent.Growth]: struct({ creature: u32, data: bytes }),
  [SharedEvent.Looks]: struct({
    object: u32, speed: f32,
    lasting: list(struct({ id: u32, type: u8, row: i32, node: i32, missed: bool, hook: text(64), caster: u32 }), 64),
  }),
  [SharedEvent.Flash]: struct({
    place: u8, object: u32, row: i32, hook: text(64), caster: u32, durationType: u8, seconds: f32, x: f32, y: f32, z: f32,
  }),
  [SharedEvent.Bolt]: struct({
    shooter: u32, offHand: bool, flightMs: f32, x: f32, y: f32, z: f32,
    /** Whom it was meant for, how that went, and how long it flies on after they turn it. */
    defender: u32, result: u8, onwardMs: f32,
  }),
  [SharedEvent.Hit]: struct({ attacker: u32, target: u32, result: u8, weapon: u8 }),
  [SharedEvent.Sound]: struct({ object: u32, heardAs: u8, resref: text(32) }),
  [SharedEvent.Float]: struct({ target: u32, what: u8, source: u32, amount: i32 }),
  [SharedEvent.Cast]: struct({
    serial: u32, caster: u32, target: u32, spell: i32, x: f32, y: f32, z: f32,
    conjureMs: f32, castMs: f32, path: i32, held: bool, landing: bool, models: list(text(32), 8),
  }),
  [SharedEvent.CastChange]: struct({ serial: u32, stopped: bool, flightMs: f32 }),
  [SharedEvent.Gift]: struct({ from: text(64), item: text(256) }),
  [SharedEvent.Credits]: struct({ isTransparent: bool, music: text(16) }),
  [SharedEvent.Pazaak]: PAZAAK_BOARD,
  [SharedEvent.PazaakNews]: PAZAAK_NEWS,
  /** `isLeaving` when the story waits for an answer; `taken` are the companions the host has. */
  [SharedEvent.OpenPlace]: struct({ isLeaving: bool, taken: list(u8, 8) }),
  /** `data` is empty for those the guest already has. */
  [SharedEvent.Party]: struct({ members: list(struct({ id: u32, npcId: u8, data: bytes }), 8) }),
  [SharedEvent.StandIn]: struct({ id: u32, npcId: u8, data: bytes }),
  [SharedEvent.Roster]: struct({ npcId: u8, isAvailable: bool, isSelectable: bool, data: bytes }),
  [SharedEvent.PlayerActions]: PLAYER_ACTIONS,
  /** `theirs` holds what the other offers, each with the number they offer of it. */
  [SharedEvent.Trade]: struct({
    stage: u8, serial: u32, partner: text(64), revision: u32, edit: u32, items: OFFERED_ITEMS, credits: u32, accepted: bool,
    theirs: list(item, 1024), theirCredits: u32, theyAccepted: bool,
  }),
  [SharedEvent.PlayerNews]: PLAYER_NEWS,
  [SharedEvent.Request]: REQUEST,
  [SharedEvent.PickWager]: WAGER_PROMPT,
  [SharedEvent.Effects]: struct({ creature: u32, effects: list(struct({ id: u32, type: u8, spell: i32, numbers: list(i32, 8) }), 256) }),
  [SharedEvent.Area]: struct({
    isClosed: bool, hasNoMap: bool, hasNoTransit: bool, offersReturn: bool, returnName: i32, returnQuestion: i32,
    notes: list(struct({ id: u32, isOn: bool }), 1024), explored: bytes,
  }),
  [SharedEvent.Log]: struct({ list: u8, speaker: text(256), words: text(), color: u32, type: u32 }),
  [SharedEvent.Influence]: struct({ values: list(struct({ npcId: u8, value: i32 }), 32) }),
  [SharedEvent.InfluenceChange]: struct({ npcId: u8, isGain: bool }),
  [SharedEvent.Tokens]: struct({ tokens: list(struct({ id: i32, words: text() }), 4096) }),
  [SharedEvent.Restricted]: struct({ isOn: bool }),
  /** `holds` when only a script's fade in can lift it. */
  [SharedEvent.Fade]: struct({ kind: u8, wait: f32, seconds: f32, r: f32, g: f32, b: f32, holds: bool }),
  [SharedEvent.BarkLine]: struct({ strRef: i32 }),
  [SharedEvent.Tip]: struct({ id: i32 }),
  [SharedEvent.SeenTips]: struct({ ids: list(i32, 1024) }),
  [SharedEvent.AreaSound]: struct({
    music: bool, battle: bool, ambient: bool, musicDay: i32, musicNight: i32, musicBattle: i32, ambientDay: i32, ambientNight: i32,
  }),
  /** `plays` goes up each time one is played, and starts over at 65536. */
  [SharedEvent.SoundObjects]: struct({ sounds: list(struct({ id: u32, isOn: bool, plays: u16, volume: u8, x: f32, y: f32, z: f32 }), 4096) }),
  [SharedEvent.Rooms]: struct({ rooms: list(struct({ name: text(64), clips: list(u16, 64) }), 1024) }),
  [SharedEvent.VideoEffect]: struct({ row: i32 }),
  [SharedEvent.NoClicks]: struct({ seconds: f32 }),
  [SharedEvent.MessageBox]: struct({ strRef: i32, icon: text(64) }),
  [SharedEvent.Datapad]: struct({ item }),
  [SharedEvent.BagNews]: struct({ update: u8, value: i32, name: text(256) }),
  [SharedEvent.Respec]: struct({ fee: i32, hero: bytes }),
  [SharedEvent.Away]: struct({ reason: u8 }),
  [SharedEvent.Reputation]: struct({ sides: list(struct({ id: u32, towards: list(u8, 256) }), 256) }),
} satisfies Record<SharedEvent, Codec<any>>;

export type SharedBody<K extends SharedEvent> = CodecValue<(typeof SHARED_CODECS)[K]>;
export type SharedItem = CodecValue<typeof item>;
export type SharedQueueEntry = CodecValue<typeof queueEntry>;

export function encodeShared<K extends SharedEvent>(kind: K, body: SharedBody<K>): Uint8Array {
  const writer = new ByteWriter();
  (SHARED_CODECS[kind] as Codec<SharedBody<K>>).write(writer, body);
  return writer.finish();
}

export function decodeShared<K extends SharedEvent>(kind: K, data: Uint8Array): SharedBody<K> {
  return (SHARED_CODECS[kind] as Codec<SharedBody<K>>).read(new ByteReader(data));
}
