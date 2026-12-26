import { describe, expect, test } from "@jest/globals";
import { CommandHistory } from "@apps/forge/module-editor/kernel/CommandHistory";

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 1));

function counter() {
  const state = { value: 0, fail: false };
  const history = new CommandHistory();
  const add = (): void => {
    state.value++;
    history.push({
      label: "Add",
      undo: async () => { await tick(); if (state.fail) throw new Error("no"); state.value--; },
      redo: async () => { await tick(); state.value++; },
    });
  };
  return { state, history, add };
}

describe("command history", () => {
  test("undos asked for before the last is done all happen, in turn", async () => {
    const { state, history, add } = counter();
    add(); add(); add();
    expect(await Promise.all([history.undo(), history.undo(), history.undo(), history.undo()])).toEqual([true, true, true, false]);
    expect(state.value).toBe(0);
    await Promise.all([history.redo(), history.redo()]);
    expect(state.value).toBe(2);
  });

  test("one that fails stays in the history to try again", async () => {
    const { state, history, add } = counter();
    add();
    state.fail = true;
    await expect(history.undo()).rejects.toThrow("no");
    state.fail = false;
    expect(await history.undo()).toBe(true);
    expect(state.value).toBe(0);
  });
});
