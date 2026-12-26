import { beforeEach, describe, expect, jest, test } from "@jest/globals";

const loads = new Map<string, (data: Uint8Array | undefined) => void>();
let made: any[] = [];

jest.mock("@apps/forge/KotOR", () => ({
  AudioLoader: { LoadSound: (name: string) => new Promise((resolve) => { loads.set(name, resolve); }) },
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

import { SoundPreview } from "@apps/forge/helpers/soundPreview";

describe("hearing a sound", () => {
  let ended: number;
  let preview: SoundPreview;
  beforeEach(() => { made = []; loads.clear(); ended = 0; preview = new SoundPreview(() => { ended++; }); });

  test("one that loads after the next was asked for never starts", async () => {
    const [slow, quick] = [preview.play("slow"), preview.play("quick")];
    loads.get("quick")!(new Uint8Array(2));
    expect(await quick).toBe(true);
    loads.get("slow")!(new Uint8Array(1));
    expect(await slow).toBe(false);
    expect(made.map((source) => source.buffer.bytes)).toEqual([2]);
  });

  test("nor one that was stopped while it loaded, even when it isn't there", async () => {
    const playing = preview.play("gone");
    preview.stop();
    loads.get("gone")!(undefined);
    expect(await playing).toBe(false);
    expect(made).toEqual([]);
  });

  test("one that isn't there is told", async () => {
    const playing = preview.play("gone");
    loads.get("gone")!(undefined);
    await expect(playing).rejects.toThrow("Sound not found");
  });

  test("only the one playing says that it ended", async () => {
    for (const name of ["a", "b"]) {
      const playing = preview.play(name);
      loads.get(name)!(new Uint8Array(1));
      await playing;
    }
    expect(made[0].stopped).toBe(true);
    made[0].onended();
    expect(ended).toBe(0);
    made[1].onended();
    expect(ended).toBe(1);
  });
});
