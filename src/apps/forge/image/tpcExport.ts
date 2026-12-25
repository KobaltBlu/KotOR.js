/**
 * TPC buffer writer from display-space RGBA + TXI text.
 *
 * @file tpcExport.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { ENCODING } from "@core/enums/graphics/tpc/Encoding";
import { TXIPROCEDURETYPE } from "@core/enums/graphics/txi/TXIPROCEDURETYPE";
import { TXITexType } from "@core/enums/graphics/txi/TXITexType";
import type { ITPCObjectOptions } from "@core/interface/resource/ITPCObjectOptions";
import { TPCObject } from "@core/resource/TPCObject";
import { TXI } from "@core/resource/TXI";
import { PixelManager } from "@core/utility/PixelManager";
import { displayRgbaToTpc, hasMeaningfulAlpha } from "@apps/forge/image/imageIo";
import {
  DEFAULT_ENCODE_POLICY,
  type ImageEncodePolicy,
  type ImageTPCFormat,
} from "@apps/forge/image/imageTypes";

const CUBE_FACE_ROTATIONS_CW = [3, 1, 0, 2, 0, 0];

function rotateRgbaCW(pixels: Uint8Array, width: number, height: number, turns: number): Uint8Array {
  let buf = new Uint8Array(pixels);
  let w = width;
  let h = height;
  const count = ((turns % 4) + 4) % 4;
  for (let i = 0; i < count; i++) {
    buf = PixelManager.Rotate90deg(buf, 4, w, h);
    const next = w;
    w = h;
    h = next;
  }
  return buf;
}

function unrotateCubemapStrip(rgba: Uint8Array, faceSize: number): Uint8Array {
  const out = new Uint8Array(faceSize * faceSize * 6 * 4);
  for (let face = 0; face < 6; face++) {
    const src = TPCObject.extractRgbaRect(rgba, faceSize, 0, face * faceSize, faceSize, faceSize);
    const loadTurns = CUBE_FACE_ROTATIONS_CW[face];
    const saveTurns = (4 - loadTurns) % 4;
    const restored = rotateRgbaCW(src, faceSize, faceSize, saveTurns);
    out.set(restored, face * faceSize * faceSize * 4);
  }
  return out;
}

export function encodePolicyFromTpc(tpc: TPCObject): ImageEncodePolicy {
  return {
    ...DEFAULT_ENCODE_POLICY,
    format: formatFromTpcHeader(tpc),
    alphaTest: Number.isFinite(tpc.header.alphaTest) ? tpc.header.alphaTest : 1.0,
    isCubemap: !!tpc.header.isCubemap || tpc.txi?.textureType === TXITexType.ENVMAP,
    mipPolicy: tpc.header.mipMapCount <= 1 ? "single-level" : "full-chain",
  };
}

export function formatFromTpcHeader(tpc: TPCObject): ImageTPCFormat {
  if (tpc.header.compressed) {
    return tpc.header.encoding == ENCODING.RGBA ? "dxt5" : "dxt1";
  }
  switch (tpc.header.encoding) {
    case ENCODING.GRAY:
      return "gray";
    case ENCODING.RGB:
      return "rgb";
    case ENCODING.BGRA:
      return "bgra";
    case ENCODING.RGBA:
    default:
      return "rgba";
  }
}

export function resolveTpcEncoding(
  policy: ImageEncodePolicy,
  rgba: Uint8Array | Uint8ClampedArray,
): { encoding: ENCODING; compressed: boolean } {
  switch (policy.format) {
    case "dxt1":
      return { encoding: ENCODING.RGB, compressed: true };
    case "dxt5":
      return { encoding: ENCODING.RGBA, compressed: true };
    case "rgb":
      return { encoding: ENCODING.RGB, compressed: false };
    case "rgba":
      return { encoding: ENCODING.RGBA, compressed: false };
    case "gray":
      return { encoding: ENCODING.GRAY, compressed: false };
    case "bgra":
      return { encoding: ENCODING.BGRA, compressed: false };
    case "auto":
    default:
      return hasMeaningfulAlpha(rgba, policy)
        ? { encoding: ENCODING.RGBA, compressed: true }
        : { encoding: ENCODING.RGB, compressed: true };
  }
}

export function cycleGridFromTxi(txiText: string): { numx: number; numy: number } | undefined {
  const txi = new TXI(txiText || "");
  if (txi.procedureType != TXIPROCEDURETYPE.CYCLE || txi.numx <= 0 || txi.numy <= 0) {
    return undefined;
  }
  return { numx: txi.numx, numy: txi.numy };
}

/**
 * The same file with other TXI text, its pixels left as they are: compressing
 * them again would lose quality. Undefined when the file's own text isn't
 * where its header says, or when the new text changes how the pixels are laid out.
 */
export function replaceTpcTxi(file: Uint8Array, txiText: string): Uint8Array | undefined {
  const tpc = new TPCObject({ file, filename: "" } as ITPCObjectOptions);
  const old = tpc.txi?.info || "";
  if (JSON.stringify(cycleGridFromTxi(old)) !== JSON.stringify(cycleGridFromTxi(txiText))) return undefined;
  const at = tpc.getTxiOffset();
  if (at > file.length) return undefined;
  const tail = file.subarray(at);
  const end = tail.indexOf(0);
  const found = new TextDecoder("latin1").decode(end < 0 ? tail : tail.subarray(0, end));
  // The text is read in lower case.
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  if (!same(found, old)) return undefined;
  if (same(txiText, old)) return new Uint8Array(file);

  const text = txiText.trim() ? `${txiText.trim()}\n\0` : "";
  const out = new Uint8Array(at + text.length);
  out.set(file.subarray(0, at));
  for (let i = 0; i < text.length; i++) out[at + i] = text.charCodeAt(i);
  return out;
}

export function buildTpcExportBuffer(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  txiText: string,
  policy: ImageEncodePolicy,
): Uint8Array {
  const fileRgba = displayRgbaToTpc(rgba, width, height);
  const cycle = cycleGridFromTxi(txiText);
  const cubemap = !!policy.isCubemap && !cycle && height === width * 6;
  const packed = cubemap ? unrotateCubemapStrip(fileRgba, width) : fileRgba;
  const resolved = resolveTpcEncoding(policy, rgba);
  return TPCObject.toExportBuffer({
    rgba: packed,
    width,
    height,
    encoding: resolved.encoding,
    compressed: resolved.compressed,
    alphaTest: policy.alphaTest,
    mipMapCount: policy.mipPolicy === "single-level" ? 1 : undefined,
    isCubemap: cubemap,
    cycle,
    txi: txiText,
  });
}
