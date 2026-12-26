import { beforeEach, describe, expect, jest, test } from "@jest/globals";

const loads = new Map<string, (data: Uint8Array | undefined) => void>();
const waiting = new Map<string, () => void>();
let made: any[] = [];
/** Answer the load of a sound, once it is asked for. */
const answer = async (name: string, data: Uint8Array | undefined) => {
  if (!loads.has(name)) await new Promise<void>((resolve) => { waiting.set(name, resolve); });
  await Promise.resolve();
  loads.get(name)!(data);
};

jest.mock("@apps/forge/KotOR", () => ({
  AudioLoader: {
    LoadStreamWave: async (name: string) => { if (name !== "voice") throw new Error("not a voice clip"); return new Uint8Array(7); },
    LoadSound: (name: string) => new Promise((resolve) => { waiting.get(name)?.(); loads.set(name, resolve); }),
  },
  AudioFile: class { constructor(private bytes: Uint8Array) {} getPlayableByteStream = async () => this.bytes; },
  AudioEngine: {
    GetAudioEngine: () => ({
      audioCtx: {
        state: "running",
        decodeAudioData: async (bytes: ArrayBuffer) => ({ bytes: bytes.byteLength }),
        createBufferSource: () => {
          const source = { started: false, stopped: false, buffer: undefined as any, onended: undefined as any, connect: () => {}, disconnect: () => {}, start() { this.started = true; }, stop() { this.stopped = true; } };
          made.push(source);
          return source;
        },
      },
    }),
    sfxChannel: { getGainNode: () => ({}) },
  },
}));

jest.mock("@apps/forge/ProjectFileSystem", () => ({
  ProjectFileSystem: {
    locate: async (file: string) => (file === "mine.wav" ? "sounds/mine.wav" : undefined),
    readFile: async (file: string) => new Uint8Array(file.length),
  },
}));

import { SoundPreview } from "@apps/forge/helpers/soundPreview";

describe("hearing a sound", () => {
  let ended: number;
  let preview: SoundPreview;
  beforeEach(() => { made = []; loads.clear(); waiting.clear(); ended = 0; preview = new SoundPreview(() => { ended++; }); });

  test("one that loads after the next was asked for never starts", async () => {
    const [slow, quick] = [preview.play("slow"), preview.play("quick")];
    await answer("quick", new Uint8Array(2));
    expect(await quick).toBe(true);
    await answer("slow", new Uint8Array(1));
    expect(await slow).toBe(false);
    expect(made.map((source) => source.buffer.bytes)).toEqual([2]);
  });

  test("nor one that was stopped while it loaded, even when it isn't there", async () => {
    const playing = preview.play("gone");
    preview.stop();
    await answer("gone", undefined);
    expect(await playing).toBe(false);
    expect(made).toEqual([]);
  });

  test("one that isn't there is told", async () => {
    const playing = preview.play("gone");
    await answer("gone", undefined);
    await expect(playing).rejects.toThrow("Sound not found");
  });

  test("only the one playing says that it ended", async () => {
    for (const name of ["a", "b"]) {
      const playing = preview.play(name);
      await answer(name, new Uint8Array(1));
      await playing;
    }
    expect(made[0].stopped).toBe(true);
    made[0].onended();
    expect(ended).toBe(0);
    made[1].onended();
    expect(ended).toBe(1);
  });

  test("a voice clip comes from the game's index of clips, the project's own sound before either", async () => {
    expect(await preview.play("voice")).toBe(true);
    expect(await preview.play("mine")).toBe(true);
    expect(made.map((source) => source.buffer.bytes)).toEqual([7, "sounds/mine.wav".length]);
  });
});
