/**
 * @jest-environment node
 *
 * Whoever listens to conversations can stop listening again.
 */
import { expect, it, jest } from "@jest/globals";

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));
jest.mock("@engine/nwscript/NWScript", () => ({ NWScript: {} }));
jest.mock("@engine/runtime/ModuleLoadCoordinator", () => ({ ModuleLoadCoordinator: {} }));

import "@engine/module/Trigger";
import { CutsceneManager } from "@engine/managers/CutsceneManager";

it("stops telling the listener that was removed, and only that one", () => {
  const stays = jest.fn();
  const leaves = jest.fn();
  CutsceneManager.addEventListener("test", stays);
  CutsceneManager.addEventListener("test", leaves);
  CutsceneManager.removeEventListener("test", jest.fn());
  CutsceneManager.dispatchEvent("test");
  expect([stays, leaves].map((l) => l.mock.calls.length)).toEqual([1, 1]);

  CutsceneManager.removeEventListener("test", leaves);
  CutsceneManager.dispatchEvent("test");
  expect([stays, leaves].map((l) => l.mock.calls.length)).toEqual([2, 1]);
});
