import type { OdysseyModelNodeAnimMesh } from "@engine/odyssey/OdysseyModelNodeAnimMesh";
import type { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";

/**
 * The two ways a model keeps an animated mesh's samples.
 *
 * As authored they are rows of three, one frame after another. The games play
 * them from tracks instead: all of the first vertex's frames, then all of the
 * second's, with three floats a frame for positions and two for UVs.
 */

type Row = [number, number, number];

/**
 * Tracks for `vertexCount` vertices from authored rows, `rowsPerFrame` to a frame. Rows short of a whole frame are left out.
 * `rowOf` gives the row in a frame each vertex takes, where they aren't numbered alike.
 */
export function packTracks(rows: ArrayLike<ArrayLike<number>>, rowsPerFrame: number, vertexCount: number, width: 2 | 3, rowOf?: ArrayLike<number>): { frames: number; tracks: Float32Array } {
  const frames = rowsPerFrame > 0 && vertexCount > 0 ? Math.floor(rows.length / rowsPerFrame) : 0;
  const tracks = new Float32Array(frames * vertexCount * width);
  for(let v = 0; v < vertexCount; v++){
    const at = rowOf?.[v] ?? v;
    if(at >= rowsPerFrame) continue;
    for(let f = 0; f < frames; f++){
      const row = rows[f * rowsPerFrame + at];
      for(let c = 0; c < width; c++) tracks[(v * frames + f) * width + c] = row[c];
    }
  }
  return { frames, tracks };
}

/** The authored rows tracks were made from. */
export function unpackTracks(tracks: ArrayLike<number>, frames: number, width: 2 | 3): Row[] {
  const vertexCount = frames > 0 ? Math.floor(tracks.length / (frames * width)) : 0;
  const rows: Row[] = new Array(frames * vertexCount);
  for(let v = 0; v < vertexCount; v++){
    for(let f = 0; f < frames; f++){
      const at = (v * frames + f) * width;
      rows[f * vertexCount + v] = [tracks[at], tracks[at + 1], width === 3 ? tracks[at + 2] : 0];
    }
  }
  return rows;
}

/** Work out a mesh's tracks from its authored rows, for `vertexCount` vertices and as many UVs a frame as `uvCount`. */
export function packAnimMesh(mesh: OdysseyModelNodeAnimMesh, vertexCount: number, uvCount: number = vertexCount): void {
  const positions = packTracks(mesh.animVerts, vertexCount, vertexCount, 3);
  mesh.positionFrames = positions.frames;
  mesh.positionTracks = positions.tracks;
  const uvs = packTracks(mesh.animTVerts, uvCount, vertexCount, 2);
  mesh.uvFrames = uvs.frames;
  mesh.uvTracks = uvs.tracks;
}

/** The first frame of each vertex's track. */
function firstFrame(tracks: ArrayLike<number>, frames: number, width: 2 | 3): Float32Array {
  const count = Math.floor(tracks.length / (frames * width));
  const out = new Float32Array(count * width);
  for(let v = 0; v < count; v++){
    for(let c = 0; c < width; c++) out[v * width + c] = tracks[v * frames * width + c];
  }
  return out;
}

/** A mesh's vertices and first UV set before any clip plays: an animated mesh with samples of its own starts on the first of them. */
export function startingShape(node: Pick<OdysseyModelNodeMesh, 'vertices' | 'tvectors'>): { vertices: ArrayLike<number>; uvs: ArrayLike<number> | undefined } {
  let vertices: ArrayLike<number> = node.vertices;
  let uvs: ArrayLike<number> | undefined = node.tvectors?.[0];
  const { positionFrames = 0, positionTracks, uvFrames = 0, uvTracks } = node as Partial<OdysseyModelNodeAnimMesh>;
  if(positionFrames > 0 && positionTracks!.length >= positionFrames * vertices.length) vertices = firstFrame(positionTracks!, positionFrames, 3);
  if(uvFrames > 0 && uvTracks!.length >= uvFrames * (vertices.length / 3) * 2) uvs = firstFrame(uvTracks!, uvFrames, 2);
  return { vertices, uvs };
}
