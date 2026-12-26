import type { SharedEvent } from "@engine/multiplayer/shared/sharedEvents";

/** One thing the host keeps guests up to date on. */
export interface SharedTopic {
  key: string;
  kind: SharedEvent;
  /** Changes whenever guests need telling again. */
  mark: string;
  /** Builds the message for a guest who has the items in `known` and the companions in `present`. */
  encode(known: Map<number, string>, present: Set<number>): Uint8Array;
}

/** What one guest has been told, so only changes are sent. */
export class SharedView {
  #marks: Map<string, string>;
  /** Items this guest has, by id, with what they looked like when sent. */
  readonly items: Map<number, string>;
  /** Companions this guest has in the party, by id. */
  readonly companions: Set<number>;

  /** Starts from what the guest's snapshot already held. */
  constructor(marks: ReadonlyMap<string, string> = new Map(), items: ReadonlyMap<number, string> = new Map(), companions: Iterable<number> = []){
    this.#marks = new Map(marks);
    this.items = new Map(items);
    this.companions = new Set(companions);
  }

  copy(): SharedView {
    return new SharedView(this.#marks, this.items, this.companions);
  }

  update(topics: readonly SharedTopic[], send: (kind: SharedEvent, data: Uint8Array) => void): void {
    for(const topic of topics){
      if(this.#marks.get(topic.key) === topic.mark) continue;
      this.#marks.set(topic.key, topic.mark);
      send(topic.kind, topic.encode(this.items, this.companions));
    }
  }

  /** Sends these again even if nothing changed on the host; `withItems` when the guest has lost some. */
  forget(prefix = '', withItems = false): void {
    if(withItems){
      this.items.clear();
      this.companions.clear();
    }
    for(const key of [...this.#marks.keys()]) if(key.startsWith(prefix)) this.#marks.delete(key);
  }
}
