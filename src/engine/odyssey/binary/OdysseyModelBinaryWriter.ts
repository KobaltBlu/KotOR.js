/**
 * Binary save path for Odyssey models (MDL + MDX).
 *
 * - MDX: regenerated from parsed mesh vertex data via
 *   {@link OdysseyModelBinaryMdxWriter} (default), unless `preferSourceMdx`
 *   returns the preserved `sourceMdx` bytes.
 * - MDL: with `preferSourceMdl` (the default) and the model's source bytes
 *   kept, those bytes are returned with their MDX sizes patched. Otherwise,
 *   or with no source, the MDL is written from the node graph by
 *   {@link OdysseyModelBinaryMdlWriter}.
 */
import type { OdysseyModelEngine } from "@core/enums/odyssey/OdysseyModelEngine";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { MDL_WRAPPER_SIZE } from "@engine/odyssey/binary/OdysseyModelBinaryLayout";
import { OdysseyModelBinaryMdxWriter } from "@engine/odyssey/binary/OdysseyModelBinaryMdxWriter";
import { OdysseyModelBinaryMdlWriter } from "@engine/odyssey/binary/OdysseyModelBinaryMdlWriter";
import { prepareModelForBinary } from "@engine/odyssey/binary/prepareModelForBinary";

export interface OdysseyModelBinaryBuffers {
  mdl: Uint8Array;
  mdx: Uint8Array;
}

export interface OdysseyModelBinaryWriteOptions {
  /**
   * When true and the model was loaded with `preserveSourceBinary`, return the
   * original MDL bytes unchanged (MDX may still be regenerated).
   */
  preferSourceMdl?: boolean;
  /** When true, return the original MDX bytes if preserved. */
  preferSourceMdx?: boolean;
  /** When true (default), rebuild MDX from parsed mesh data when not using source. */
  regenerateMdx?: boolean;
  /**
   * The game to write for when the model wasn't read from a binary file
   * (one imported from ASCII, say): its header words are that game's.
   */
  game?: OdysseyModelEngine;
}

/**
 * Serializes {@link OdysseyModel} to paired MDL/MDX binary files.
 */
export class OdysseyModelBinaryWriter {
  static write(
    model: OdysseyModel,
    options: OdysseyModelBinaryWriteOptions = {},
  ): OdysseyModelBinaryBuffers {
    const preferSourceMdl = options.preferSourceMdl !== false;
    const preferSourceMdx = options.preferSourceMdx === true;
    const regenerateMdx = options.regenerateMdx !== false;

    const useSourceMdl = !!model.sourceMdl?.length && preferSourceMdl;
    if (!useSourceMdl) {
      prepareModelForBinary(model, options.game);
    }

    let mdx: Uint8Array;
    if (preferSourceMdx && model.sourceMdx?.length) {
      mdx = model.sourceMdx.slice();
    } else if (regenerateMdx || !useSourceMdl) {
      mdx = OdysseyModelBinaryMdxWriter.write(model);
    } else {
      mdx = new Uint8Array(0);
    }

    let mdl: Uint8Array;
    if (useSourceMdl) {
      mdl = model.sourceMdl.slice();
      if (regenerateMdx && !preferSourceMdx) {
        mdl = OdysseyModelBinaryWriter.patchWrapperMdxSize(mdl, mdx.length);
      }
    } else {
      mdl = OdysseyModelBinaryMdlWriter.write(model, mdx.length);
    }
    if (model.modelHeader && !preferSourceMdx) {
      model.modelHeader.mdxSize = mdx.length;
    }

    return { mdl, mdx };
  }

  /** Rewrites wrapper `mdx_file_size` and model-header `mdx_size` when MDX is regenerated. */
  private static patchWrapperMdxSize(mdl: Uint8Array, mdxSize: number): Uint8Array {
    const out = mdl.slice();
    const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
    if (out.byteLength >= MDL_WRAPPER_SIZE) {
      view.setUint32(8, mdxSize, true);
    }
    const contentMdxSizeOff = MDL_WRAPPER_SIZE + 0xb0;
    if (out.byteLength >= contentMdxSizeOff + 4) {
      view.setUint32(contentMdxSizeOff, mdxSize, true);
    }
    return out;
  }
}
