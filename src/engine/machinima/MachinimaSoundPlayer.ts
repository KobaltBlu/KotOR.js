import { AudioEngine } from "@engine/audio/AudioEngine";
import type { MachinimaSequence } from "@engine/machinima/MachinimaSequence";
import { soundBuffer } from "@engine/machinima/soundLibrary";
import { echoAt } from "@engine/machinima/roomEcho";
import { gameSoundAt, hasSound, soundsFrom } from "@engine/machinima/sounds";

/**
 * Plays a sequence's sound tracks along with a preview or take, and turns the
 * game's own sound down, or changes its echo, where the sequence says so.
 *
 * Everything from the current time on is given to the audio context at once,
 * which keeps it exact to the sample and free of the frame rate. The picture
 * can fall behind (a long frame only moves it a quarter of a second), so when
 * the two are apart the sounds start over from where the picture is. In a
 * frame-by-frame take the context steps along with the frames.
 *
 * @file MachinimaSoundPlayer.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** Seconds the sound may be off from the picture before it is put right. */
const MAX_DRIFT = 0.1;
/** Seconds a sound takes to go when it is stopped part-way. */
const STOP_SECONDS = 0.01;

export class MachinimaSoundPlayer {
  private started: { ctx: BaseAudioContext; at: number; t: number } | null = null;
  private playing: Array<{ source: AudioBufferSourceNode; gain: GainNode }> = [];
  private levelled = false;
  private echoed = false;

  /**
   * Keep the sounds with the picture: call it each frame with its time in the
   * sequence. In the tail the picture is held, and the sounds play on.
   */
  play(sequence: MachinimaSequence, t: number, held: boolean, end?: number): void {
    const echoes = echoAt(sequence, t);
    if (this.echoed || echoes.length) { this.echoed = true; AudioEngine.GetAudioEngine()?.setEchoLayers(echoes); }
    if (!hasSound(sequence)) return;
    const engine = AudioEngine.GetAudioEngine();
    const ctx = engine?.audioCtx;
    if (!ctx) return;
    const { started } = this;
    if (!started || started.ctx !== ctx || (!held && Math.abs(started.t + ctx.currentTime - started.at - t) > MAX_DRIFT)) this.start(ctx, sequence, t, end);
    const levels = gameSoundAt(sequence, t);
    if (this.levelled || Object.values(levels).some((level) => level !== 1)) { this.levelled = true; engine.setGameSoundLevels(levels); }
  }

  private start(ctx: BaseAudioContext, sequence: MachinimaSequence, t: number, end?: number): void {
    this.silence();
    const now = ctx.currentTime;
    this.started = { ctx, at: now, t };
    for (const cue of soundsFrom(sequence, t, (name) => soundBuffer(name)?.duration, end)) {
      const source = ctx.createBufferSource();
      source.buffer = soundBuffer(cue.clip.sound);
      source.loop = cue.loop;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      cue.gain.forEach(({ at, value }, i) => { if (i) gain.gain.linearRampToValueAtTime(value, now + at); else gain.gain.setValueAtTime(value, now + at); });
      source.connect(gain).connect(AudioEngine.addedChannel.getGainNode());
      source.start(now + cue.at, cue.offset);
      if (cue.until !== undefined) source.stop(now + cue.until);
      const voice = { source, gain };
      source.onended = () => { gain.disconnect(); this.playing = this.playing.filter((other) => other !== voice); };
      this.playing.push(voice);
    }
  }

  private silence(): void {
    for (const { source, gain } of this.playing) {
      const now = gain.context.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0, now, STOP_SECONDS / 4);
      try { source.stop(now + STOP_SECONDS); } catch { /* already over */ }
    }
    this.playing = [];
    this.started = null;
  }

  /** The take is over: stop every sound, and give the game's own its levels and echo back. */
  stop(): void {
    this.silence();
    if (this.levelled) AudioEngine.GetAudioEngine()?.setGameSoundLevels();
    this.levelled = false;
    if (this.echoed) AudioEngine.GetAudioEngine()?.setEchoLayers();
    this.echoed = false;
  }
}
