/**
 * Transactional undo/redo history for module editor operations.
 * Coexists with full-module snapshot undo as a compatibility fallback.
 *
 * @file CommandHistory.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { EventListenerModel } from "@apps/forge/EventListenerModel";
import {
  createEditorCommand,
  EditorCommand,
  EditorCommandDescriptor,
} from "@apps/forge/module-editor/kernel/EditorCommand";

export class CommandHistory extends EventListenerModel {
  private undoStack: EditorCommand[] = [];
  private redoStack: EditorCommand[] = [];
  private coalesceKey: string | null = null;
  private coalesceTimer: ReturnType<typeof setTimeout> | undefined;
  private maxDepth: number;
  private pending: Promise<void> = Promise.resolve();

  constructor(maxDepth: number = 200) {
    super();
    this.maxDepth = Math.max(1, maxDepth);
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoDepth(): number {
    return this.undoStack.length;
  }

  get redoDepth(): number {
    return this.redoStack.length;
  }

  peekUndo(): EditorCommand | undefined {
    return this.undoStack[this.undoStack.length - 1];
  }

  peekRedo(): EditorCommand | undefined {
    return this.redoStack[this.redoStack.length - 1];
  }

  /**
   * Push a named command. Same coalesceKey within the window replaces the
   * previous entry without growing the stack.
   */
  push(descriptor: EditorCommandDescriptor): EditorCommand {
    const command = createEditorCommand(descriptor);
    const coalesceMs = descriptor.coalesceMs ?? 400;

    if (descriptor.coalesceKey && this.coalesceKey === descriptor.coalesceKey && this.undoStack.length > 0) {
      const previous = this.undoStack[this.undoStack.length - 1];
      if (previous.coalesceKey === descriptor.coalesceKey) {
        // Keep the earliest undo; replace redo side with latest redo.
        previous.redo = command.redo;
        previous.label = command.label;
        previous.timestamp = command.timestamp;
        this.scheduleCoalesceClear(descriptor.coalesceKey, coalesceMs);
        this.processEventListener("onHistoryChanged", [this]);
        return previous;
      }
    }

    this.undoStack.push(command);
    if (this.undoStack.length > this.maxDepth) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    if (descriptor.coalesceKey) {
      this.scheduleCoalesceClear(descriptor.coalesceKey, coalesceMs);
    } else {
      this.clearCoalesce();
    }
    this.processEventListener("onHistoryChanged", [this]);
    return command;
  }

  /** Undo the last command. Asked for again before it is done, the next one follows. */
  undo(): Promise<boolean> {
    return this.enqueue(() => this.step("undo"));
  }

  redo(): Promise<boolean> {
    return this.enqueue(() => this.step("redo"));
  }

  private enqueue(run: () => Promise<boolean>): Promise<boolean> {
    const result = this.pending.then(run);
    this.pending = result.then((): void => undefined, (): void => undefined);
    return result;
  }

  private async step(direction: "undo" | "redo"): Promise<boolean> {
    const from = direction === "undo" ? this.undoStack : this.redoStack;
    const to = direction === "undo" ? this.redoStack : this.undoStack;
    const command = from[from.length - 1];
    if (!command) {
      return false;
    }
    // Kept until it is done, so one that fails can be tried again.
    await command[direction]();
    const at = from.lastIndexOf(command);
    if (at >= 0) from.splice(at, 1);
    to.push(command);
    this.clearCoalesce();
    this.processEventListener(direction === "undo" ? "onUndoApplied" : "onRedoApplied", [command]);
    this.processEventListener("onHistoryChanged", [this]);
    return true;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.clearCoalesce();
    this.processEventListener("onHistoryChanged", [this]);
  }

  private scheduleCoalesceClear(key: string, delayMs: number): void {
    this.coalesceKey = key;
    if (this.coalesceTimer !== undefined) {
      clearTimeout(this.coalesceTimer);
    }
    this.coalesceTimer = setTimeout(() => {
      this.coalesceKey = null;
      this.coalesceTimer = undefined;
    }, delayMs);
  }

  private clearCoalesce(): void {
    this.coalesceKey = null;
    if (this.coalesceTimer !== undefined) {
      clearTimeout(this.coalesceTimer);
      this.coalesceTimer = undefined;
    }
  }
}
