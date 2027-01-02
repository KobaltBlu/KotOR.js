import { BitReaderLE } from '@engine/video/BitReaderLE';
import { idctPut, idctAdd, idctAddDC, scaleBlock, addPixels8 } from '@engine/video/binkIdct';
import { bink_scan, bink_patterns, bink_intra_quant, bink_inter_quant } from '@engine/video/binkData';
import { readTree, getHuff, Tree } from '@engine/video/vlc';

export class BinkDecodeError extends Error {
    constructor(message: string, public readonly isTruncated: boolean = false) {
        super(message);
        this.name = 'BinkDecodeError';
    }
}

export interface YUVFrame {
    width: number;
    height: number;
    y: Uint8Array;
    u: Uint8Array;
    v: Uint8Array;
    linesizeY: number;
    linesizeU: number;
    linesizeV: number;
}

/** Visible chroma width — FFmpeg floor-half (`avctx->width >> is_chroma`). */
export function binkChromaVisibleWidth(width: number): number {
    return width >> 1;
}

/**
 * Horizontally padded strides matching the block grid (and SCALED_BLOCK 16-wide writes).
 * Vertical sizes stay ceil-to-block as in FFmpeg's padded allocation.
 */
export function computeBinkFrameLayout(width: number, height: number): {
    yStride: number;
    cStride: number;
    yBh: number;
    cBh: number;
    chromaVisibleW: number;
    chromaVisibleH: number;
} {
    const yStride = ((width + 15) >> 4) << 4;
    const cStride = ((width + 15) >> 4) << 3;
    const yBh = ((height + 7) >> 3) << 3;
    const cBh = ((height + 15) >> 4) << 3;
    return {
        yStride,
        cStride,
        yBh,
        cBh,
        chromaVisibleW: binkChromaVisibleWidth(width),
        chromaVisibleH: (height + 1) >> 1,
    };
}

/**
 * FFmpeg ref_end offset: last valid 8×8 block start in the plane.
 * `ref_end = ref_start + (bw - 1 + linesize * (bh - 1)) * 8`
 */
export function binkRefMaxOffset(bw: number, bh: number, stride: number): number {
    return ((bw - 1) + stride * (bh - 1)) * 8;
}

/** Zero luma and set chroma to neutral (128). Used on pool checkout. */
export function clearYUVFrame(frame: YUVFrame): void {
    frame.y.fill(0);
    frame.u.fill(128);
    frame.v.fill(128);
}

/**
 * Copy a scaled 16×16 block into a plane with row/column clamps so writes never
 * cross the stride (next row) or exceed the allocated buffer.
 */
export function writeScaledBlockClamped(
    dst: Uint8Array,
    dstOff: number,
    stride: number,
    tmp: Uint8Array,
    blockRow: number,
    planeHeight: number,
): void {
    const rowsToWrite = Math.min(16, Math.max(0, planeHeight - blockRow * 8));
    const colInRow = dstOff - Math.floor(dstOff / stride) * stride;
    const colsToWrite = Math.min(16, Math.max(0, stride - colInRow));
    for (let j = 0; j < rowsToWrite; j++) {
        const s = j * 16;
        const d = dstOff + j * stride;
        for (let i = 0; i < colsToWrite; i++) dst[d + i] = tmp[s + i];
    }
}

/**
 * BinkVideoDecoder class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file BinkVideoDecoder.ts
 * @see https://github.com/FFmpeg/FFmpeg/blob/release/3.4/libavcodec/bink.c
 * @autthor Lachjames <https://github.com/Lachjames> (Ported from FFmpeg)
 * @author KobaltBlu <https://github.com/KobaltBlu> (Modified for KotOR JS)
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class BinkVideoDecoder {
    private width: number;
    private height: number;
    private version: string;
    private swapPlanes: boolean;
    private hasAlpha: boolean;
    private last?: YUVFrame;
    private frameNum = 0;
    private framePool?: [YUVFrame, YUVFrame];
    private framePoolIndex = 0;
    private alphaPlane?: Uint8Array;

    // Reusable buffers to avoid allocations
    private static readonly intraDct = new Int32Array(64);
    private static readonly scaledBlk = new Uint8Array(64);
    private static readonly scaledTmp = new Uint8Array(256); // 16*16
    private static readonly residueBlock = new Int16Array(64);

    constructor(width: number, height: number, versionChar: string, hasAlpha = false) {
        this.width = width;
        this.height = height;
        this.version = versionChar;
        this.swapPlanes = versionChar >= 'h';
        this.hasAlpha = hasAlpha;
    }

    decodePacketToFrame(pkt: Uint8Array): YUVFrame {
        try {
            const w = this.width, h = this.height;
            // Horizontally padded strides (16-aligned luma, block-grid chroma) + vertical
            // block padding — matches FFmpeg get_buffer linesize padding enough for SCALED_BLOCK.
            const { yStride, cStride, yBh, cBh } = computeBinkFrameLayout(w, h);
            const frame = this.getFrameBuffer(w, h, yStride, cStride, yBh, cBh);

            // A packet that failed part-way may have left coefficients behind
            BinkVideoDecoder.intraDct.fill(0);

            const br = new BitReaderLE(pkt);
            const bitsCount = pkt.length << 3;

            // If stream has alpha, consume its plane first (Bink >= 'i') to keep bitstream aligned
            if (this.hasAlpha) {
                if (this.version >= 'i') br.skipBits(32);
                if (!this.alphaPlane || this.alphaPlane.length !== (yStride * yBh)) {
                    this.alphaPlane = new Uint8Array(yStride * yBh);
                } else {
                    this.alphaPlane.fill(0);
                }
                const aFrame: YUVFrame = {
                    width: w, height: h,
                    y: this.alphaPlane,
                    u: new Uint8Array(0), v: new Uint8Array(0),
                    linesizeY: yStride, linesizeU: 0, linesizeV: 0,
                };
                this.decodePlane(br, aFrame, 0, false);
            }

            // For revisions >= 'i', a 32-bit YUV-data-size field precedes the planes
            if (this.version >= 'i') br.skipBits(32);

            let planesDecoded = 0;
            for (let plane = 0; plane < 3; plane++) {
                const plane_idx = (!plane || !this.swapPlanes) ? plane : (plane ^ 3);
                const isChroma = plane !== 0;
                this.decodePlane(br, frame, plane_idx, isChroma);
                planesDecoded = plane + 1;
                // Match FFmpeg: bail out if all bits consumed (remaining planes stay zeroed)
                if (br.getBitPos() >= bitsCount) break;
            }
            if (planesDecoded < 3) {
                this.clearRemainingPlanes(frame, planesDecoded);
            }

            this.last = frame;
            this.framePoolIndex ^= 1;
            this.frameNum++;
            return frame;
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            const isTruncated = message.includes('readBits beyond end') || message.includes('not enough bits');
            throw new BinkDecodeError(`BinkVideoDecoder: Failed to decode packet (${pkt.length} bytes): ${message}`, isTruncated);
        }
    }

    private getFrameBuffer(w: number, h: number, yStride: number, cStride: number, yBh: number, cBh: number): YUVFrame {
        if (!this.framePool) {
            this.framePool = [
                {
                    width: w,
                    height: h,
                    y: new Uint8Array(yStride * yBh),
                    u: new Uint8Array(cStride * cBh),
                    v: new Uint8Array(cStride * cBh),
                    linesizeY: yStride,
                    linesizeU: cStride,
                    linesizeV: cStride,
                },
                {
                    width: w,
                    height: h,
                    y: new Uint8Array(yStride * yBh),
                    u: new Uint8Array(cStride * cBh),
                    v: new Uint8Array(cStride * cBh),
                    linesizeY: yStride,
                    linesizeU: cStride,
                    linesizeV: cStride,
                },
            ];
        }

        const frame = this.framePool[this.framePoolIndex];
        frame.width = w;
        frame.height = h;
        // Full clear: two-frame pool would otherwise leak N−2 pixels in undecoded regions.
        clearYUVFrame(frame);
        return frame;
    }

    private clearRemainingPlanes(frame: YUVFrame, planesDecoded: number): void {
        for (let plane = planesDecoded; plane < 3; plane++) {
            const plane_idx = (!plane || !this.swapPlanes) ? plane : (plane ^ 3);
            const isChroma = plane !== 0;
            // Floor-half chroma visible width (FFmpeg); padding cleared via clearPlanePadding.
            const w = isChroma ? binkChromaVisibleWidth(this.width) : this.width;
            const h = isChroma ? ((this.height + 1) >> 1) : this.height;
            const stride = plane_idx === 0 ? frame.linesizeY : (plane_idx === 1 ? frame.linesizeU : frame.linesizeV);
            const base = plane_idx === 0 ? frame.y : (plane_idx === 1 ? frame.u : frame.v);
            const fill = isChroma ? 128 : 0;
            for (let row = 0; row < h; row++) {
                base.fill(fill, row * stride, row * stride + w);
            }
            this.clearPlanePadding(base, stride, w, h);
        }
    }

    private clearPlanePadding(base: Uint8Array, stride: number, visibleW: number, visibleH: number): void {
        // Padding stays 0; visible chroma is neutralized separately when needed.
        if (stride > visibleW) {
            for (let row = 0; row < visibleH; row++) {
                const rowOff = row * stride;
                base.fill(0, rowOff + visibleW, rowOff + stride);
            }
        }
        const tailStart = visibleH * stride;
        if (tailStart < base.length) base.fill(0, tailStart);
    }

    private decodePlane(br: BitReaderLE, frame: YUVFrame, plane_idx: number, isChroma: boolean) {
        const w = isChroma ? (this.width >> 1) : this.width;
        const h = isChroma ? ((this.height + 1) >> 1) : this.height;
        const stride = plane_idx === 0 ? frame.linesizeY : (plane_idx === 1 ? frame.linesizeU : frame.linesizeV);
        const base = plane_idx === 0 ? frame.y : (plane_idx === 1 ? frame.u : frame.v);

        const bw = isChroma ? ((this.width + 15) >> 4) : ((this.width + 7) >> 3);
        const bh = isChroma ? ((this.height + 15) >> 4) : ((this.height + 7) >> 3);

        const c = new PlaneContext(br, this.version, w, bw, bh, base, stride, this.getPrevPlane(plane_idx));

        // BIKk plane fill shortcut: if bit is set, fill entire plane with next 8-bit value
        if (this.version === 'k') {
            if (br.bitsLeft() > 9) {
                const bit = br.readBit();
                if (bit) {
                    const fill = br.readBits(8) & 0xFF;
                    for (let i = 0; i < h; i++) base.fill(fill, i * stride, i * stride + w);
                    if (br.getBitPos() & 31) br.skipBits(32 - (br.getBitPos() & 31));
                    return;
                }
            }
        }

        c.readAllTrees();

        for (let by = 0; by < bh; by++) {
            c.readAllBundlesRow();

            let dstOff = by * 8 * stride;
            for (let bx = 0; bx < bw; bx++, dstOff += 8) {
                const blk = c.getBlockType();
                if (((by & 1) || (bx & 1)) && blk === BlockType.SCALED_BLOCK) {
                    // Second half of a 16×16 block — skip without walking past the row.
                    if (bx + 1 < bw) {
                        bx++;
                        dstOff += 8;
                    }
                    continue;
                }
                // Optimized switch with inlined simple cases
                switch (blk) {
                    case BlockType.SKIP_BLOCK: {
                        // Unchanged since the last frame. These come in runs, so copy a run at once.
                        const run = c.takeSkipRun(bw - bx);
                        this.copySkipRun(c, dstOff, stride, run);
                        bx += run - 1;
                        dstOff += (run - 1) * 8;
                        break;
                    }
                    case BlockType.SCALED_BLOCK:
                        this.decodeScaledBlock(c, base, dstOff, stride, by, h);
                        // 16×16 occupies two block columns; guard odd bw right edge.
                        if (bx + 1 < bw) {
                            bx++;
                            dstOff += 8;
                        }
                        break;
                    case BlockType.MOTION_BLOCK: {
                        const { xoff, yoff } = c.getMotion();
                        this.copyRefBlock(c, base, dstOff, stride, dstOff + xoff + yoff * stride);
                        break;
                    }
                    case BlockType.RUN_BLOCK:
                        this.decodeRunBlock(c, base, dstOff, stride);
                        break;
                    case BlockType.RESIDUE_BLOCK:
                        {
                            const { xoff, yoff } = c.getMotion();
                            this.copyRefBlock(c, base, dstOff, stride, dstOff + xoff + yoff * stride);
                        }
                        this.decodeResidueAdd(c, base, dstOff, stride);
                        break;
                    case BlockType.INTRA_BLOCK:
                        this.decodeIntra(c, base, dstOff, stride);
                        break;
                    case BlockType.FILL_BLOCK: {
                        const v = c.getColor() * 0x01010101;
                        for (let i = 0, d = dstOff >> 2; i < 8; i++, d += stride >> 2) {
                            c.words[d] = v;
                            c.words[d + 1] = v;
                        }
                        break;
                    }
                    case BlockType.INTER_BLOCK:
                        {
                            const { xoff, yoff } = c.getMotion();
                            this.copyRefBlock(c, base, dstOff, stride, dstOff + xoff + yoff * stride);
                        }
                        this.decodeInterAdd(c, base, dstOff, stride);
                        break;
                    case BlockType.PATTERN_BLOCK:
                        this.decodePattern(c, dstOff, stride);
                        break;
                    case BlockType.RAW_BLOCK:
                        this.decodeRaw(c, base, dstOff, stride);
                        break;
                    default: {
                        // Unknown type: prefer colocated skip over solid black (FFmpeg errors).
                        this.copyRefBlock(c, base, dstOff, stride, dstOff);
                        break;
                    }
                }
            }
        }

        // Align to 32-bit boundary at plane end
        if (br.getBitPos() & 31) br.skipBits(32 - (br.getBitPos() & 31));
    }

    /**
     * Copy an 8×8 from the reference plane. On OOB motion, fall back to the
     * colocated block (SKIP) instead of painting solid black.
     */
    private copyRefBlock(c: PlaneContext, base: Uint8Array, dstOff: number, stride: number, refOff: number): void {
        if (refOff < 0 || refOff > c.refMax) refOff = dstOff;
        if (refOff > c.refMax) return; // leave cleared pixels
        if (c.refIsBase) {
            // Source and destination can overlap, so this has to go a byte at a time
            this.copyBlock8(base, dstOff, stride, base, refOff, stride);
            return;
        }
        const words = c.words;
        const ref = c.refView;
        const wordStride = stride >> 2;
        for (let i = 0, d = dstOff >> 2; i < 8; i++, d += wordStride, refOff += stride) {
            words[d] = ref.getInt32(refOff, true);
            words[d + 1] = ref.getInt32(refOff + 4, true);
        }
    }

    /** Copy a row of unchanged 8×8 blocks from the same place in the reference plane. */
    private copySkipRun(c: PlaneContext, dstOff: number, stride: number, run: number): void {
        if (c.refIsBase) return; // already there
        const words = c.words;
        const ref = c.refWords;
        const wordStride = stride >> 2;
        const count = run * 2;
        let d = dstOff >> 2;
        for (let i = 0; i < 8; i++, d += wordStride) {
            if (run >= 16) words.set(ref.subarray(d, d + count), d);
            else for (let j = d; j < d + count; j++) words[j] = ref[j];
        }
    }

    /** Copy 8x8 block from src to dest without allocating subarray views. */
    private copyBlock8(dest: Uint8Array, dstOff: number, stride: number, src: Uint8Array, srcOff: number, srcStride: number): void {
        for (let i = 0; i < 8; i++) {
            const s = srcOff + i * srcStride;
            const d = dstOff + i * stride;
            dest[d] = src[s];
            dest[d + 1] = src[s + 1];
            dest[d + 2] = src[s + 2];
            dest[d + 3] = src[s + 3];
            dest[d + 4] = src[s + 4];
            dest[d + 5] = src[s + 5];
            dest[d + 6] = src[s + 6];
            dest[d + 7] = src[s + 7];
        }
    }

    private getPrevPlane(plane_idx: number): { data: Uint8Array, stride: number } | undefined {
        if (!this.last) return undefined;
        if (plane_idx === 0) return { data: this.last.y, stride: this.last.linesizeY };
        if (plane_idx === 1) return { data: this.last.u, stride: this.last.linesizeU };
        return { data: this.last.v, stride: this.last.linesizeV };
    }

    private decodeRunBlock(c: PlaneContext, dst: Uint8Array, dstOff: number, stride: number) {
        const scan = RUN_SCANS[c.br.readBits(4)];
        let i = 0, scanIdx = 0;
        do {
            const run = c.getRun() + 1;
            i += run;
            if (i > 64) break; // invalid data
            if (c.br.readBit()) {
                const v = c.getColor();
                for (let j = 0; j < run; j++) { const s = scan[scanIdx++]; dst[dstOff + (s & 7) + (s >> 3) * stride] = v; }
            } else {
                for (let j = 0; j < run; j++) { const s = scan[scanIdx++]; dst[dstOff + (s & 7) + (s >> 3) * stride] = c.getColor(); }
            }
        } while (i < 63);
        if (i === 63) { const s = scan[scanIdx]; dst[dstOff + (s & 7) + (s >> 3) * stride] = c.getColor(); }
    }

    private decodePattern(c: PlaneContext, dstOff: number, stride: number) {
        const words = c.words;
        const col0 = c.getColor() * 0x01010101;
        const diff = col0 ^ (c.getColor() * 0x01010101);
        for (let i = 0, d = dstOff >> 2; i < 8; i++, d += stride >> 2) {
            const v = c.getPatternByte();
            words[d] = col0 ^ (diff & NIBBLE_MASKS[v & 15]);
            words[d + 1] = col0 ^ (diff & NIBBLE_MASKS[v >> 4]);
        }
    }

    private decodeRaw(c: PlaneContext, dst: Uint8Array, dstOff: number, stride: number) {
        for (let i = 0; i < 8; i++) {
            for (let j = 0; j < 8; j++) dst[dstOff + i * stride + j] = c.getRawColor();
        }
    }

    private decodeResidueAdd(c: PlaneContext, dst: Uint8Array, dstOff: number, stride: number) {
        const block = BinkVideoDecoder.residueBlock;
        block.fill(0);
        const masks = c.br.readBits(7);
        readResidue(c.br, block, masks);
        addPixels8(dst, block, stride, dstOff);
    }

    private decodeIntra(c: PlaneContext, dst: Uint8Array, dstOff: number, stride: number) {
        const dct = BinkVideoDecoder.intraDct;
        dct[0] = c.getIntraDC();
        const count = readDctCoeffs(c.br, dct, INTRA_QUANT);
        idctPut(dst, stride, dct, dstOff);
        clearCoeffs(dct, count);
    }

    private decodeInterAdd(c: PlaneContext, dst: Uint8Array, dstOff: number, stride: number) {
        const dct = BinkVideoDecoder.intraDct;
        dct[0] = c.getInterDC();
        const count = readDctCoeffs(c.br, dct, INTER_QUANT);
        if (count === 0) idctAddDC(dst, stride, dct[0], dstOff);
        else idctAdd(dst, stride, dct, dstOff);
        clearCoeffs(dct, count);
    }

    private decodeScaledBlock(c: PlaneContext, dst: Uint8Array, dstOff: number, stride: number, blockRow: number, planeHeight: number) {
        const subType = c.getSubBlockType();
        const ublk = BinkVideoDecoder.scaledBlk;
        switch (subType) {
            case BlockType.RUN_BLOCK: {
                const scan = bink_patterns[c.br.readBits(4) & 0xF];
                let i = 0, idx = 0;
                do {
                    const run = c.getRun() + 1;
                    i += run;
                    if (i > 64) break; // invalid data
                    if (c.br.readBit()) {
                        const v = c.getColor();
                        for (let j = 0; j < run; j++) ublk[scan[idx++]] = v;
                    } else {
                        for (let j = 0; j < run; j++) ublk[scan[idx++]] = c.getColor();
                    }
                } while (i < 63);
                if (i === 63) ublk[scan[idx]] = c.getColor();
                break;
            }
            case BlockType.INTRA_BLOCK: {
                const dct = BinkVideoDecoder.intraDct;
                dct[0] = c.getIntraDC();
                const count = readDctCoeffs(c.br, dct, INTRA_QUANT);
                idctPut(ublk, 8, dct);
                clearCoeffs(dct, count);
                break;
            }
            case BlockType.FILL_BLOCK: {
                const v = c.getColor(); for (let i = 0; i < 64; i++) ublk[i] = v; break;
            }
            case BlockType.PATTERN_BLOCK: {
                const c0 = c.getColor(), c1 = c.getColor();
                for (let j = 0; j < 8; j++) { let v = c.getPatternByte(); for (let i = 0; i < 8; i++, v >>= 1) ublk[i + j * 8] = (v & 1) ? c1 : c0; }
                break;
            }
            case BlockType.RAW_BLOCK: {
                for (let i = 0; i < 64; i++) ublk[i] = c.getRawColor();
                break;
            }
            default:
                ublk.fill(0);
        }
        if (planeHeight - blockRow * 8 >= 16 && dstOff % stride + 16 <= stride) {
            // The whole 16×16 fits: each pixel becomes a 2×2 square
            const words = c.words;
            const wordStride = stride >> 2;
            let d = dstOff >> 2;
            for (let s = 0; s < 64; s += 2) {
                const pair = ublk[s] * 0x0101 | (ublk[s + 1] * 0x0101) << 16;
                words[d] = pair;
                words[d + wordStride] = pair;
                d++;
                if ((s & 7) === 6) d += wordStride * 2 - 4;
            }
            return;
        }
        const tmp = BinkVideoDecoder.scaledTmp;
        scaleBlock(ublk, tmp, 16);
        writeScaledBlockClamped(dst, dstOff, stride, tmp, blockRow, planeHeight);
    }
}

const SCAN = Uint8Array.from(bink_scan);
const RUN_SCANS = bink_patterns.map(p => Uint8Array.from(p));
/** The sixteen quantizer tables one after another, 64 entries each. */
const INTRA_QUANT = Int32Array.from(bink_intra_quant.flat());
const INTER_QUANT = Int32Array.from(bink_inter_quant.flat());
/** For four pattern bits, a word with 0xFF in the byte of each bit that is set. */
const NIBBLE_MASKS = Int32Array.from({ length: 16 }, (_, n) =>
    (n & 1 ? 0xFF : 0) | (n & 2 ? 0xFF00 : 0) | (n & 4 ? 0xFF0000 : 0) | (n & 8 ? 0xFF000000 : 0));

const enum BundleId {
    BLOCK_TYPES = 0, SUB_BLOCK_TYPES, COLORS, PATTERN, X_OFF, Y_OFF, INTRA_DC, INTER_DC, RUN,
}

const enum BlockType {
    SKIP_BLOCK = 0, SCALED_BLOCK, MOTION_BLOCK, RUN_BLOCK, RESIDUE_BLOCK, INTRA_BLOCK, FILL_BLOCK, INTER_BLOCK, PATTERN_BLOCK, RAW_BLOCK,
}

class Bundle {
    len = 0;
    tree: Tree = { vlc_num: 0, syms: Array.from({ length: 16 }, (_, i) => i) };
    data!: Uint8Array;
    cur_dec = 0;
    cur_ptr = 0;
    disabled = false;
}

class PlaneContext {
    private static bundlePool = new Map<string, Uint8Array[]>();
    br: BitReaderLE;
    private version: string;
    private width: number;
    private bw: number;
    private bh: number;
    private base: Uint8Array;
    private stride: number;
    private readonly _motion = { xoff: 0, yoff: 0 };

    /** The plane being drawn, four pixels to an entry. Strides are multiples of 8. */
    readonly words: Int32Array;
    /** The same plane of the last frame, by word and from any byte. */
    readonly refWords: Int32Array;
    readonly refView: DataView;
    /** No last frame: blocks are copied from the plane being drawn. */
    readonly refIsBase: boolean;
    /** The furthest an 8×8 reference block can start. */
    readonly refMax: number;

    private readonly types: Bundle;
    private readonly subTypes: Bundle;
    private readonly colors: Bundle;
    private readonly patterns: Bundle;
    private readonly xOffs: Bundle;
    private readonly yOffs: Bundle;
    private readonly intraDCs: Bundle;
    private readonly interDCs: Bundle;
    private readonly runs: Bundle;

    bundle: Bundle[] = Array.from({ length: 9 }, () => new Bundle());
    col_high: Tree[] = Array.from({ length: 16 }, () => ({ vlc_num: 0, syms: Array.from({ length: 16 }, (_, i) => i) }));
    col_lastval = 0;

    constructor(br: BitReaderLE, version: string, width: number, bw: number, bh: number, base: Uint8Array, stride: number, prev?: { data: Uint8Array, stride: number }) {
        this.br = br;
        this.version = version;
        this.width = Math.max(width, 8);
        this.bw = bw;
        this.bh = Math.max(bh, 1);
        this.base = base;
        this.stride = stride;
        // Match FFmpeg: when no previous frame, motion/skip reference the current plane.
        const ref = prev ? prev.data : base;
        this.refIsBase = ref === base;
        this.words = new Int32Array(base.buffer, base.byteOffset, base.length >> 2);
        this.refWords = new Int32Array(ref.buffer, ref.byteOffset, ref.length >> 2);
        this.refView = new DataView(ref.buffer, ref.byteOffset, ref.length);
        // FFmpeg: ref_end = ref_start + (bw - 1 + linesize * (bh - 1)) * 8, kept inside the buffer
        this.refMax = Math.min(binkRefMaxOffset(this.bw, this.bh, stride), ref.length - 7 * stride - 8);
        this.initLengths();
        this.initBundleBuffers();
        this.types = this.bundle[BundleId.BLOCK_TYPES];
        this.subTypes = this.bundle[BundleId.SUB_BLOCK_TYPES];
        this.colors = this.bundle[BundleId.COLORS];
        this.patterns = this.bundle[BundleId.PATTERN];
        this.xOffs = this.bundle[BundleId.X_OFF];
        this.yOffs = this.bundle[BundleId.Y_OFF];
        this.intraDCs = this.bundle[BundleId.INTRA_DC];
        this.interDCs = this.bundle[BundleId.INTER_DC];
        this.runs = this.bundle[BundleId.RUN];
    }

    readAllTrees() {
        for (let id = 0; id < this.bundle.length; id++) {
            if (id === BundleId.COLORS) {
                for (let i = 0; i < 16; i++) this.col_high[i] = readTree(this.br);
                this.col_lastval = 0;
            }
            if (id === BundleId.INTRA_DC || id === BundleId.INTER_DC) continue;
            this.bundle[id].tree = readTree(this.br);
        }
    }

    private initLengths() {
        const width = align8(this.width);
        this.bundle[BundleId.BLOCK_TYPES].len = av_log2_ts((width >> 3) + 511) + 1;
        this.bundle[BundleId.SUB_BLOCK_TYPES].len = av_log2_ts((width >> 4) + 511) + 1;
        this.bundle[BundleId.COLORS].len = av_log2_ts(this.bw * 64 + 511) + 1;
        const mvLen = av_log2_ts((width >> 3) + 511) + 1;
        this.bundle[BundleId.INTRA_DC].len = mvLen;
        this.bundle[BundleId.INTER_DC].len = mvLen;
        this.bundle[BundleId.X_OFF].len = mvLen;
        this.bundle[BundleId.Y_OFF].len = mvLen;
        this.bundle[BundleId.PATTERN].len = av_log2_ts((this.bw << 3) + 511) + 1;
        this.bundle[BundleId.RUN].len = av_log2_ts(this.bw * 48 + 511) + 1;
    }

    private initBundleBuffers() {
        const height = (this.base.length / this.stride) | 0;
        const bh = (height + 7) >> 3;
        const blocks = this.bw * bh;
        const key = `${this.bw}x${bh}`;
        let pooled = PlaneContext.bundlePool.get(key);
        if (!pooled) {
            pooled = Array.from({ length: this.bundle.length }, () => new Uint8Array(blocks * 64));
            PlaneContext.bundlePool.set(key, pooled);
        }
        for (let i = 0; i < this.bundle.length; i++) {
            const b = this.bundle[i];
            b.data = pooled[i];
            b.cur_dec = 0;
            b.cur_ptr = 0;
            b.disabled = false;
        }
    }

    readAllBundlesRow() {
        this.decodeRowBundle(BundleId.BLOCK_TYPES);
        this.decodeRowBundle(BundleId.SUB_BLOCK_TYPES);
        this.decodeRowBundle(BundleId.COLORS);
        this.decodeRowBundle(BundleId.PATTERN);
        this.decodeRowBundle(BundleId.X_OFF);
        this.decodeRowBundle(BundleId.Y_OFF);
        this.decodeRowBundle(BundleId.INTRA_DC);
        this.decodeRowBundle(BundleId.INTER_DC);
        this.decodeRowBundle(BundleId.RUN);
    }

    private decodeRowBundle(id: number) {
        const b = this.bundle[id];
        if (b.disabled || (b.cur_dec > b.cur_ptr)) return;

        let t: number;
        // Strictly read the row entry count; if not enough bits, propagate error to avoid desync
        t = this.br.readBits(b.len);

        // BIKk quirk: XOR and disable
        if (id === BundleId.BLOCK_TYPES && this.version === 'k') {
            t = t ^ 0xBB;
            if (t === 0) { b.disabled = true; return; }
        }

        if (t === 0) { b.disabled = true; return; }

        // Bounds check: ensure we won't write beyond bundle buffer
        const maxEnd = b.cur_dec + t;
        if (maxEnd > b.data.length) {
            throw new RangeError('Bundle decode exceeds buffer for ' + bundleName(id));
        }

        switch (id) {
            case BundleId.BLOCK_TYPES:
            case BundleId.SUB_BLOCK_TYPES: this.readBlockTypes(b, t); break;
            case BundleId.PATTERN: this.readPatterns(b, t); break;
            case BundleId.COLORS: this.readColors(b, t); break;
            case BundleId.X_OFF:
            case BundleId.Y_OFF: this.readMotion(b, t); break;
            case BundleId.INTRA_DC: this.readDCs(b, t, 11, 0); break;
            case BundleId.INTER_DC: this.readDCs(b, t, 11, 1); break;
            case BundleId.RUN: this.readRuns(b, t); break;
        }
    }

    private readRuns(b: Bundle, t: number) {
        const end = b.cur_dec + t;
        if (this.br.readBit()) {
            const v = this.br.readBits(4) & 0xF; b.data.fill(v, b.cur_dec, end); b.cur_dec = end; return;
        }
        while (b.cur_dec < end) b.data[b.cur_dec++] = getHuff(this.br, b.tree);
    }

    private readMotion(b: Bundle, t: number) {
        const end = b.cur_dec + t;
        if (this.br.readBit()) {
            let v = this.br.readBits(4) & 0xF; if (v) { const sign = this.br.readBit() ? -1 : 0; v = (v ^ sign) - sign; }
            b.data.fill(v & 0xFF, b.cur_dec, end); b.cur_dec = end; return;
        }
        while (b.cur_dec < end) {
            let v = getHuff(this.br, b.tree); if (v) { const sign = this.br.readBit() ? -1 : 0; v = (v ^ sign) - sign; }
            b.data[b.cur_dec++] = v & 0xFF;
        }
    }

    private readBlockTypes(b: Bundle, t: number) {
        let last = 0; const end = b.cur_dec + t;
        if (this.br.readBit()) {
            const v = this.br.readBits(4) & 0xF; b.data.fill(v, b.cur_dec, end); b.cur_dec = end;
            return;
        }
        const rleLens = [4, 8, 12, 32];
        while (b.cur_dec < end) {
            const v = getHuff(this.br, b.tree);
            if (v < 12) { last = v; b.data[b.cur_dec++] = v; }
            else { const run = rleLens[v - 12]; for (let i = 0; i < run && b.cur_dec < end; i++) b.data[b.cur_dec++] = last; }
        }
    }

    private readPatterns(b: Bundle, t: number) {
        const end = b.cur_dec + t;
        while (b.cur_dec < end) {
            const v = getHuff(this.br, b.tree) | (getHuff(this.br, b.tree) << 4);
            b.data[b.cur_dec++] = v & 0xFF;
        }
    }

    private readColors(b: Bundle, t: number) {
        const end = b.cur_dec + t;
        if (t <= 0) return;
        if (this.br.readBit()) {
            this.col_lastval = getHuff(this.br, this.col_high[this.col_lastval]);
            let v = (this.col_lastval << 4) | getHuff(this.br, b.tree);
            if (this.version < 'i') { const sign = ((v & 0x80) ? -1 : 0); v = ((v & 0x7F) ^ sign) - sign; v += 0x80; }
            b.data.fill(v & 0xFF, b.cur_dec, end);
            b.cur_dec = end;
            return;
        }
        while (b.cur_dec < end) {
            this.col_lastval = getHuff(this.br, this.col_high[this.col_lastval]);
            let v = (this.col_lastval << 4) | getHuff(this.br, b.tree);
            if (this.version < 'i') { const sign = ((v & 0x80) ? -1 : 0); v = ((v & 0x7F) ^ sign) - sign; v += 0x80; }
            b.data[b.cur_dec++] = v & 0xFF;
        }
    }

    private readDCs(b: Bundle, t: number, startBits: number, hasSign: number) {
        let len = t;
        let v = this.br.readBits(startBits - hasSign);
        if (v && hasSign) { const sign = this.br.readBit() ? -1 : 0; v = (v ^ sign) - sign; }
        // Inline writeInt16
        const iv = (v << 16) >> 16;
        b.data[b.cur_dec] = iv & 0xFF; b.data[b.cur_dec + 1] = (iv >> 8) & 0xFF;
        b.cur_dec += 2; len--;
        for (let i = 0; i < len; i += 8) {
            const len2 = Math.min(len - i, 8);
            const bsize = this.br.readBits(4);
            if (bsize) {
                for (let j = 0; j < len2; j++) {
                    let v2 = this.br.readBits(bsize);
                    if (v2) { const sign = this.br.readBit() ? -1 : 0; v2 = (v2 ^ sign) - sign; }
                    v += v2;
                    // Inline writeInt16
                    const iv = (v << 16) >> 16;
                    b.data[b.cur_dec] = iv & 0xFF; b.data[b.cur_dec + 1] = (iv >> 8) & 0xFF;
                    b.cur_dec += 2;
                }
            } else {
                for (let j = 0; j < len2; j++) {
                    // Inline writeInt16
                    const iv = (v << 16) >> 16;
                    b.data[b.cur_dec] = iv & 0xFF; b.data[b.cur_dec + 1] = (iv >> 8) & 0xFF;
                    b.cur_dec += 2;
                }
            }
        }
    }

    getBlockType(): number { return this.types.data[this.types.cur_ptr++]; }
    getSubBlockType(): number { return this.subTypes.data[this.subTypes.cur_ptr++]; }
    getColor(): number { return this.colors.data[this.colors.cur_ptr++]; }
    getRawColor(): number { return this.colors.data[this.colors.cur_ptr++]; }
    getPatternByte(): number { return this.patterns.data[this.patterns.cur_ptr++]; }
    getRun(): number { return this.runs.data[this.runs.cur_ptr++]; }
    getIntraDC(): number { return readDC(this.intraDCs); }
    getInterDC(): number { return readDC(this.interDCs); }
    getMotion(): { xoff: number, yoff: number } {
        this._motion.xoff = (this.xOffs.data[this.xOffs.cur_ptr++] << 24) >> 24;
        this._motion.yoff = (this.yOffs.data[this.yOffs.cur_ptr++] << 24) >> 24;
        return this._motion;
    }

    /** After a SKIP_BLOCK: takes the ones that follow it too, up to max in all, and returns how many. */
    takeSkipRun(max: number): number {
        const { data, cur_ptr } = this.types;
        let run = 1;
        while (run < max && data[cur_ptr + run - 1] === BlockType.SKIP_BLOCK) run++;
        this.types.cur_ptr = cur_ptr + run - 1;
        return run;
    }
}

function readDC(b: Bundle): number {
    const v = b.data[b.cur_ptr] | (b.data[b.cur_ptr + 1] << 8);
    b.cur_ptr += 2;
    return (v << 16) >> 16;
}

function align8(x: number) { return (x + 7) & ~7; }
function av_log2_ts(x: number) {
    let r = 0;
    while (x >>> 1) { x >>>= 1; r++; }
    return r;
}

// Reusable buffers for readDctCoeffs / readResidue (never called concurrently)
const _coefList128 = new Int32Array(128);
const _modeList128 = new Int32Array(128);
const _dctCoefIdx64 = new Int32Array(64);
const _residueNzCoeff64 = new Int32Array(64);
let _residueNzCount = 0;

/**
 * Read a block's coefficients, scale them and its DC by their quantizer, and
 * return how many there were. clearCoeffs puts the block back to zeros.
 *
 * The list holds coefficient groups still to be looked at, as (index << 2) | mode;
 * 0 is one that is finished with. The bit position is kept in a local, and a read
 * past the end is caught when it is handed back.
 */
function readDctCoeffs(br: BitReaderLE, block: Int32Array, quant: Int32Array): number {
    const list = _coefList128;
    const coefIdx = _dctCoefIdx64;
    const buf = br.buf;
    let start = 64, end = 70;
    let count = 0;
    list[64] = 4 << 2;
    list[65] = 24 << 2;
    list[66] = 44 << 2;
    list[67] = (1 << 2) | 3;
    list[68] = (2 << 2) | 3;
    list[69] = (3 << 2) | 3;

    let bits = br.readBits(4) - 1;
    let pos = br.getBitPos();
    for (; bits >= 0; bits--) {
        const top = 1 << bits;
        let at = start;
        while (at < end) {
            const entry = list[at];
            if (entry === 0) { at++; continue; }
            const bit = (buf[pos >>> 3] >>> (pos & 7)) & 1;
            pos++;
            if (bit === 0) { at++; continue; }

            const mode = entry & 3;
            let coef = entry >> 2;
            if (mode === 1) {
                list[at] = (coef << 2) | 2;
                list[end++] = ((coef + 4) << 2) | 2;
                list[end++] = ((coef + 8) << 2) | 2;
                list[end++] = ((coef + 12) << 2) | 2;
                continue;
            }
            let last = coef;
            if (mode === 0) {
                list[at] = ((coef + 4) << 2) | 1;
                last = coef + 3;
            } else {
                list[at++] = 0;
                if (mode === 2) last = coef + 3;
            }
            for (; coef <= last; coef++) {
                if (mode !== 3) {
                    const later = (buf[pos >>> 3] >>> (pos & 7)) & 1;
                    pos++;
                    if (later) { list[--start] = (coef << 2) | 3; continue; }
                }
                // The value below its top bit, then its sign
                const i = pos >>> 3;
                const word = (buf[i] | (buf[i + 1] << 8) | (buf[i + 2] << 16)) >>> (pos & 7);
                pos += bits + 1;
                const v = (word & (top - 1)) | top;
                block[SCAN[coef]] = (word >>> bits) & 1 ? -v : v;
                coefIdx[count++] = coef;
            }
        }
    }
    br.seek(pos);

    const table = br.readBits(4) << 6;
    block[0] = Math.imul(block[0], quant[table]) >> 11;
    for (let i = 0; i < count; i++) {
        const coef = coefIdx[i];
        const s = SCAN[coef];
        block[s] = Math.imul(block[s], quant[table + coef]) >> 11;
    }
    return count;
}

function clearCoeffs(block: Int32Array, count: number): void {
    block[0] = 0;
    for (let i = 0; i < count; i++) block[SCAN[_dctCoefIdx64[i]]] = 0;
}

function readResidue(br: BitReaderLE, block: Int16Array, masksCount: number) {
    const coef_list = _coefList128;
    const mode_list = _modeList128;
    const nz_coeff = _residueNzCoeff64;
    _residueNzCount = 0;
    let list_start = 64, list_end = 64;

    coef_list[list_end] = 4; mode_list[list_end++] = 0;
    coef_list[list_end] = 24; mode_list[list_end++] = 0;
    coef_list[list_end] = 44; mode_list[list_end++] = 0;
    coef_list[list_end] = 0; mode_list[list_end++] = 2;

    for (let mask = 1 << br.readBits(3); mask; mask >>= 1) {
        for (let i = 0; i < _residueNzCount; i++) {
            if (!br.readBit()) continue; const idx = nz_coeff[i];
            if (block[idx] < 0) block[idx] -= mask; else block[idx] += mask;
            if (--masksCount < 0) return;
        }
        let list_pos = list_start;
        while (list_pos < list_end) {
            if (!(coef_list[list_pos] | mode_list[list_pos]) || !br.readBit()) { list_pos++; continue; }
            let ccoef = coef_list[list_pos];
            const mode = mode_list[list_pos];
            switch (mode) {
                case 0:
                    coef_list[list_pos] = ccoef + 4;
                    mode_list[list_pos] = 1;
                case 2:
                    if (mode === 2) { coef_list[list_pos] = 0; mode_list[list_pos++] = 0; }
                    for (let i = 0; i < 4; i++, ccoef++) {
                        if (br.readBit()) { coef_list[--list_start] = ccoef; mode_list[list_start] = 3; }
                        else {
                            const idx = bink_scan[ccoef]; const sign = br.readBit() ? -1 : 0; block[idx] = (mask ^ sign) - sign; nz_coeff[_residueNzCount++] = idx; if (--masksCount < 0) return;
                        }
                    }
                    break;
                case 1:
                    mode_list[list_pos] = 2;
                    for (let i = 0; i < 3; i++) { ccoef += 4; coef_list[list_end] = ccoef; mode_list[list_end++] = 2; }
                    break;
                case 3:
                    {
                        const idx = bink_scan[ccoef]; nz_coeff[_residueNzCount++] = idx; const sign = br.readBit() ? -1 : 0; block[idx] = (mask ^ sign) - sign; coef_list[list_pos] = 0; mode_list[list_pos++] = 0; if (--masksCount < 0) return; break;
                    }
            }
        }
    }
}

function bundleName(id: number): string {
    switch (id) {
        case BundleId.BLOCK_TYPES: return 'BLOCK_TYPES';
        case BundleId.SUB_BLOCK_TYPES: return 'SUB_BLOCK_TYPES';
        case BundleId.COLORS: return 'COLORS';
        case BundleId.PATTERN: return 'PATTERN';
        case BundleId.X_OFF: return 'X_OFF';
        case BundleId.Y_OFF: return 'Y_OFF';
        case BundleId.INTRA_DC: return 'INTRA_DC';
        case BundleId.INTER_DC: return 'INTER_DC';
        case BundleId.RUN: return 'RUN';
        default: return String(id);
    }
}
