import { GFFObject } from "@core/resource/GFFObject";
import {
  createEmptyDocument,
  createLink,
  createNode,
  createScriptParams,
  type DLGNodeKind,
  type ForgeDLGAnim,
  type ForgeDLGDocument,
  type ForgeDLGLink,
  type ForgeDLGNode,
  type ForgeDLGScriptParams,
  type ForgeDLGStunt,
} from "@apps/forge/dlg/ForgeDLGTypes";
import { cloneLocString } from "@apps/forge/dlg/dlgLocString";
import { exportDlgGff, parseDlgGff } from "@apps/forge/dlg/dlgGffIO";
import { isTslForgeGame } from "@apps/forge/dlg/dlgGame";

/**
 * Editable conversation document. Stable node ids; GFF indexes remapped on export.
 *
 * @file ForgeDLG.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

function cloneParams(src: ForgeDLGScriptParams): ForgeDLGScriptParams {
  return {
    not: src.not,
    param1: src.param1,
    param2: src.param2,
    param3: src.param3,
    param4: src.param4,
    param5: src.param5,
    string: src.string,
  };
}

function cloneLink(src: ForgeDLGLink): ForgeDLGLink {
  return {
    id: src.id,
    targetId: src.targetId,
    unresolvedIndex: src.unresolvedIndex,
    active: src.active,
    active2: src.active2,
    logic: src.logic,
    params: cloneParams(src.params),
    params2: cloneParams(src.params2),
    isChild: src.isChild,
    comment: src.comment,
    plainComment: src.plainComment,
    source: src.source,
  };
}

function cloneAnim(src: ForgeDLGAnim): ForgeDLGAnim {
  return { animation: src.animation, participant: src.participant };
}

function cloneNode(src: ForgeDLGNode): ForgeDLGNode {
  return {
    ...src,
    text: cloneLocString(src.text),
    scriptParams: cloneParams(src.scriptParams),
    script2Params: cloneParams(src.script2Params),
    fadeColor: { r: src.fadeColor.r, g: src.fadeColor.g, b: src.fadeColor.b },
    animations: src.animations.map(cloneAnim),
    links: src.links.map(cloneLink),
  };
}

function applyDocument(target: ForgeDLG, src: ForgeDLGDocument): void {
  target.conversationType = src.conversationType;
  target.computerType = src.computerType;
  target.voId = src.voId;
  target.cameraModel = src.cameraModel;
  target.endConversation = src.endConversation;
  target.endConverAbort = src.endConverAbort;
  target.ambientTrack = src.ambientTrack;
  target.animatedCut = src.animatedCut;
  target.skippable = src.skippable;
  target.delayEntry = src.delayEntry;
  target.delayReply = src.delayReply;
  target.unequipItems = src.unequipItems;
  target.unequipHeadItem = src.unequipHeadItem;
  target.alienRaceOwner = src.alienRaceOwner;
  target.recordNoVO = src.recordNoVO;
  target.oldHitCheck = src.oldHitCheck;
  target.postProcOwner = src.postProcOwner;
  target.stuntList = src.stuntList.map((s) => ({ ...s }));
  target.entries = src.entries.map(cloneNode);
  target.replies = src.replies.map(cloneNode);
  target.startingLinks = src.startingLinks.map(cloneLink);
  target.k2Present = src.k2Present;
  target.idSeq = src.idSeq;
  target.source = src.source;
  target.rebuildIndex();
}

/** A line and the lines that belong under it, apart from any conversation. */
export interface ForgeDLGBranch {
  /** The copied line first. */
  nodes: ForgeDLGNode[];
  /** The link the line belongs to, with its conditions, when it has one. */
  link?: ForgeDLGLink;
}

export class ForgeDLG implements ForgeDLGDocument {
  conversationType = 0;
  computerType = 0;
  voId = "";
  cameraModel = "";
  endConversation = "";
  endConverAbort = "";
  ambientTrack = "";
  animatedCut = 0;
  skippable = 1;
  delayEntry = 0xffffffff;
  delayReply = 0xffffffff;
  unequipItems = 0;
  unequipHeadItem = 0;
  alienRaceOwner = 0;
  recordNoVO = 0;
  oldHitCheck = 0;
  postProcOwner = 0;
  stuntList: ForgeDLGStunt[] = [];
  entries: ForgeDLGNode[] = [];
  replies: ForgeDLGNode[] = [];
  startingLinks: ForgeDLGLink[] = [];
  k2Present = false;
  idSeq = 0;
  source?: ForgeDLGDocument["source"];

  private nodeIndex = new Map<string, ForgeDLGNode>();
  private numbers = new Map<string, number>();

  static fromGFF(gff: GFFObject): ForgeDLG {
    const dlg = new ForgeDLG();
    applyDocument(dlg, parseDlgGff(gff, isTslForgeGame()));
    dlg.rebuildIndex();
    return dlg;
  }

  static fromBuffer(buffer?: Uint8Array): ForgeDLG {
    if (buffer instanceof Uint8Array && buffer.length >= GFFObject.HEADER_SIZE) {
      return ForgeDLG.fromGFF(new GFFObject(buffer));
    }
    return ForgeDLG.createUntitled();
  }

  static createUntitled(k2?: boolean): ForgeDLG {
    const dlg = new ForgeDLG();
    applyDocument(dlg, createEmptyDocument());
    dlg.k2Present = k2 ?? isTslForgeGame();
    const entry = dlg.addEntry();
    const reply = dlg.addReply();
    dlg.addLink(entry.id, reply.id);
    dlg.addStartingLink(entry.id);
    dlg.rebuildIndex();
    return dlg;
  }

  allocId(prefix: "e" | "r" | "l"): string {
    this.idSeq += 1;
    return `${prefix}${this.idSeq}`;
  }

  rebuildIndex(): void {
    this.nodeIndex.clear();
    this.numbers.clear();
    for (const nodes of [this.entries, this.replies]) {
      nodes.forEach((node, i) => {
        this.nodeIndex.set(node.id, node);
        this.numbers.set(node.id, i);
      });
    }
  }

  /** What a line is called: E or R and its place in the file's list, as other tools and the links in the file number it. */
  lineName(id: string): string {
    const number = this.numbers.get(id);
    return number === undefined ? "" : `${this.nodeIndex.get(id)!.kind === "entry" ? "E" : "R"}${number}`;
  }

  allNodes(): ForgeDLGNode[] {
    return this.entries.concat(this.replies);
  }

  getNode(id: string): ForgeDLGNode | undefined {
    return this.nodeIndex.get(id);
  }

  clone(): ForgeDLG {
    const copy = new ForgeDLG();
    applyDocument(copy, this);
    return copy;
  }

  toGFF(): GFFObject {
    return exportDlgGff(this);
  }

  getExportBuffer(): Uint8Array {
    return this.toGFF().getExportBuffer();
  }

  /**
   * After the links to these lines changed: exactly one place owns each line,
   * and the other links to it are marked as going to a line that is elsewhere.
   * A start owns its line. Otherwise the owner stays, or the next link takes over,
   * one that a conversation gets to when there is one.
   */
  private restampLinksTo(targetIds: Iterable<string>): void {
    const targets = new Set([...targetIds].filter((id) => this.nodeIndex.has(id)));
    if (!targets.size) return;
    const inbound = new Map<string, { link: ForgeDLGLink; from: string }[]>();
    for (const node of this.allNodes()) {
      for (const link of node.links) {
        if (!targets.has(link.targetId)) continue;
        const links = inbound.get(link.targetId);
        if (links) links.push({ link, from: node.id });
        else inbound.set(link.targetId, [{ link, from: node.id }]);
      }
    }
    const starts = new Set(this.startingLinks.map((link) => link.targetId));
    let reached: Set<string> | undefined;
    for (const [target, links] of inbound) {
      let owner: ForgeDLGLink | undefined;
      if (!starts.has(target)) {
        owner = links.find(({ link }) => !link.isChild)?.link;
        if (!owner) {
          reached ??= this.reachedIds();
          owner = (links.find(({ from }) => reached!.has(from)) ?? links[0]).link;
        }
      }
      for (const { link } of links) link.isChild = link === owner ? 0 : 1;
    }
  }

  /** Point a link at another line. */
  private findLink(linkId: string): ForgeDLGLink | undefined {
    return [this.startingLinks, ...this.allNodes().map((node) => node.links)].flat().find(({ id }) => id === linkId);
  }

  canRetargetLink(linkId: string, targetId: string): boolean {
    const link = this.findLink(linkId);
    return !!link && this.nodeIndex.has(targetId) && link.targetId !== targetId
      && !(this.startingLinks.includes(link) && this.isStart(targetId));
  }

  retargetLink(linkId: string, targetId: string): boolean {
    const link = this.findLink(linkId);
    if (!link || !this.canRetargetLink(linkId, targetId)) return false;
    const before = link.targetId;
    link.targetId = targetId;
    link.isChild = this.startingLinks.includes(link) ? 0 : 1;
    this.restampLinksTo([before, targetId]);
    return true;
  }

  /** The lines a conversation can get to from its starts, passing none of `without`. */
  reachedIds(without: ReadonlySet<string> = new Set()): Set<string> {
    const reached = new Set<string>();
    const queue = this.startingLinks.map((link) => link.targetId);
    while (queue.length) {
      const id = queue.pop()!;
      const node = reached.has(id) || without.has(id) ? undefined : this.getNode(id);
      if (!node) continue;
      reached.add(id);
      for (const link of node.links) queue.push(link.targetId);
    }
    return reached;
  }

  /** The lines nothing would lead to any more if this one were deleted. */
  strandedWithout(id: string): string[] {
    const after = this.reachedIds(new Set([id]));
    return [...this.reachedIds()].filter((other) => other !== id && !after.has(other));
  }

  addEntry(): ForgeDLGNode {
    const node = createNode(this.allocId("e"), "entry");
    node.k2Present = this.k2Present;
    this.numbers.set(node.id, this.entries.push(node) - 1);
    this.nodeIndex.set(node.id, node);
    return node;
  }

  addReply(): ForgeDLGNode {
    const node = createNode(this.allocId("r"), "reply");
    node.k2Present = this.k2Present;
    this.numbers.set(node.id, this.replies.push(node) - 1);
    this.nodeIndex.set(node.id, node);
    return node;
  }

  isStart(id: string): boolean {
    return this.startingLinks.some((link) => link.targetId === id);
  }

  /** Make a line a start. One that already is stays the start it was. */
  addStartingLink(targetId: string): ForgeDLGLink {
    const already = this.startingLinks.find((link) => link.targetId === targetId);
    if (already) return already;
    const link = createLink(this.allocId("l"), targetId);
    this.startingLinks.push(link);
    this.restampLinksTo([targetId]);
    return link;
  }

  addLink(fromId: string, targetId: string): ForgeDLGLink | undefined {
    if (fromId === "start") {
      return this.addStartingLink(targetId);
    }
    const from = this.getNode(fromId);
    if (!from) {
      return undefined;
    }
    const target = this.getNode(targetId);
    if (!target) {
      return undefined;
    }
    if (from.kind === target.kind) {
      return undefined;
    }
    const link = createLink(this.allocId("l"), targetId);
    link.isChild = 1;
    from.links.push(link);
    this.restampLinksTo([targetId]);
    return link;
  }

  removeLink(linkId: string): boolean {
    for (let i = 0; i < this.startingLinks.length; i++) {
      if (this.startingLinks[i].id === linkId) {
        const [removed] = this.startingLinks.splice(i, 1);
        this.restampLinksTo([removed.targetId]);
        return true;
      }
    }
    const nodes = this.allNodes();
    for (let n = 0; n < nodes.length; n++) {
      const links = nodes[n].links;
      for (let i = 0; i < links.length; i++) {
        if (links[i].id === linkId) {
          const [removed] = links.splice(i, 1);
          this.restampLinksTo([removed.targetId]);
          return true;
        }
      }
    }
    return false;
  }

  /** The links of a line, or the starts for "start". */
  linksOf(ownerId: string): ForgeDLGLink[] {
    return ownerId === "start" ? this.startingLinks : this.getNode(ownerId)?.links ?? [];
  }

  canReorderLink(ownerId: string, linkId: string, direction: -1 | 1): boolean {
    const list = this.linksOf(ownerId);
    const index = list.findIndex((l) => l.id === linkId);
    return index >= 0 && index + direction >= 0 && index + direction < list.length;
  }

  reorderLink(ownerId: string, linkId: string, direction: -1 | 1): boolean {
    if (!this.canReorderLink(ownerId, linkId, direction)) {
      return false;
    }
    const list = this.linksOf(ownerId);
    const index = list.findIndex((l) => l.id === linkId);
    const next = index + direction;
    const swap = list[index];
    list[index] = list[next];
    list[next] = swap;
    return true;
  }

  deleteNode(id: string): boolean {
    return this.deleteNodes([id]) > 0;
  }

  /** Delete lines and every link to them. Returns how many there were. */
  deleteNodes(ids: string[]): number {
    const gone = new Set(ids.filter((id) => this.nodeIndex.has(id)));
    if (!gone.size) return 0;
    const ledTo = [...gone].flatMap((id) => this.getNode(id)!.links.map((link) => link.targetId));
    const stays = (link: ForgeDLGLink) => !gone.has(link.targetId);
    this.startingLinks = this.startingLinks.filter(stays);
    this.entries = this.entries.filter((node) => !gone.has(node.id));
    this.replies = this.replies.filter((node) => !gone.has(node.id));
    for (const node of this.allNodes()) node.links = node.links.filter(stays);
    this.rebuildIndex();
    this.restampLinksTo(ledTo);
    return gone.size;
  }

  /** The link a line belongs to, and the line or "start" that has it. */
  private owningLink(id: string): { link: ForgeDLGLink; ownerId: string } | undefined {
    const start = this.startingLinks.find((link) => link.targetId === id);
    if (start) return { link: start, ownerId: "start" };
    for (const node of this.allNodes()) {
      const link = node.links.find(({ targetId, isChild }) => targetId === id && !isChild);
      if (link) return { link, ownerId: node.id };
    }
    return undefined;
  }

  /** Whether anything leads to this line as its own, so that a copy has a place next to it. */
  isOwned(id: string): boolean {
    return !!this.owningLink(id);
  }

  /** Copy a line with the lines that belong under it. Lines that belong elsewhere stay links. */
  copyBranch(id: string): ForgeDLGBranch | undefined {
    const root = this.getNode(id);
    if (!root) return undefined;
    const starts = new Set(this.startingLinks.map((link) => link.targetId));
    const nodes = new Map<string, ForgeDLGNode>();
    const queue = [root];
    for (let node = queue.shift(); node; node = queue.shift()) {
      if (nodes.has(node.id)) continue;
      nodes.set(node.id, cloneNode(node));
      for (const link of node.links) {
        const next = link.isChild || starts.has(link.targetId) ? undefined : this.getNode(link.targetId);
        if (next) queue.push(next);
      }
    }
    const owner = this.owningLink(id);
    return { nodes: [...nodes.values()], link: owner && cloneLink(owner.link) };
  }

  /** Whether a branch can go under this line, or among the starts for "start". */
  canPasteBranch(branch: ForgeDLGBranch, ownerId: string): boolean {
    const kind = branch.nodes[0]?.kind;
    if (ownerId === "start") return kind === "entry";
    const owner = this.getNode(ownerId);
    return !!owner && !!kind && owner.kind !== kind;
  }

  /**
   * Add a copy of a branch under a line, or among the starts for "start". Its
   * links to lines that weren't copied stay when it is from this conversation
   * (`sameDialog`), and are left out otherwise. Returns the new line.
   */
  pasteBranch(branch: ForgeDLGBranch, ownerId: string, sameDialog: boolean, afterLinkId?: string): ForgeDLGNode | undefined {
    if (!this.canPasteBranch(branch, ownerId)) return undefined;
    const ids = new Map(branch.nodes.map((node) => [node.id, this.allocId(node.kind === "entry" ? "e" : "r")]));
    const made = branch.nodes.map((original) => {
      const node = cloneNode(original);
      node.id = ids.get(original.id)!;
      const otherGame = node.k2Present !== this.k2Present;
      if (otherGame) {
        // What only the other game's files hold isn't carried over.
        node.k2Present = this.k2Present;
        node.source = undefined;
      }
      node.links = node.links.flatMap((link) => {
        const target = this.getNode(link.targetId);
        const targetId = ids.get(link.targetId) ?? (sameDialog && target && target.kind !== node.kind ? target.id : undefined);
        if (otherGame) link.source = undefined;
        return targetId ? [{ ...link, id: this.allocId("l"), targetId, isChild: ids.has(link.targetId) ? link.isChild : 1 }] : [];
      });
      return node;
    });
    this.entries.push(...made.filter((node) => node.kind === "entry"));
    this.replies.push(...made.filter((node) => node.kind === "reply"));
    this.rebuildIndex();

    const link = branch.link ? cloneLink(branch.link) : createLink("", "");
    if (branch.nodes[0].k2Present !== this.k2Present) link.source = undefined;
    link.id = this.allocId("l");
    link.targetId = made[0].id;
    link.isChild = 0;
    const list = ownerId === "start" ? this.startingLinks : this.getNode(ownerId)!.links;
    const after = list.findIndex(({ id }) => id === afterLinkId);
    list.splice(after < 0 ? list.length : after + 1, 0, link);
    this.restampLinksTo([...made.map(({ id }) => id), ...made.flatMap((node) => node.links.map(({ targetId }) => targetId))]);
    return made[0];
  }

  /** Copy a line and what is under it to right after it. */
  duplicateBranch(id: string): ForgeDLGNode | undefined {
    const branch = this.copyBranch(id);
    const owner = this.owningLink(id);
    return branch && owner ? this.pasteBranch(branch, owner.ownerId, true, owner.link.id) : undefined;
  }

  /** Lines no start leads to, which are never heard. */
  unreachedNodes(): ForgeDLGNode[] {
    const reached = this.reachedIds();
    return this.allNodes().filter((node) => !reached.has(node.id));
  }

  inboundCount(id: string): number {
    let count = 0;
    for (let i = 0; i < this.startingLinks.length; i++) {
      if (this.startingLinks[i].targetId === id) {
        count += 1;
      }
    }
    const nodes = this.allNodes();
    for (let n = 0; n < nodes.length; n++) {
      const links = nodes[n].links;
      for (let l = 0; l < links.length; l++) {
        if (links[l].targetId === id) {
          count += 1;
        }
      }
    }
    return count;
  }
}
