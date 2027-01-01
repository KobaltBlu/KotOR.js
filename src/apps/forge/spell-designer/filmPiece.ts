import { Vector3 } from "@math";
import * as KotOR from "@apps/forge/KotOR";
import { readPng } from "@apps/forge/image/pngIo";
import { copyLayer } from "@apps/forge/spell-designer/copyLayer";
import { colorsOf, goneAt, layerAsCame, timesOf } from "@apps/forge/spell-designer/layerSettings";
import { gamePictures } from "@apps/forge/spell-designer/loadPictures";
import { emptyEffect, picturesOf } from "@apps/forge/spell-designer/parts";
import type { Piece } from "@apps/forge/spell-designer/pieces";
import { bestStill, type Frame } from "@apps/forge/spell-designer/pickStill";
import { FORGE_PICTURES } from "@apps/forge/spell-designer/startEffect";

/** Pixels to a side of a picture. */
const SIZE = 192;
/** Pixels to a side while looking for where and when to take it. */
const LOOK_SIZE = 96;
const LOOKS = 9;
/** Seconds of a piece that are looked at. */
const LONGEST = 3;
/** How far off it is looked for, in meters. What is further than about 7 from the middle is cut off. */
const FAR = 17;
const FOV = 45;
const HALF = Math.tan((FOV * Math.PI) / 360);
/** Nearer than this, a spark is a blur. */
const NEAREST = 0.6;
/** Room around it. A bolt goes another way each time. */
const ROOM = 1.15;
const BOLT_ROOM = 1.6;
/** Something that takes up less than this much of the first look is looked at again from nearer. */
const SMALL = 0.2;
/** Where to look for what could not be seen from afar, in meters. */
const NEAR = 4;
const TRIES = 3;
/** How fast something that leaves a trail goes round, in radians a second. */
const ROUND = 4;
/** From in front, a little to the side and above. What lies flat or faces away is seen from straight above or from behind. */
const FROM = new Vector3(0.45, 1, 0.5).normalize();
const ABOVE = new Vector3(0.1, 0.3, 1).normalize();
const BACK = new Vector3(-0.45, -1, -0.5).normalize();
const MIDDLE = new Vector3(0, 0, 1);
/** Gray enough for dark smoke to show. */
const BACKDROP = { r: 0.1, g: 0.115, b: 0.14 };
const NONE = { r: 0, g: 0, b: 0 };
/** What is behind a piece that only bends what is there. */
const LINES = "forge_lines";
/** How far behind, in meters. */
const BEHIND = 3;

type Model = KotOR.OdysseyModel;
/** What is looked at, from how far off, and from which side. */
interface Camera { to: Vector3; off: number; from: Vector3 }

/** The effect with nothing but this piece, as its file would hold it. */
function effectOf({ from, layer, type }: Piece): { model: Model; moments: number[] } {
  const model = emptyEffect("v_piece", from.engine);
  const effect = { layers: [] as Parameters<typeof copyLayer>[3]["layers"] };
  const copy = copyLayer(from, layer, model, effect);
  const { starts } = timesOf(model, copy) ?? { starts: 0 };
  const until = Math.min(Math.max(goneAt(model, copy), starts + 0.3), starts + LONGEST);
  // Most of them do the most just after they begin.
  const moments = Array.from({ length: LOOKS }, (_, i) => starts + (until - starts) * (i / LOOKS) ** 1.5);
  const { mdl, mdx } = KotOR.OdysseyModelBinaryWriter.write(model, { preferSourceMdl: false, game: model.engine });
  return { model: KotOR.OdysseyModel.FromBuffers(mdl, mdx, { preserveSourceBinary: false }), moments };
}

/** What is to the right and what is up in a picture from there. */
function sidesOf(from: Vector3): [right: Vector3, up: Vector3] {
  const right = new Vector3().crossVectors(new Vector3(0, 0, 1), from).normalize();
  return [right, new Vector3().crossVectors(from, right)];
}

/** A pattern some way behind, that looks the same from any distance. */
function linesBehind(engine: Model["engine"], { to, off, from }: Camera): Model {
  const model = emptyEffect("v_lines", engine);
  const [right, up] = sidesOf(from);
  const half = (off + BEHIND) * HALF * 1.2;
  const corner = (x: number, y: number): [number, number, number] => {
    const at = to.clone().addScaledVector(from, -BEHIND).addScaledVector(right, x * half).addScaledVector(up, y * half);
    return [at.x, at.y, at.z];
  };
  KotOR.addGlowingMesh(model, model.rootNode, "lines", {
    texture: LINES, vertices: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], uvs: [[0, 0], [1, 0], [1, 1], [0, 1]],
    faces: [[0, 1, 2], [0, 2, 3], [2, 1, 0], [3, 2, 0]],
  });
  return model;
}

function linesPicture(): Uint8Array {
  const pixels = new Uint8Array(512 * 512 * 4);
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) pixels.set(x % 32 < 4 || y % 32 < 4 ? [90, 130, 170, 255] : [14, 18, 24, 255], (y * 512 + x) * 4);
  return pixels;
}

async function readAsset(url: string): Promise<{ width: number; height: number; pixels: Uint8Array }> {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url} could not be read.`);
  return readPng(new Uint8Array(await answer.arrayBuffer()));
}

let defined: { by: unknown; names: Set<string> } | undefined;

/** Pictures the game does not have, each put in once. */
async function definePictures(thumbnailer: KotOR.GpuSceneThumbnailer, names: readonly string[]): Promise<void> {
  if (defined?.by !== thumbnailer) defined = { by: thumbnailer, names: new Set() };
  for (const name of names) {
    if (defined.names.has(name)) continue;
    defined.names.add(name);
    if (name === LINES) {
      await thumbnailer.definePicture(name, linesPicture(), 512, 512, "blending additive");
      continue;
    }
    const picture = FORGE_PICTURES.find((each) => each.name === name);
    if (!picture) continue;
    const { pixels, width, height } = await readAsset(picture.url);
    await thumbnailer.definePicture(name, pixels, width, height, picture.txi);
  }
}

function toBlob(pixels: Uint8ClampedArray<ArrayBuffer>): Promise<Blob> {
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  canvas.getContext("2d")!.putImageData(new ImageData(pixels, SIZE, SIZE), 0, 0);
  return canvas.convertToBlob({ type: "image/webp", quality: 0.85 });
}

/** A light shows nothing itself, so its picture is a glow in its color. */
function pictureOfLight({ from, layer }: Piece): Promise<Blob> {
  const [r, g, b] = (colorsOf(layerAsCame(from, layer)).color ?? [1, 1, 1]).map((value) => Math.round(value * 255));
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const context = canvas.getContext("2d")!;
  context.fillStyle = `rgb(${[BACKDROP.r, BACKDROP.g, BACKDROP.b].map((value) => Math.round(value * 255)).join()})`;
  context.fillRect(0, 0, SIZE, SIZE);
  const glow = context.createRadialGradient(SIZE / 2, SIZE / 2, 0, SIZE / 2, SIZE / 2, SIZE / 2);
  for (const [at, alpha] of [[0, 1], [0.25, 0.55], [0.6, 0.15], [1, 0]]) glow.addColorStop(at, `rgba(${r},${g},${b},${alpha})`);
  context.fillStyle = glow;
  context.fillRect(0, 0, SIZE, SIZE);
  return canvas.convertToBlob({ type: "image/webp", quality: 0.85 });
}

/**
 * Play a piece where nobody sees it and take its picture when there is the most of it, from as near as it fits.
 * Nothing for one that shows nothing by itself.
 */
export async function filmPiece(piece: Piece): Promise<Blob | undefined> {
  if (piece.type === "light") return pictureOfLight(piece);
  const thumbnailer = await KotOR.GpuSceneThumbnailer.shared();
  if (!thumbnailer) throw new Error("This browser can't draw the pictures.");
  await definePictures(thumbnailer, [...(piece.pictures ?? []), ...(piece.type === "bend" ? [LINES] : [])]);
  const { model, moments } = effectOf(piece);
  if (piece.source === "project") {
    // It may have been drawn over, or be from another project that has the same name for something else.
    const game = gamePictures();
    for (const name of picturesOf(model).filter((each) => !game.has(each))) {
      thumbnailer.forgetPicture(name);
      defined?.names.delete(name);
    }
  }

  const play = async (size: number, at: readonly number[], camera: Camera, isThere = true, isCarried = false): Promise<Frame[]> => {
    const scene = new KotOR.Gpu.Scene();
    const lens = new KotOR.Gpu.PerspectiveCamera(FOV, 1, 0.05, 200);
    lens.up.set(0, 0, 1);
    lens.position.copy(camera.to).addScaledVector(camera.from, camera.off);
    lens.lookAt(camera.to.x, camera.to.y, camera.to.z);
    lens.updateMatrixWorld();
    const shown = await Promise.all([...(isThere ? [model] : []), ...(piece.type === "bend" ? [linesBehind(model.engine, camera)] : [])]
      // A stage that is open has every other model wait for its own next frame.
      .map((each) => thumbnailer.createModel(each, { animatedByOwner: true })));
    try {
      await Promise.all(shown.map((each) => each.ready));
      for (const each of shown) {
        scene.add(each);
        each.playAnimation(each.sourceModel.animations[0], false);
      }
      let time = 0;
      const light = { r: 0.6, g: 0.6, b: 0.6 };
      return await thumbnailer.film({ scene: scene as never, currentCamera: lens, clearColor: piece.type === "bend" ? NONE : BACKDROP, ambient: light, sun: light }, size, at, (delta) => {
        time += delta;
        if (isCarried) shown[0].position.set(Math.cos(time * ROUND), Math.sin(time * ROUND), MIDDLE.z);
        for (const each of shown) each.update(delta);
      });
    } finally {
      for (const each of shown) each.dispose();
    }
  };

  const look = async (camera: Camera, isCarried = false): Promise<Camera & { moment: number; half: number } | undefined> => {
    const [empty] = await play(LOOK_SIZE, [0], camera, false);
    const best = bestStill(await play(LOOK_SIZE, moments, camera, true, isCarried), empty, LOOK_SIZE);
    if (!best) return undefined;
    // From what is seen there to where that is, on a plane through what it looks at.
    const [right, up] = sidesOf(camera.from);
    const to = camera.to.clone().addScaledVector(right, best.x * HALF * camera.off).addScaledVector(up, best.y * HALF * camera.off);
    const room = piece.type === "lightning" ? BOLT_ROOM : ROOM;
    return { to, off: Math.min(FAR, Math.max(NEAREST, best.half * room * camera.off)), from: camera.from, moment: moments[best.index], half: best.half };
  };
  let found = await look({ to: MIDDLE, off: FAR, from: FROM });
  if (found && found.half < SMALL) found = await look({ to: found.to, off: Math.max(NEAREST, found.off * 2), from: FROM }) ?? found;
  for (const to of [new Vector3(), MIDDLE]) for (const from of [FROM, ABOVE, BACK]) found ??= await look({ to, off: NEAR, from });
  // A trail is only there behind something that moves.
  const isCarried = !found;
  if (!found) found = await look({ to: MIDDLE, off: NEAR * 1.5, from: FROM }, true);
  if (!found) return undefined;
  const [empty] = await play(SIZE, [0], found, false);
  let still: Frame | undefined;
  // Some of what is random comes out with next to nothing in it now and then.
  for (let tries = 0; tries < TRIES; tries++) {
    [still] = await play(SIZE, [found.moment], found, true, isCarried);
    if (still && bestStill([still], empty, SIZE)) break;
  }
  return still && toBlob(still);
}
