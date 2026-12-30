import { ByteReader } from "@engine/multiplayer/wire/ByteReader";
import { ByteWriter } from "@engine/multiplayer/wire/ByteWriter";
import { bytes, i32, struct, u32 } from "@engine/multiplayer/wire/codec";

/** What a guest can tell their character to do. Numbers are sent, so never reuse one. */
export enum OrderKind {
  Attack = 1,
  CastPower = 2,
  CastFromItem = 3,
  UseItemNow = 4,
  Equip = 5,
  Unequip = 6,
  SwitchWeapons = 7,
  OpenDoor = 8,
  CloseDoor = 9,
  UseObject = 10,
  Talk = 11,
  Unlock = 12,
  Lock = 13,
  DisarmMine = 14,
  RecoverMine = 15,
  FlagMine = 16,
  ExamineMine = 17,
  SetMine = 18,
  CutDoor = 19,
  Heal = 20,
  CounterPower = 21,
  Stealth = 22,
  Form = 23,
  /** Drop one queued combat action. */
  Cancel = 24,
  /** Leave combat and drop every queued action. */
  Disengage = 25,
  /** Empty the container this player has open. */
  TakeAll = 26,
  /** Put `value` of an item into the container this player has open. */
  GiveItem = 27,
  CloseContainer = 28,
  /** Pick a reply by its place in the list the host sent. */
  ChooseReply = 29,
  SkipLine = 30,
  AbortTalk = 31,
  /** This machine changed something it may not; send the party's things again. */
  Resync = 32,
  /** Buy one of an item from the store this player has open. */
  Buy = 33,
  Sell = 34,
  /** Take a new level; `data` holds the choices. */
  LevelUp = 35,
  /** Change what is fitted to an item; `data` holds the slots. */
  Upgrade = 36,
  /** Make the recipe in table row `value`: of chemicals when `extra` is 0, components when 1. */
  Craft = 37,
  /** Break one of an item down, into chemicals or components as for Craft. */
  Breakdown = 38,
  /** Take every level due with the recommended choices. */
  AutoLevelUp = 39,
  AskToSave = 40,
  /** Take one entry, whole, from the container this player has open. */
  TakeItem = 41,
  /** Hand `extra` of an item to player `value`. */
  Give = 42,
  /** Become a Jedi of class `value`, once the story has trained the player. */
  Train = 43,
  /** Pazaak: `value` is the move, `extra` the card in the hand and `item` how it is turned; `data` holds the side deck. */
  Pazaak = 44,
  /** Have the companion with number `value` in the party's open place, or nobody when it is -1. */
  PickCompanion = 45,
  /** Play `target`, the other of this player's two characters. */
  Play = 46,
  /** Hand `extra` credits to player `value`. */
  GiveCredits = 47,
  /** Do something with the player whose character is `target`; `data` names it. */
  PlayerAction = 48,
  /** Trading: `value` is the move, `item` the number of the trade and `extra` the revision agreed to; `data` holds the offer. */
  Trade = 49,
  /** Answer request number `item` of another player: `value` is 1 for yes. */
  Answer = 50,
  /** Challenge player `value` to Pazaak for `extra` credits. */
  Challenge = 51,
  /** Ask the host to take the party back to the ship, or wherever the map's button leads. */
  AskToLeave = 52,
  /** How `target` fights when left alone: `value` is from aiscripts.2da. */
  CombatScript = 53,
  /** This player has seen tutorial message `value`. */
  SawTip = 54,
  /** Go through `target`, an open door to another area. The character stops at it, so the host can't tell from where they stand. */
  Exit = 55,
  /** Ask the host to take the party to planet `value`, picked on the galaxy map this player has open. */
  Travel = 56,
  /** Build this player's own character anew, as offered to them; `data` holds the choices. */
  Respec = 57,
}

/** One instruction. Which fields matter depends on the kind; the rest stay 0. */
export interface Order {
  kind: OrderKind;
  /** Object id. */
  target: number;
  /** Object id of an item. */
  item: number;
  /** Feat, power, form, equipment slot, queue entry, or 0/1 for on/off. */
  value: number;
  /** Which of the item's powers to use. */
  extra: number;
  data: Uint8Array;
}

const NO_DATA = new Uint8Array(0);

export function makeOrder(kind: OrderKind, fields: Partial<Omit<Order, 'kind'>> = {}): Order {
  return { kind, target: 0, item: 0, value: 0, extra: 0, data: NO_DATA, ...fields };
}

const body = struct({ target: u32, item: u32, value: i32, extra: i32, data: bytes });

export function encodeOrder(order: Order): Uint8Array {
  const writer = new ByteWriter();
  body.write(writer, order);
  return writer.finish();
}

/** Undefined for a kind this build doesn't know. */
export function decodeOrder(kind: number, data: Uint8Array): Order | undefined {
  if(OrderKind[kind] === undefined) return undefined;
  return { kind, ...body.read(new ByteReader(data)) };
}
