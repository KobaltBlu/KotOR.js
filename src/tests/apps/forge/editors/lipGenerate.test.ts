import { expect, jest, test } from "@jest/globals";
import { loadEditors } from "./editorHarness";

test("keyframes that can not be made are told about, and the old ones stay", async () => {
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  const { TabLIPEditorState } = loadEditors().tabs as any;
  const key = { time: 0.5, shape: 3, uuid: "a" };
  const told: string[] = [];
  const tab = Object.assign(Object.create(TabLIPEditorState.prototype), {
    lip: { keyframes: [key], duration: 2 },
    phoneme_generation_busy: true,
    generatePhonemesFromLoadedAudio: async () => ({ items: [] }),
    applyTimedPhonemesToKeyframes(){ this.lip.keyframes = []; this.lip.duration = 9; throw new Error("no timing"); },
    reloadKeyFrames(){},
    processEventListener: (name: string, args: any[]) => { if(name === "onPhonemeGenerationError") told.push(args[1]); },
  });
  await tab.generateLIPKeyframesFromAudio();
  expect(told).toEqual(["The keyframes could not be made. no timing"]);
  expect(tab.lip).toEqual({ keyframes: [key], duration: 2 });
  expect(tab.phoneme_generation_busy).toBe(false);
});
