import type { GUITextLayout } from "@engine/gui/GUIDrawState";
import { Box3 } from "@math";
import { GUIControlAlignment } from "@core/enums/gui/GUIControlAlignment";
import { asExtentInt } from "@engine/gui/GUICoord";
import { TXI } from "@core/resource/TXI";
import { OdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";
import { createQuadElements as createIndicies } from "@engine/render/quadIndices";
import { WINDOWS1252_REPLACEMENT, windows1252Byte } from "@core/binary/windows1252";
import { GUITextGeometry } from "@engine/gui/GUINode";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";

/** Draw UV inset to reduce atlas bleeding. */
const UV_BIAS = 0.0001;

/** Font files are read at single precision; whole-pixel cut-offs depend on it. */
const f32 = Math.fround;

interface Line {
  chars: GUIFontChar[];
  width: number;
  y: number;
}

const SPACE = 0x20;
const HYPHEN = 0x2d;
/** Characters below the space are pictures (pad buttons), not letters. */
const FIRST_BUTTON = 0x10;
const LAST_BUTTON = 0x16;

export class GUIFont {

  texture: OdysseyTexture;
  txi: TXI;

  scale: number = 1;
  ratio: number;
  height: number;
  bsline: number;
  /** Gap after each character, in pixels; not rounded. */
  spaceR: number;
  spaceB: number;
  /** Vertical advance between lines: (fontheight + spacingB) * 100 */
  lineStep: number;

  charCount: number = 0;
  chars: GUIFontChar[] = [];

  builtLines: Line[] = [];

  constructor(texture: OdysseyTexture){
    if(!texture){ return }
    this.texture = texture;

    if(this.texture.txi){
      this.txi = this.texture.txi;
      this.ratio = texture.image.width / texture.image.height;

      // GetFontPixelHeight / GetIdealPixelHeight
      // Rounded to a thousandth first, so 0.19 is 19 pixels and not 18.99.
      this.height = asExtentInt(Math.round(this.txi.fontheight     * 1e5 * this.scale) / 1000);
      this.bsline = asExtentInt(Math.round(this.txi.baselineheight * 1e5 * this.scale) / 1000);
      this.spaceR = f32(this.txi.spacingr) * 100 * this.scale;
      this.spaceB = asExtentInt(Math.round(this.txi.spacingb       * 1e5 * this.scale) / 1000);
      this.lineStep = this.height + this.spaceB;
      this.charCount = this.txi.numchars;

      const coordCount = Math.min(
        this.txi.upperleftcoords.length,
        this.txi.lowerrightcoords.length
      );
      const buildCount = Math.max(this.charCount, coordCount);

      this.chars = new Array(buildCount);
      for(let i = 0; i < buildCount; i++){
        this.chars[i] = new GUIFontChar(this, i);
      }
    }
  }

  /**
   * TextOutA / WrapStrings clamp char index to the smaller UV array size.
   * Symbols sit at the byte the text file holds, so curly quotes, dashes and the
   * like (bytes 0x80-0x9F) go back from their Unicode code to that byte.
   */
  getChar(charCode: number): GUIFontChar {
    let idx = charCode | 0;
    if(idx > 0xFF){
      const byte = windows1252Byte(idx);
      if(byte !== WINDOWS1252_REPLACEMENT) idx = byte;
    }
    const ulLen = this.txi?.upperleftcoords?.length ?? 0;
    const lrLen = this.txi?.lowerrightcoords?.length ?? 0;
    if(lrLen > 0 && idx >= lrLen){
      idx = lrLen - 1;
    }
    if(ulLen > 0 && idx >= ulLen){
      idx = ulLen - 1;
    }
    if(idx < 0){
      idx = 0;
    }
    if(idx >= this.chars.length){
      idx = Math.max(0, this.chars.length - 1);
    }
    return this.chars[idx];
  }

  /**
   * Width used to wrap and align a line: whole pixels a character, the first
   * cut off and each later one rounded up from three quarters. The glyphs
   * themselves are drawn at their exact widths.
   */
  getCharsWidth(chars: GUIFontChar[]): number {
    if(!chars || !chars.length) return 0;

    let width = chars[0].firstAdvance;
    for(let i = 1; i < chars.length; i++){
      width += chars[i].advance;
    }
    return width;
  }

  getWordWidth(word: string): number {
    if(!word || !word.length) return 0;
    return this.getCharsWidth(this.getWordChars(word));
  }

  getWordChars(word: string): GUIFontChar[] {
    const chars: GUIFontChar[] = new Array(word.length);
    for(let i = 0; i < word.length; i++){
      chars[i] = this.getChar(word.charCodeAt(i));
    }
    return chars;
  }

  private isAlphaCharCode(code: number): boolean {
    return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
  }

  /**
   * Wrap a single paragraph to maxWidth. A line breaks at its last space, or
   * after its last hyphen between two letters; a longer word is split.
   */
  private wrapParagraph(paragraph: string, maxWidth: number, startY: number, out: Line[]): number {
    let lineY = startY;
    const chars = this.getWordChars(paragraph);

    const pushLine = (from: number, to: number, width: number) => {
      out.push({chars: chars.slice(from, to), width, y: lineY});
      lineY -= this.lineStep;
    };

    if(!chars.length || !maxWidth){
      pushLine(0, chars.length, this.getCharsWidth(chars));
      return lineY;
    }

    const code = (at: number) => paragraph.charCodeAt(at);
    const spaceAtLineStart = GameState.GameKey === GameEngineType.TSL;

    let start = 0;
    while(start < chars.length){
      let i = start;
      let width = chars[start].firstAdvance;
      let breakAt = -1;
      let breakWidth = 0;
      if(spaceAtLineStart && code(start) === SPACE){
        breakAt = start;
        breakWidth = width;
      }

      while(width < maxWidth && i < chars.length){
        if(
          code(i) === HYPHEN && i > start && i + 1 < chars.length &&
          this.isAlphaCharCode(code(i - 1)) && this.isAlphaCharCode(code(i + 1))
        ){
          breakAt = i;
          breakWidth = width;
        }
        i++;
        if(i >= chars.length) break;
        width += chars[i].advance;
        // The space that runs past the edge still ends the line before it.
        if(code(i) === SPACE){
          breakAt = i;
          breakWidth = width;
        }
      }

      if(i >= chars.length){
        pushLine(start, chars.length, width);
        break;
      }
      if(breakAt >= 0 && code(breakAt) === SPACE){
        pushLine(start, breakAt, breakAt > start ? breakWidth - chars[breakAt].firstAdvance : 0);
        start = breakAt + 1;
      }else if(breakAt >= 0){
        pushLine(start, breakAt + 1, breakWidth);
        start = breakAt + 1;
      }else{
        // One word longer than the line: split it a character early to make room
        // for a hyphen, keeping at least one character.
        const end = Math.max(i - 1, start + 1);
        const part = chars.slice(start, end);
        if(i - 1 > start) part.push(this.getChar(HYPHEN));
        out.push({chars: part, width: this.getCharsWidth(part), y: lineY});
        lineY -= this.lineStep;
        start = end;
      }
    }

    return lineY;
  }

  /** The glyphs of the built lines from `firstLine` up to, not including, `endLine`. */
  glyphRange(firstLine: number, endLine: number): { first: number; end: number } {
    const count = (lines: Line[]) => lines.reduce((sum, line) => sum + line.chars.length, 0);
    const first = count(this.builtLines.slice(0, firstLine));
    return { first, end: first + count(this.builtLines.slice(firstLine, endLine)) };
  }

  /**
   * Lay out `text` as glyph quads (xy positions from the line origin, uvs,
   * indices) and, when given, store them on `geometry` with their bounds. The returned layout
   * is renderer-neutral: the WebGPU GUI draws it directly.
   */
  buildGeometry(geometry: GUITextGeometry | null, text: string, alignment: GUIControlAlignment, maxWidth: number = 0): GUITextLayout {
    if(!this.chars.length){
      this.builtLines = [];
      const empty: GUITextLayout = { positions: new Float32Array(0), uvs: new Float32Array(0), indices: new Uint16Array(0) };
      geometry?.setLayout(empty);
      return empty;
    }

    const paragraphs: string[] = text.split('\n');
    const lines2: Line[] = [];
    let lineY = 0;

    for(let l = 0; l < paragraphs.length; l++){
      lineY = this.wrapParagraph(paragraphs[l], maxWidth, lineY, lines2);
    }

    this.builtLines = lines2;

    let textCharCount: number = 0;
    for(let l = 0; l < lines2.length; l++){
      textCharCount += lines2[l].chars.length;
    }

    const positions = new Float32Array(textCharCount * 8);
    const uvs = new Float32Array(textCharCount * 8);
    const horizontal = alignment & GUIControlAlignment.HorizontalMask;

    // K1 always draws the pad buttons in a text. TSL shows them near the start of
    // a line while a pad is plugged in, and leaves them out otherwise.
    const buttonsShownBefore = GameState.GameKey !== GameEngineType.TSL ? Infinity
      : GameState.controls?.gamePad?.gamePad ? 8 : 0;
    let white: Uint8Array | undefined;

    const indices = createIndicies({
      clockwise: true,
      type: 'uint16',
      count: textCharCount
    });

    let charIndex = 0;
    for(let l = 0; l < lines2.length; l++){
      const line = lines2[l];

      let lineX = 0;
      if(horizontal == GUIControlAlignment.HorizontalLeft){
        lineX = 0;
      }else if(horizontal == GUIControlAlignment.HorizontalCenter){
        lineX = (maxWidth - line.width) / 2;
      }else if(horizontal == GUIControlAlignment.HorizontalRight){
        lineX = maxWidth - line.width;
      }

      for(let c = 0; c < line.chars.length; c++){
        const char = line.chars[c];
        const stride = charIndex * 8;
        const hidden = char.char >= FIRST_BUTTON && char.char <= LAST_BUTTON && c >= buttonsShownBefore;
        // The space after a button that is left out goes with it.
        const afterHidden = c > 0 && char.char === SPACE && c - 1 >= buttonsShownBefore
          && line.chars[c - 1].char >= FIRST_BUTTON && line.chars[c - 1].char <= LAST_BUTTON;
        const quadW = hidden || afterHidden ? 0 : char.contentWidth;
        if(char.char < SPACE){
          white ??= new Uint8Array(textCharCount);
          white[charIndex] = 1;
        }
        // Draw always uses fontheight for quad height; UVs only sample the atlas
        const quadH = this.height;

        // BL
        positions[stride + 0] = lineX;
        positions[stride + 1] = line.y;
        // TL
        positions[stride + 2] = lineX;
        positions[stride + 3] = line.y - quadH;
        // TR
        positions[stride + 4] = lineX + quadW;
        positions[stride + 5] = line.y - quadH;
        // BR
        positions[stride + 6] = lineX + quadW;
        positions[stride + 7] = line.y;

        const ulx = char.ul.x - UV_BIAS;
        const uly = char.ul.y - UV_BIAS;
        const lrx = char.lr.x - UV_BIAS;
        const lry = char.lr.y - UV_BIAS;

        // BL
        uvs[stride + 0] = ulx;
        uvs[stride + 1] = uly;
        // TL
        uvs[stride + 2] = ulx;
        uvs[stride + 3] = lry;
        // TR
        uvs[stride + 4] = lrx;
        uvs[stride + 5] = lry;
        // BR
        uvs[stride + 6] = lrx;
        uvs[stride + 7] = uly;

        // Advance: content + spacingR (trailing spacingR sits past last glyph visual edge)
        if(!hidden && !afterHidden) lineX += quadW + this.spaceR;
        charIndex++;
      }
    }

    const layout: GUITextLayout = { positions, uvs, indices, white };
    geometry?.setLayout(layout);
    return layout;
  }

}

export class GUIFontChar {
  font: GUIFont;
  char: number;
  ul: {x: number, y: number, z: number};
  lr: {x: number, y: number, z: number};

  /** Drawn width in GUI pixels, not rounded: (lr.x - ul.x) * texturewidth * 100. */
  contentWidth: number = 0;
  /** Whole pixels this character takes at the start of a line. */
  firstAdvance: number = 0;
  /** Whole pixels it takes anywhere else, its spacing included. */
  advance: number = 0;
  /** Quad height — always fontheight * 100 (Draw / TextOutA). */
  height: number = 0;

  constructor(font: GUIFont, charCode: number){
    this.font = font;
    this.char = charCode;

    const ulArr = font.txi.upperleftcoords;
    const lrArr = font.txi.lowerrightcoords;
    let idx = charCode;
    if(lrArr.length > 0 && idx >= lrArr.length){
      idx = lrArr.length - 1;
    }
    if(ulArr.length > 0 && idx >= ulArr.length){
      idx = ulArr.length - 1;
    }
    if(idx < 0){
      idx = 0;
    }

    this.ul = ulArr[idx] || {x: 0, y: 0, z: 0};
    this.lr = lrArr[idx] || {x: 0, y: 0, z: 0};

    this.contentWidth = (f32(this.lr.x) - f32(this.ul.x)) * f32(font.txi.texturewidth) * font.scale * 100;
    this.firstAdvance = asExtentInt(this.contentWidth);
    this.advance = asExtentInt(this.contentWidth + font.spaceR + 0.25);
    this.height = font.height;
  }
}
