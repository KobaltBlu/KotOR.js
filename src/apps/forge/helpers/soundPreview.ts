/**
 * Plays one sound at a time to hear what it is.
 *
 * @file soundPreview.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import * as KotOR from "@apps/forge/KotOR";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";

/** The project's own sound, else the game's: voice clips are in folders of folders, which only its index knows. */
async function loadSound(resRef: string): Promise<Uint8Array | undefined> {
  const own = await ProjectFileSystem.locate(`${resRef}.wav`);
  if (own) {
    const bytes = await ProjectFileSystem.readFile(own);
    return new KotOR.AudioFile(bytes).getPlayableByteStream();
  }
  try {
    return await KotOR.AudioLoader.LoadStreamWave(resRef);
  } catch {
    return KotOR.AudioLoader.LoadSound(resRef);
  }
}

export class SoundPreview {
  /** Counts plays and stops, so a sound that loads after the next one was asked for never starts. */
  private request = 0;
  private source: AudioBufferSourceNode | undefined;

  /** @param onEnded Told when a sound plays to its end, not when it is stopped. */
  constructor(private onEnded: () => void = () => {}) {}

  /** Stop what plays and play this. False when something else was asked for before it could start. */
  async play(resRef: string): Promise<boolean> {
    this.stop();
    const request = this.request;
    try {
      const data = await loadSound(resRef);
      if (request !== this.request) return false;
      if (!data?.byteLength) throw new Error("Sound not found");
      const { audioCtx } = KotOR.AudioEngine.GetAudioEngine();
      if (audioCtx.state === "suspended") await audioCtx.resume();
      const buffer = await audioCtx.decodeAudioData(new Uint8Array(data).buffer);
      if (request !== this.request) return false;
      const source = audioCtx.createBufferSource();
      source.buffer = buffer;
      source.connect(KotOR.AudioEngine.sfxChannel.getGainNode());
      source.onended = () => {
        if (this.source !== source) return;
        this.source = undefined;
        this.onEnded();
      };
      source.start(0, 0);
      this.source = source;
      return true;
    } catch (e) {
      if (request !== this.request) return false;
      throw e;
    }
  }

  stop(): void {
    this.request++;
    const source = this.source;
    this.source = undefined;
    try {
      source?.stop();
      source?.disconnect();
    } catch {
      // It had already ended.
    }
  }
}
