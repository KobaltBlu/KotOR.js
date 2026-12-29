import type { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";
import { startingShape } from "@engine/odyssey/animMeshTracks";

/** The samples a clip plays on an animated mesh. */
export interface AnimMeshSamples {
  /** Seconds between frames. */
  samplePeriod: number;
  positionFrames: number;
  positionTracks: Float32Array;
  uvFrames: number;
  uvTracks: Float32Array;
}

/** Copies a shape to wherever it is drawn. */
export type AnimMeshSink = (positions: Float32Array | null, uvs: Float32Array | null) => void;

/** The shape one instance of an animated mesh is in, which clips sample into and blend from. */
export class AnimMeshShape {
  /** Three floats a vertex, in the node's own space. */
  readonly positions: Float32Array;
  /** Two floats a vertex. */
  readonly uvs: Float32Array;
  private readonly sinks: AnimMeshSink[] = [];
  /** What was last sampled at full weight, so that a held frame isn't uploaded again. */
  private held: AnimMeshSamples | null = null;
  private heldAt = 0;

  constructor(private readonly source: Pick<OdysseyModelNodeMesh, 'vertices' | 'tvectors'>) {
    const start = startingShape(source);
    this.positions = Float32Array.from(start.vertices);
    this.uvs = new Float32Array(this.positions.length / 3 * 2);
    if(start.uvs) this.uvs.set(Array.from(start.uvs).slice(0, this.uvs.length));
  }

  /** Keep `sink` up to date with the shape, from now on. */
  follow(sink: AnimMeshSink): void {
    this.sinks.push(sink);
    sink(this.positions, this.uvs);
  }

  /** Take on another's shape. */
  copy(other: AnimMeshShape): void {
    if(other.positions.length !== this.positions.length) return;
    this.positions.set(other.positions);
    this.uvs.set(other.uvs);
    this.held = null;
    this.changed(true, true);
  }

  /** Back to the shape it was made in. */
  reset(): void {
    this.copy(new AnimMeshShape(this.source));
  }

  /** Go `weight` of the way from the present shape to the clip's at `time`. */
  sample(samples: AnimMeshSamples, time: number, weight = 1): void {
    const { samplePeriod, positionFrames, uvFrames } = samples;
    if(!(positionFrames > 0) && !(uvFrames > 0)) return;
    const w = Math.max(0, Math.min(1, weight));
    if(w === 0) return;
    // Without a period there is only the first frame.
    const at = samplePeriod ? time / samplePeriod : 0;
    if(w === 1 && this.held === samples && this.heldAt === at) return;

    let frame = Math.trunc(at);
    if(positionFrames > 0){
      const between = frame >= 0 && frame < positionFrames - 1;
      if(!between) frame = Math.max(0, Math.min(positionFrames - 1, frame));
      blendFrame(this.positions, samples.positionTracks, positionFrames, 3, frame, between ? at - frame : 0, w);
    }
    if(uvFrames > 0){
      // As in both games, UVs go on from the frame the positions stopped at,
      // so a UV track longer than its position track runs on past its keys.
      const between = frame >= 0 && frame < uvFrames - 1;
      if(!between) frame = Math.max(0, Math.min(uvFrames - 1, frame));
      blendFrame(this.uvs, samples.uvTracks, uvFrames, 2, frame, between ? at - frame : 0, w);
    }
    this.held = w === 1 ? samples : null;
    this.heldAt = at;
    this.changed(positionFrames > 0, uvFrames > 0);
  }

  private changed(positions: boolean, uvs: boolean): void {
    for(const sink of this.sinks) sink(positions ? this.positions : null, uvs ? this.uvs : null);
  }
}

/** Blend a frame of the tracks, `next` of the way to the one after, into `out`. */
function blendFrame(out: Float32Array, tracks: Float32Array, frames: number, width: number, frame: number, next: number, weight: number): void {
  const count = Math.min(Math.floor(out.length / width), Math.floor(tracks.length / (frames * width)));
  const keep = 1 - weight;
  for(let v = 0; v < count; v++){
    const from = (v * frames + frame) * width;
    for(let c = 0; c < width; c++){
      const value = next ? tracks[from + c] * (1 - next) + tracks[from + width + c] * next : tracks[from + c];
      out[v * width + c] = keep ? out[v * width + c] * keep + value * weight : value;
    }
  }
}
