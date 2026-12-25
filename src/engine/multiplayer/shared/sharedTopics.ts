import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { GFFObject } from "@core/resource/GFFObject";
import type { CombatRoundAction } from "@engine/combat/CombatRoundAction";
import type { DLGNode } from "@engine/dialog/DLGNode";
import { ConversationState } from "@core/enums/dialog/ConversationState";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";
import { encodeShared, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedBody, SharedItem, SharedQueueEntry } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedTopic } from "@engine/multiplayer/shared/SharedView";
import { GameState } from "@engine/runtime/GameState";

export const GEAR_SLOTS: readonly (keyof typeof ModuleCreatureArmorSlot)[] = [
  'HEAD', 'ARMOR', 'ARMS', 'RIGHTHAND', 'LEFTHAND', 'LEFTARMBAND', 'RIGHTARMBAND', 'IMPLANT', 'BELT', 'RIGHTHAND2', 'LEFTHAND2',
];

export function gearIn(creature: Creature, slot: keyof typeof ModuleCreatureArmorSlot): Item | undefined {
  return (creature.equipment as unknown as Record<string, Item | undefined>)[slot];
}

/** Everything about an item except how many there are. */
export function itemMark(item: Item): string {
  const parts = Object.values(item.upgradeItems ?? {}).map((part) => (part as Item | undefined)?.getTag?.() ?? '').join();
  return `${item.charges | 0}/${item.upgrades | 0}/${item.properties?.length ?? 0}/${parts}`;
}

function itemFile(item: Item): Uint8Array {
  const gff = new GFFObject();
  gff.FileType = 'UTI ';
  gff.RootNode = item.save();
  return gff.getExportBuffer();
}

export function shareItem(item: Item, known: Map<number, string>): SharedItem {
  const mark = itemMark(item);
  const has = known.get(item.id) === mark;
  known.set(item.id, mark);
  return { id: item.id, stack: item.getStackSize() | 0, data: has ? new Uint8Array(0) : itemFile(item) };
}

function gearTopic(creature: Creature): SharedTopic {
  const worn = GEAR_SLOTS.flatMap((slot) => {
    const item = gearIn(creature, slot);
    return item ? [{ slot, item }] : [];
  });
  return {
    key: `gear:${creature.id}`,
    kind: SharedEvent.Gear,
    mark: worn.map(({ slot, item }) => `${slot}=${item.id}:${itemMark(item)}`).join(),
    encode: (known) => encodeShared(SharedEvent.Gear, {
      creature: creature.id,
      slots: worn.map(({ slot, item }) => ({ slot: ModuleCreatureArmorSlot[slot], item: shareItem(item, known) })),
    }),
  };
}

function stockTopic(): SharedTopic {
  const { inventory } = GameState.InventoryManager;
  const { Gold, ChemicalCount, ComponentCount } = GameState.PartyManager;
  return {
    key: 'stock',
    kind: SharedEvent.Stock,
    mark: `${Gold}/${ChemicalCount}/${ComponentCount}|${inventory.map((i) => `${i.id}x${i.getStackSize()}:${itemMark(i)}`).join()}`,
    encode: (known) => encodeShared(SharedEvent.Stock, {
      gold: Gold, chemicals: ChemicalCount, components: ComponentCount,
      items: inventory.map((i) => shareItem(i, known)),
    }),
  };
}

function journalTopic(): SharedTopic {
  const entries = GameState.JournalManager.Entries.map((e) => ({
    plot: e.plot_id, state: e.state | 0, date: e.date >>> 0, time: e.time >>> 0,
  }));
  return {
    key: 'journal',
    kind: SharedEvent.Journal,
    mark: entries.map((e) => `${e.plot}=${e.state}`).join(),
    encode: () => encodeShared(SharedEvent.Journal, { entries }),
  };
}

/** How each side feels about the others, which decides who can be attacked. */
function reputationTopic(): SharedTopic {
  const sides = [...GameState.FactionManager.factions.values()].map((faction) => ({
    id: faction.id,
    towards: Array.from(faction.reputations, (r) => Math.max(0, Math.min(100, r?.reputation ?? 50)) | 0),
  }));
  return {
    key: 'reputation',
    kind: SharedEvent.Reputation,
    mark: sides.map((s) => `${s.id}:${s.towards.join()}`).join('|'),
    encode: () => encodeShared(SharedEvent.Reputation, { sides }),
  };
}

function experienceTopic(creature: Creature): SharedTopic {
  const experience = creature.experience >>> 0;
  return {
    key: `xp:${creature.id}`,
    kind: SharedEvent.Experience,
    mark: String(experience),
    encode: () => encodeShared(SharedEvent.Experience, { creature: creature.id, experience }),
  };
}

/** What every guest is told. Gear covers everyone in the area; the rest is the party's. */
export function commonTopics(): SharedTopic[] {
  const party = GameState.PartyManager.party.filter((c) => !!c);
  const others = GameState.module?.area?.creatures ?? [];
  return [
    stockTopic(),
    journalTopic(),
    reputationTopic(),
    ...party.map(experienceTopic),
    ...[...party, ...others].map(gearTopic),
  ];
}

/** The order numbers of queued actions, kept for as long as each action lives. */
export class QueueSerials {
  #serials = new WeakMap<CombatRoundAction, number>();
  #next = 1;

  of(action: CombatRoundAction): number {
    let serial = this.#serials.get(action);
    if(!serial) this.#serials.set(action, serial = this.#next++);
    return serial;
  }
}

/** A guest's own combat queue, for the icons above their portrait. */
export function queueTopic(creature: Creature, serials: QueueSerials): SharedTopic {
  const describe = (action: CombatRoundAction): SharedQueueEntry => ({
    serial: serials.of(action),
    type: action.actionType & 0xff,
    target: action.target?.id ?? 0,
    item: action.item?.id ?? 0,
    talent: action.spellId >= 0 ? action.spellId : action.featId,
  });
  const round = creature.combatRound;
  const body: SharedBody<SharedEvent.Queue> = {
    creature: creature.id,
    fighting: !!creature.clientCombatMode,
    current: round?.action ? [describe(round.action)] : [],
    entries: (round?.scheduledActionList ?? []).slice(0, 16).map(describe),
  };
  return {
    key: 'queue',
    kind: SharedEvent.Queue,
    mark: `${body.creature}/${body.fighting}/${body.current[0]?.serial ?? 0}/${body.entries.map((e) => e.serial).join()}`,
    encode: () => encodeShared(SharedEvent.Queue, body),
  };
}

/** Follows the host's conversation line by line. */
export class DialogWatcher {
  #line = 0;
  #entry?: DLGNode;

  topic(chooser: number): SharedTopic {
    const cutscene = GameState.CutsceneManager;
    const { dialog, currentEntry } = cutscene;
    const open = !!cutscene.active && !!dialog?.resref && !!(currentEntry ?? cutscene.lastDialogEntry);
    if(currentEntry && currentEntry !== this.#entry) this.#line++;
    this.#entry = currentEntry;
    const waiting = open && cutscene.state === ConversationState.WAITING_FOR_PC_CHOICE;
    const body: SharedBody<SharedEvent.Dialog> = {
      open,
      conversation: cutscene.conversationEpoch >>> 0,
      resref: open ? dialog.resref : '',
      owner: open ? cutscene.owner?.id ?? 0 : 0,
      listener: open ? cutscene.listener?.id ?? 0 : 0,
      chooser: open ? chooser : 0,
      line: open ? this.#line : 0,
      entry: open ? dialog.entryList.indexOf((currentEntry ?? cutscene.lastDialogEntry)!) : -1,
      waiting,
      replies: waiting ? cutscene.currentReplies.map((r) => dialog.replyList.indexOf(r)) : [],
    };
    return {
      key: 'dialog',
      kind: SharedEvent.Dialog,
      mark: open ? `${body.conversation}/${body.line}/${waiting}/${chooser}/${body.replies.join()}` : 'closed',
      encode: () => encodeShared(SharedEvent.Dialog, body),
    };
  }
}
