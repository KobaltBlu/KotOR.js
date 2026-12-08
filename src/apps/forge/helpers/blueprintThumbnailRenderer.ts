/**
 * Offscreen renderer + queue for blueprint browser model thumbnails.
 *
 * @file blueprintThumbnailRenderer.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { Box3, Vector3 } from "@math";
import * as KotOR from "@apps/forge/KotOR";
import { UI3DRenderer } from "@apps/forge/UI3DRenderer";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { ForgeCreature } from "@apps/forge/module-editor/ForgeCreature";
import { ForgeDoor } from "@apps/forge/module-editor/ForgeDoor";
import { ForgePlaceable } from "@apps/forge/module-editor/ForgePlaceable";
import type { UtxPreviewObject } from "@apps/forge/helpers/utxPreview3D";
import {
  computeBlueprintThumbnailFingerprint,
  isBlueprintThumbnailType,
} from "@apps/forge/helpers/blueprintThumbnailFingerprint";
import {
  blueprintThumbnailCacheKey,
  getBlueprintThumbnailFromCache,
  installBlueprintThumbnailGameDataHook,
  putBlueprintThumbnailInCache,
} from "@apps/forge/helpers/blueprintThumbnailCache";
import { resolveBlueprintBuffer } from "@apps/forge/helpers/blueprintThumbnailResolve";
import { computeFocusDistance, expandFocusBounds } from "@apps/forge/module-editor/kernel/CameraFocusPolicy";
import type { BlueprintItem, BlueprintType } from "@apps/forge/states/modal/ModalBlueprintBrowserState";

const THUMB_SIZE = 256;

class ThumbnailJobQueue {
  private running = 0;
  private pending: Array<() => void> = [];

  constructor(private readonly concurrency: number = 2) {}

  run<T>(job: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const execute = () => {
        this.running++;
        job()
          .then(resolve, reject)
          .finally(() => {
            this.running--;
            this.pump();
          });
      };
      if (this.running < this.concurrency) {
        execute();
      } else {
        this.pending.push(execute);
      }
    });
  }

  private pump(): void {
    while (this.running < this.concurrency && this.pending.length > 0) {
      const next = this.pending.shift();
      next?.();
    }
  }
}

let sharedRenderer: UI3DRenderer | undefined;
let sharedCanvas: HTMLCanvasElement | undefined;
const queue = new ThumbnailJobQueue(2);
const inFlight = new Map<string, Promise<string | null>>();
/** The shared scene holds one model at a time: posing and photographing it waits its turn. */
let sceneTurn: Promise<unknown> = Promise.resolve();

function withScene<T>(job: () => Promise<T>): Promise<T> {
  const run = sceneTurn.then(job);
  sceneTurn = run.catch((): void => undefined);
  return run;
}

async function getSharedRenderer(): Promise<UI3DRenderer | null> {
  const thumbnailer = await KotOR.GpuSceneThumbnailer.shared();
  if (!thumbnailer) {
    return null;
  }
  if (!sharedCanvas) {
    sharedCanvas = document.createElement("canvas");
    sharedCanvas.width = THUMB_SIZE;
    sharedCanvas.height = THUMB_SIZE;
  }
  if (!sharedRenderer) {
    sharedRenderer = new UI3DRenderer(sharedCanvas, THUMB_SIZE, THUMB_SIZE);
    sharedRenderer.enabled = true;
    // Photographed by the thumbnailer, never attached to the page: its models are built there.
    sharedRenderer.drawOffscreen((mdl, options) => thumbnailer.createModel(mdl, options));
    installBlueprintThumbnailGameDataHook();
  }
  return sharedRenderer;
}

function createPreviewObject(type: BlueprintType, buffer: Uint8Array, resref: string): UtxPreviewObject {
  if (type === "utc") {
    return new ForgeCreature(buffer, resref);
  }
  if (type === "utd") {
    return new ForgeDoor(buffer, resref);
  }
  return new ForgePlaceable(buffer, resref);
}

function getPreviewModel(object: UtxPreviewObject): KotOR.Gpu.Node | undefined {
  const anyObj = object as ForgeCreature | ForgeDoor | ForgePlaceable;
  return anyObj.model ? anyObj.model : object.container;
}

/**
 * Centre the model and aim the camera at it from the front, a little above
 * and to the side, close enough that it fills the thumbnail. Bounds are the
 * drawn meshes only, as the viewport's Focus measures them (no emitters,
 * walkmeshes or shadow volumes).
 */
function frameModel(ui: UI3DRenderer, model: KotOR.Gpu.Node, type: BlueprintType): void {
  const oldRotZ = model.rotation.z;
  model.rotation.z = 0;
  model.position.set(0, 0, 0);
  model.updateWorldMatrix(true, true);

  const box = new Box3();
  expandFocusBounds(model, box, new Box3());
  if (box.isEmpty()) {
    box.setFromCenterAndSize(new Vector3(0, 0, 0), new Vector3(1, 1, 1));
  }
  const center = new Vector3();
  const size = new Vector3();
  box.getCenter(center);
  box.getSize(size);

  model.position.set(-center.x, -center.y, -center.z);

  const camera = ui.camera;
  const distance = computeFocusDistance({
    boxSize: size,
    fovDeg: camera.fov,
    aspect: 1,
    offset: type === "utd" ? 1.15 : 1.3,
    minDistance: 0.5,
  });
  // KotOR is Z-up; models face +Y, so look back at them from in front.
  const direction = new Vector3(0.45, 1, 0.5).normalize();
  camera.up.set(0, 0, 1);
  camera.position.copy(direction.multiplyScalar(distance));
  camera.near = Math.max(0.01, distance / 100);
  camera.far = distance * 10;
  camera.lookAt(0, 0, 0);
  ui.currentCamera = camera;
  camera.updateProjectionMatrix();

  model.rotation.z = oldRotZ;
}

/** The framed scene drawn offscreen with WebGPU, encoded like the canvas path. */
async function renderWithGpu(ui: UI3DRenderer): Promise<Blob | null> {
  const thumbnailer = await KotOR.GpuSceneThumbnailer.shared();
  if (!thumbnailer) {
    return null;
  }
  ui.camera.updateMatrixWorld();
  const pixels = await thumbnailer.capture({
    scene: ui.scene,
    currentCamera: ui.camera,
    clearColor: ui.clearColor,
    ambient: { r: 0.75, g: 0.75, b: 0.75 },
    sun: { r: 0.55, g: 0.55, b: 0.55 },
  }, THUMB_SIZE, THUMB_SIZE);
  if (!pixels) {
    return null;
  }
  const canvas = new OffscreenCanvas(THUMB_SIZE, THUMB_SIZE);
  canvas.getContext("2d")!.putImageData(new ImageData(pixels, THUMB_SIZE, THUMB_SIZE), 0, 0);
  return canvas.convertToBlob({ type: "image/webp", quality: 0.85 });
}

function disposePreviewObject(object: UtxPreviewObject, ui: UI3DRenderer): void {
  ui.detachObject(object.container);
  const anyObj = object as ForgeCreature | ForgeDoor | ForgePlaceable;
  if (anyObj.model) {
    try {
      anyObj.model.dispose();
    } catch {
      /* ignore */
    }
    anyObj.model = undefined as any;
  }
}

async function renderBlueprintThumbnail(
  type: BlueprintType,
  item: BlueprintItem,
  buffer: Uint8Array,
  fingerprint: string
): Promise<Blob | null> {
  if (!ForgeState.hasGameData) {
    return null;
  }

  const ui = await getSharedRenderer();
  if (!ui) {
    return null;
  }
  const object = createPreviewObject(type, buffer, item.resref);
  object.setContext(ui);

  try {
    await object.load();
    const model = getPreviewModel(object);
    if (!model) {
      return null;
    }

    const blob = await withScene(async () => {
      ui.attachObject(object.container, false);
      try {
        frameModel(ui, model, type);
        return await renderWithGpu(ui);
      } finally {
        ui.detachObject(object.container);
      }
    });
    if (blob) {
      const key = blueprintThumbnailCacheKey(type, item.source, item.resref);
      await putBlueprintThumbnailInCache(key, {
        blob,
        fingerprint,
        width: THUMB_SIZE,
        height: THUMB_SIZE,
        createdAt: Date.now(),
      });
    }
    return blob;
  } catch (e) {
    console.warn(`renderBlueprintThumbnail ${type}:${item.resref}`, e);
    return null;
  } finally {
    disposePreviewObject(object, ui);
  }
}

async function fetchThumbnailBlob(
  type: BlueprintType,
  item: BlueprintItem
): Promise<Blob | null> {
  const buffer = await resolveBlueprintBuffer(item, type);
  if (!buffer?.byteLength) {
    return null;
  }

  const fingerprint = computeBlueprintThumbnailFingerprint(type, buffer);
  const key = blueprintThumbnailCacheKey(type, item.source, item.resref);
  const cached = await getBlueprintThumbnailFromCache(key, fingerprint);
  if (cached?.blob) {
    return cached.blob;
  }

  return queue.run(() => renderBlueprintThumbnail(type, item, buffer, fingerprint));
}

/**
 * Returns an object URL for the blueprint thumbnail, or null when unavailable.
 * Caller should revoke the URL on unmount.
 */
export async function requestBlueprintThumbnail(
  type: BlueprintType,
  item: BlueprintItem
): Promise<string | null> {
  if (!isBlueprintThumbnailType(type) || !ForgeState.hasGameData) {
    return null;
  }

  const dedupeKey = blueprintThumbnailCacheKey(type, item.source, item.resref);
  const existing = inFlight.get(dedupeKey);
  if (existing) {
    return existing;
  }

  const promise = fetchThumbnailBlob(type, item).then((blob) => {
    inFlight.delete(dedupeKey);
    if (!blob) {
      return null;
    }
    return URL.createObjectURL(blob);
  }).catch((e): null => {
    inFlight.delete(dedupeKey);
    console.warn("requestBlueprintThumbnail", e);
    return null;
  });

  inFlight.set(dedupeKey, promise);
  return promise;
}

export async function prefetchBlueprintThumbnailCacheHit(
  type: BlueprintType,
  item: BlueprintItem
): Promise<string | null> {
  if (!isBlueprintThumbnailType(type) || !ForgeState.hasGameData) {
    return null;
  }
  const buffer = await resolveBlueprintBuffer(item, type);
  if (!buffer?.byteLength) {
    return null;
  }
  const fingerprint = computeBlueprintThumbnailFingerprint(type, buffer);
  const key = blueprintThumbnailCacheKey(type, item.source, item.resref);
  const cached = await getBlueprintThumbnailFromCache(key, fingerprint);
  if (!cached?.blob) {
    return null;
  }
  return URL.createObjectURL(cached.blob);
}
