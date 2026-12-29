import { afterEach, beforeAll, beforeEach, describe, expect, jest, test } from "@jest/globals";
import { Editors, loadEditors } from "@/tests/apps/forge/editors/editorHarness";

/** What plays, and when, if sounds take a while to load. */

let editors: Editors;
let player: typeof import("@apps/forge/states/AudioPlayerState").AudioPlayerState;
let messages: typeof import("@apps/forge/messages/ForgeMessages");

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

/** A short silent sound, told apart by its length. */
const wav = (samples: number): Uint8Array => {
  const bytes = new Uint8Array(44 + samples * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, value: string) => [...value].forEach((c, i) => { bytes[at + i] = c.charCodeAt(0); });
  text(0, "RIFF"); view.setUint32(4, 36 + samples * 2, true); text(8, "WAVEfmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 22050, true); view.setUint32(28, 44100, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, "data"); view.setUint32(40, samples * 2, true);
  return bytes;
};

/** A file that is read only when `arrive` is called. */
const slowFile = (name: string, samples: number) => {
  let arrive: () => void = () => undefined;
  let fail: () => void = () => undefined;
  const file: any = new editors.EditorFile({ resref: name, ext: "wav", buffer: wav(samples) } as any);
  file.readFile = () => new Promise((resolve, reject) => {
    arrive = () => resolve({ buffer: wav(samples) });
    fail = () => reject(new Error("gone"));
  });
  return { file, arrive: async () => { arrive(); await settle(); }, fail: async () => { fail(); await settle(); } };
};

let started: number[];
let errors: string[];
let decode: (bytes: ArrayBuffer) => Promise<any>;

beforeAll(() => {
  editors = loadEditors();
  player = require("@apps/forge/states/AudioPlayerState").AudioPlayerState;
  messages = require("@apps/forge/messages/ForgeMessages");
}, 180000);

beforeEach(() => {
  started = [];
  errors = [];
  decode = async (bytes) => ({ duration: 1, byteLength: bytes.byteLength });
  const node = () => ({ connect: (): void => undefined, disconnect: (): void => undefined, gain: { value: 1 }, frequencyBinCount: 8 });
  const audioCtx = {
    currentTime: 0,
    createGain: node,
    createAnalyser: node,
    createBufferSource: () => {
      const source: any = { ...node(), stop: (): void => undefined, start: (): void => { started.push((source.buffer.byteLength - 44) / 2); } };
      return source;
    },
    decodeAudioData: (bytes: ArrayBuffer) => decode(bytes),
  };
  jest.spyOn(editors.KotOR.AudioEngine, "GetAudioEngine").mockReturnValue({ audioCtx } as any);
  (editors.KotOR.AudioEngine as any).musicChannel = { getGainNode: node };
  jest.spyOn(player, "openAudioPlayerTab").mockImplementation(((): void => undefined) as any);
  jest.spyOn(messages, "notifyError").mockImplementation(((text: string) => { errors.push(text); }) as any);
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  player.clearManualPlaylist();
  player.ostShuffle = false;
});
afterEach(() => { player.Stop(); jest.restoreAllMocks(); });

describe("opening sounds", () => {
  test("the last one opened plays, whichever is read first", async () => {
    const [slow, quick] = [slowFile("slow", 10), slowFile("quick", 20)];
    player.OpenAudio(slow.file);
    player.OpenAudio(quick.file);
    await quick.arrive();
    await slow.arrive();
    expect(started).toEqual([20]);
    expect(player.audioFile!.filename).toBe("quick.wav");
  });

  test("Stop while it is read keeps it quiet, and Play still plays it", async () => {
    const sound = slowFile("sound", 10);
    player.OpenAudio(sound.file);
    player.Stop();
    await sound.arrive();
    expect(started).toEqual([]);
    player.Play();
    await settle();
    expect(started).toEqual([10]);
  });

  test("Stop then Play while it is read waits for it, not the sound before", async () => {
    const [before, next] = [slowFile("before", 10), slowFile("next", 20)];
    player.OpenAudio(before.file);
    await before.arrive();
    player.OpenAudio(next.file);
    player.Stop();
    player.Play();
    await settle();
    expect(started).toEqual([10]);
    await next.arrive();
    expect(started).toEqual([10, 20]);
  });

  test("Stop while it is decoded keeps it quiet", async () => {
    let decoded: (value: any) => void = () => undefined;
    decode = () => new Promise((resolve) => { decoded = resolve; });
    const sound = slowFile("sound", 10);
    player.OpenAudio(sound.file);
    await sound.arrive();
    player.Stop();
    decoded({ duration: 1, byteLength: 64 });
    await settle();
    expect(started).toEqual([]);
    expect(player.playing).toBe(false);
  });

  test("says so when it can't be read or played", async () => {
    const gone = slowFile("gone", 10);
    player.OpenAudio(gone.file);
    await gone.fail();
    decode = async () => { throw new Error("no"); };
    const odd = slowFile("odd", 10);
    player.OpenAudio(odd.file);
    await odd.arrive();
    expect(errors).toEqual(["gone.wav couldn't be opened.", "odd.wav can't be played: it isn't a sound Forge can read."]);
  });
});

describe("the queue", () => {
  const ready = (name: string, samples: number) =>
    new editors.EditorFile({ resref: name, ext: "wav", buffer: wav(samples) } as any);

  test("skipping quickly plays only the last one", async () => {
    const files = [slowFile("a", 10), slowFile("b", 20), slowFile("c", 30)];
    player.appendEditorFilesToPlaylist(files.map((entry) => entry.file));
    void player.skipOst(1);
    void player.skipOst(1);
    await files[2].arrive();
    await files[1].arrive();
    expect(started).toEqual([30]);
  });

  describe("taking the current song out", () => {
    const three = () => {
      player.appendEditorFilesToPlaylist([1, 2, 3].map((n) => ready(`s${n}`, n * 10)));
      player.playOrder = [2, 0, 1];
    };

    test("the next one in order takes over", async () => {
      three();
      player.playCursor = 1;
      player.Play();
      await settle();
      player.removePlaylistPhysicalIndex(0);
      await settle();
      expect(started).toEqual([10, 20]);
      expect(player.playOrder).toEqual([1, 0]);
      expect(player.playCursor).toBe(1);
    });

    test("nothing starts when it was stopped", async () => {
      three();
      player.playCursor = 2;
      player.removePlaylistPhysicalIndex(1);
      await settle();
      expect(started).toEqual([]);
      expect(player.playOrder).toEqual([1, 0]);
      expect(player.playCursor).toBe(0);
    });

    test("another one leaves the current one playing", async () => {
      three();
      player.playCursor = 1;
      player.Play();
      await settle();
      player.removePlaylistPhysicalIndex(2);
      await settle();
      expect(started).toEqual([10]);
      expect(player.playOrder).toEqual([0, 1]);
      expect(player.playCursor).toBe(0);
    });
  });

  test("adding songs while shuffled keeps your place and what has played", () => {
    player.ostShuffle = true;
    player.appendEditorFilesToPlaylist([1, 2, 3, 4].map((n) => ready(`s${n}`, n)));
    player.playCursor = 2;
    const played = player.playOrder.slice(0, 3);
    for(let n = 5; n < 15; n++) player.appendEditorFilesToPlaylist([ready(`s${n}`, n)]);
    expect(player.playCursor).toBe(2);
    expect(player.playOrder.slice(0, 3)).toEqual(played);
    expect([...player.playOrder].sort((a, b) => a - b)).toEqual(Array.from({ length: 14 }, (_, i) => i));
  });
});

describe("exporting", () => {
  const pick = (picker: () => Promise<any>) => { (globalThis as any).showSaveFilePicker = picker; };

  beforeEach(() => {
    player.audioFile = new editors.KotOR.AudioFile(wav(10));
    player.audioFile.filename = "Theme: Dantooine (mus_area_dan)";
  });
  afterEach(() => { delete (globalThis as any).showSaveFilePicker; });

  test("the name is a .wav one", () => {
    expect(player.getExportFilename()).toBe("Theme Dantooine (mus_area_dan).wav");
  });

  test("a failure is told, a cancel isn't", async () => {
    pick(async () => { throw Object.assign(new Error("closed"), { name: "AbortError" }); });
    await player.ExportAudio();
    expect(errors).toEqual([]);
    pick(async () => { throw new Error("disk full"); });
    await player.ExportAudio();
    expect(errors).toEqual(["Theme Dantooine (mus_area_dan).wav couldn't be exported: disk full"]);
  });
});
