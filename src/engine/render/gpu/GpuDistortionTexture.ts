import { Texture, TextureUsage } from "@gpu";

/** Side of the screen distortion map (distortiontex's TXI asks for 32x32). */
export const RING_DISTORTION_SIZE = 32;
/** How far the rings push the screen: the offset channels swing this far either side of grey. */
const RING_AMPLITUDE = 0.03;
/** Ring frequency, in radians per map width out from the centre. */
const RING_FREQUENCY = 60;
/** How far the rings move per radian of phase. */
const RING_PHASE_SCALE = 25;
/** Phase gained per second. */
const RING_PHASE_SPEED = 1;
const TWO_PI = Math.PI * 2;

/**
 * The game's screen distortion map at a phase. distortiontex is not an image
 * but a procedural texture (TXI "proceduretype ringtexdistort") redrawn every
 * frame as rings about its centre. Red and green carry the same offset,
 * cos(60 r + 25 phase) * 0.03 about grey, where r is the texel's distance
 * from the centre in map widths; blue and alpha are full. Laid once across
 * the screen, the moving rings ripple the scene behind a distortion mask.
 */
export function ringDistortionTexels(phase: number, size = RING_DISTORTION_SIZE, out = new Uint8Array(size * size * 4)): Uint8Array {
  let i = 0;
  for (let y = 0; y < size; y++) {
    const dy = (y + 1) / size - 0.5;
    for (let x = 0; x < size; x++) {
      const dx = (x + 1) / size - 0.5;
      const r = Math.sqrt(dx * dx + dy * dy);
      const value = (Math.cos(RING_FREQUENCY * r + RING_PHASE_SCALE * phase) * RING_AMPLITUDE + 0.5) * 255;
      const byte = Math.max(0, Math.min(255, Math.trunc(value)));
      out[i] = byte;
      out[i + 1] = byte;
      out[i + 2] = 255;
      out[i + 3] = 255;
      i += 4;
    }
  }
  return out;
}

/** The ring phase after `delta` seconds, kept within one turn. */
export function advanceRingPhase(phase: number, delta: number): number {
  let next = phase + delta * RING_PHASE_SPEED;
  while (next > TWO_PI) next -= TWO_PI;
  return next;
}

/**
 * The screen distortion map where the install's distortiontex is the
 * procedural one. The phase moves every frame, but the texels are drawn and
 * uploaded only by {@link flush}, which the renderer calls on frames that draw
 * a distortion mask: most frames have none.
 */
export class RingDistortionTexture {
  readonly texture: Texture;
  private phase = 0;
  /** The phase the next flush draws, or NaN when the texture already shows it. */
  private pendingPhase = NaN;
  private readonly texels = new Uint8Array(RING_DISTORTION_SIZE * RING_DISTORTION_SIZE * 4);

  constructor(private readonly device: GPUDevice) {
    this.texture = new Texture(device, {
      label: 'distortiontex',
      size: [RING_DISTORTION_SIZE, RING_DISTORTION_SIZE],
      format: 'rgba8unorm',
      usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST,
    });
    this.upload(this.phase);
  }

  /** Queue the rings at the current phase for this frame, then move the phase on by `delta` seconds. */
  update(delta: number): void {
    if (!(delta > 0)) return;
    this.pendingPhase = this.phase;
    this.phase = advanceRingPhase(this.phase, delta);
  }

  /** Draw and upload this frame's rings if they changed since the last flush. */
  flush(): void {
    if (Number.isNaN(this.pendingPhase)) return;
    this.upload(this.pendingPhase);
    this.pendingPhase = NaN;
  }

  private upload(phase: number): void {
    ringDistortionTexels(phase, RING_DISTORTION_SIZE, this.texels);
    this.device.queue.writeTexture({ texture: this.texture.handle }, this.texels, { bytesPerRow: RING_DISTORTION_SIZE * 4 }, [RING_DISTORTION_SIZE, RING_DISTORTION_SIZE]);
  }
}
