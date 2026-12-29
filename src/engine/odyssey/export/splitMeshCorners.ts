/**
 * Text models number a mesh's positions and UVs apart: each face corner names
 * one of each. A drawn vertex holds both, and one normal, so a position that
 * corners give different UVs or normals becomes several vertices.
 */

export type TextFace = { a: number; b: number; c: number; materialIndex: number; smoothingGroup: number };

export type TextMesh = {
  /** Three floats a position. */
  verts: ArrayLike<number>;
  faces: ReadonlyArray<TextFace>;
  /** Each UV set the mesh has, two floats a row, and the row each face corner takes. */
  uvSets: ReadonlyArray<{ rows: ArrayLike<number>; corners: ArrayLike<number> } | undefined>;
};

/** Where each vertex of a split mesh came from in the text. */
export type CornerSplit = {
  vertexCount: number;
  uvCount: number;
  /** For each vertex, its row in "verts". */
  verts: Uint32Array;
  /** For each vertex, its row in each set of "tverts". */
  uvs: (Uint32Array | undefined)[];
  /** For each vertex, its normal. */
  normals: Float32Array;
  /** The vertex of each face corner. */
  corners: Uint32Array;
};

/**
 * A corner's normal: the sum, weighted by area, of its own face's and of those
 * that use the same position and share a smoothing group with it. A face in
 * group 0 shares with none, so its edges are hard.
 */
function cornerNormals({ verts, faces }: TextMesh): Float32Array {
  const of = faces.map(({ a, b, c }) => {
    const edge = (from: number, to: number) => [0, 1, 2].map((k) => (verts[to * 3 + k] || 0) - (verts[from * 3 + k] || 0));
    const u = edge(a, b), w = edge(a, c);
    return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  });
  const using = new Map<number, number[]>();
  faces.forEach((face, f) => new Set([face.a, face.b, face.c]).forEach((v) => {
    const list = using.get(v);
    if (list) list.push(f); else using.set(v, [f]);
  }));
  const out = new Float32Array(faces.length * 9);
  faces.forEach((face, f) => [face.a, face.b, face.c].forEach((v, corner) => {
    const sum = [0, 0, 0];
    for (const other of using.get(v)!) {
      if (other === f || (faces[other].smoothingGroup & face.smoothingGroup)) of[other].forEach((n, k) => { sum[k] += n; });
    }
    const length = Math.hypot(...sum) || 1;
    sum.forEach((n, k) => { out[(f * 3 + corner) * 3 + k] = n / length; });
  }));
  return out;
}

/** For each row, the first row with the same UV. */
function sameUvs(rows: ArrayLike<number>): Uint32Array {
  const first = new Map<string, number>();
  return Uint32Array.from({ length: rows.length / 2 }, (_, i) => {
    const key = `${rows[i * 2]},${rows[i * 2 + 1]}`;
    if (!first.has(key)) first.set(key, i);
    return first.get(key)!;
  });
}

/**
 * Split a mesh's vertices so that each has one position, UV and normal. None
 * is needed, and undefined comes back, when they are numbered together already.
 *
 * `keepUvRows` keeps equal UVs apart, for a mesh whose UV rows move on their own.
 */
export function splitMeshCorners(mesh: TextMesh, keepUvRows: boolean = false): CornerSplit | undefined {
  const { verts, faces, uvSets } = mesh;
  const vertexCount = verts.length / 3;
  if (!faces.length || !vertexCount) return undefined;
  const normals = cornerNormals(mesh);
  const same = uvSets.map((set) => set && !keepUvRows ? sameUvs(set.rows) : undefined);

  let together = uvSets.every((set) => !set || set.rows.length / 2 === vertexCount);
  const normalOf = new Map<number, string>();
  const made = new Map<string, number>();
  const from: number[] = [];
  const corners = new Uint32Array(faces.length * 3);
  faces.forEach((face, f) => [face.a, face.b, face.c].forEach((v, k) => {
    const corner = f * 3 + k;
    // Rounded, so that two faces in one plane share a vertex. The 0 drops the sign of -0.
    const normal = [0, 1, 2].map((n) => Math.round(normals[corner * 3 + n] * 1e4) + 0).join();
    if ((normalOf.get(v) ?? normal) !== normal) together = false;
    normalOf.set(v, normal);
    const uvs = uvSets.map((set, i) => {
      if (!set) return -1;
      const row = set.corners[corner] ?? 0;
      if (row !== v) together = false;
      return same[i]?.[row] ?? row;
    });
    const key = [v, ...uvs, normal].join();
    let at = made.get(key);
    if (at === undefined) {
      made.set(key, at = from.length);
      from.push(corner);
    }
    corners[corner] = at;
  }));
  if (together) return undefined;

  const vertexAt = (corner: number) => { const f = faces[Math.floor(corner / 3)]; return [f.a, f.b, f.c][corner % 3]; };
  return {
    vertexCount,
    uvCount: (uvSets[0]?.rows.length ?? 0) / 2,
    verts: Uint32Array.from(from, vertexAt),
    uvs: uvSets.map((set) => set && Uint32Array.from(from, (corner) => set.corners[corner] ?? 0)),
    normals: Float32Array.from({ length: from.length * 3 }, (_, i) => normals[from[Math.floor(i / 3)] * 3 + i % 3]),
    corners,
  };
}

/** `values` with the rows, `width` wide, that `rows` names. */
export function pickRows(values: ArrayLike<number>, rows: ArrayLike<number>, width: number): Float32Array {
  const out = new Float32Array(rows.length * width);
  for (let i = 0; i < rows.length; i++) {
    for (let k = 0; k < width; k++) out[i * width + k] = values[rows[i] * width + k] ?? 0;
  }
  return out;
}
