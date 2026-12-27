import { TXIBlending } from "@core/enums/graphics/txi/TXIBlending";
import { TXIPROCEDURETYPE } from "@core/enums/graphics/txi/TXIPROCEDURETYPE";
import { TXITexType } from "@core/enums/graphics/txi/TXITexType";

/**
 * TXI class.
 * 
 * Class representing a Extra Texture Information file in memory.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file TwoDAObject.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class TXI {
  blending: TXIBlending;
  textureType: TXITexType;
  procedureType: TXIPROCEDURETYPE;
  isCompressed: boolean;
  bumpMapScaling: number;
  isbumpmap: boolean;
  /** How strongly the bump light shades through this bump map; used only while isDiffuseBumpMap. */
  diffuseBumpIntensity: number;
  /** How strongly this bump map shines; used only while isSpecularBumpMap. */
  specularBumpIntensity: number;
  /** The colour a bump map's shine starts from, before the light's own colour. */
  specularColor: {r: number, g: number, b: number};
  isDiffuseBumpMap: boolean;
  isSpecularBumpMap: boolean;
  bumpMapTexture: any;
  envMapTexture: any;
  /** TXI envmapalpha — one-pass fragment output alpha (default 1). */
  envMapAlpha: number;
  waterAlpha: any;
  defaultWidth: number;
  defaultHeight: number;
  downSampleMin: number;
  downSampleMax: number;
  mipMap: number;
  decal: number;
  numchars: number;
  filter: number;
  fontheight: number;
  baselineheight: number;
  texturewidth: number;
  spacingr: number;
  spacingb: number;
  caretindent: number;
  upperleftcoords: {x: number, y: number, z: number}[];
  lowerrightcoords: {x: number, y: number, z: number}[];
  isAnimated: boolean;
  numx: number;
  numy: number;
  fps: number;
  /** Moving textures (proceduretype water, arturo, random): per-channel scale and offset of the heights. */
  channelScale: number[];
  channelTranslate: number[];
  /** Whether the heights bend the texture's own picture, by how many texels, and whether they turn the direction. */
  distort: number;
  distortAngle: number;
  distortionAmplitude: number;
  speed: number;
  /** The water field's two phases, in degrees a second. */
  forceCycleSpeed: number;
  angleCycleSpeed: number;
  waterWidth: number;
  waterHeight: number;
  arturoWidth: number;
  arturoHeight: number;
  info: string;

  constructor(info: Uint8Array|Uint8Array|string = ''){

    this.blending = TXIBlending.NONE;
    this.textureType = TXITexType.DIFFUSE;
    this.procedureType = TXIPROCEDURETYPE.NONE;

    this.isCompressed = true;

    this.bumpMapScaling = 1;
    this.isbumpmap = false;
    this.diffuseBumpIntensity = 1;
    this.specularBumpIntensity = 1;
    this.specularColor = {r: 1, g: 1, b: 1};
    this.isDiffuseBumpMap = true;
    this.isSpecularBumpMap = true;
    this.bumpMapTexture = null;
    this.envMapTexture = null;
    this.envMapAlpha = 1;

    this.waterAlpha = null;

    this.downSampleMin = 0;
    this.downSampleMax = 0;
    this.mipMap = 0;
    this.decal = 0;

    this.numchars = 0;
    this.fontheight = 0;
    this.baselineheight = 0;
    this.texturewidth = 0;
    this.spacingr = 0;
    this.spacingb = 0;
    this.caretindent = 0;
    this.upperleftcoords = [];
    this.lowerrightcoords = [];

    //Animation — cycle texture controller defaults fps to 1.0
    this.isAnimated = false;
    this.numx = 0;
    this.numy = 0;
    this.fps = 1;

    this.channelScale = [];
    this.channelTranslate = [];
    this.distort = 0;
    this.distortAngle = 1;
    this.distortionAmplitude = 5;
    this.speed = 1;
    this.forceCycleSpeed = 57.29578;
    this.angleCycleSpeed = 2.864789;
    this.waterWidth = 31;
    this.waterHeight = 31;
    this.arturoWidth = 15;
    this.arturoHeight = 15;

    this.info = '';

    if(info instanceof Uint8Array){
      this.info = (new TextDecoder('utf8')).decode(info).toLowerCase();
      this.ParseInfo();
    }else if(typeof info === 'string'){
      this.info = info.toLowerCase();
      this.ParseInfo();
    }

    //console.log('TXI', this.info, typeof info, info instanceof Uint8Array);

  }

  ParseInfo(){
    let lines = this.info.split('\n');
    for(let i = 0; i < lines.length; i++){
      let line = lines[i];
      let args = line.split(/\s+/).filter(Boolean);

      if(typeof args[1] != 'undefined')
        args[1] = args[1].trim();

      // TPC mip leftovers can glue printable junk onto the first TXI line
      // (e.g. fx_static → "1((blending additive"). Strip to the trailing directive.
      const rawKey = (args[0] || '').trim().toLowerCase();
      const keyMatch = rawKey.match(/[a-z][a-z0-9_]*$/i);
      const key = keyMatch ? keyMatch[0].toLowerCase() : rawKey;

      switch(key){
        /*case 'isbumpmap':
          if(this.textureType != TXITexType.NORMALMAP)
            this.textureType = TXITexType.BUMPMAP;
        break;*/
        case 'isbumpmap':
          this.isbumpmap = parseInt(args[1]) ? true : false;
        break;
        case 'isdiffusebumpmap':
          this.isDiffuseBumpMap = parseInt(args[1]) ? true : false;
        break;
        case 'isspecularbumpmap':
          this.isSpecularBumpMap = parseInt(args[1]) ? true : false;
        break;
        case 'diffusebumpintensity':
          this.diffuseBumpIntensity = parseFloat(args[1]) || 0;
        break;
        case 'specularbumpintensity':
          this.specularBumpIntensity = parseFloat(args[1]) || 0;
        break;
        case 'specularcolor':
          this.specularColor = {r: parseFloat(args[1]) || 0, g: parseFloat(args[2]) || 0, b: parseFloat(args[3]) || 0};
        break;
        case 'islightmap':
          this.textureType = TXITexType.LIGHTMAP;
        break;
        case 'cube':
          this.textureType = TXITexType.ENVMAP;
        break;
        case 'compresstexture':
          this.isCompressed = parseInt(args[1]) == 1 ? true : false;
        break;
        case 'mipmap':
          this.mipMap = parseInt(args[1]);
        break;
        case 'downsamplemin':
          this.downSampleMin = parseInt(args[1]);
        break;
        case 'downsamplemax':
          this.downSampleMax = parseInt(args[1]);
        break;
        case 'decal':
          this.decal = parseInt(args[1]);
        break;
        case 'defaultwidth':
          this.defaultWidth = parseInt(args[1]);
        break;
        case 'defaultheight':
          this.defaultHeight = parseInt(args[1]);
        break;
        case 'filter':
          this.filter = parseInt(args[1]);
        break;
        case 'blending':
          switch(args[1]){
            case 'punchthrough':
              this.blending = TXIBlending.PUNCHTHROUGH;
            break;
            case 'additive':
              this.blending = TXIBlending.ADDITIVE;
            break;
          }
        break;
        case 'bumpmapscaling':
          this.bumpMapScaling = parseFloat(args[1]);
        break;
        case 'bumpmaptexture':
          this.bumpMapTexture = args[1].trim().replace(/\0[\s\S]*$/g,'');
        break;
        case 'bumpyshinytexture':
        case 'envmaptexture':
          this.envMapTexture = args[1].trim().replace(/\0[\s\S]*$/g,'');
        break;
        case 'envmapalpha':
          this.envMapAlpha = parseFloat(args[1]);
          if(isNaN(this.envMapAlpha)) this.envMapAlpha = 1;
        break;
        case 'wateralpha':
          this.waterAlpha = parseFloat(args[1]);
        break;

        // TXI Animation
        case 'proceduretype':
          this.isAnimated = true;
          switch(args[1]){
            case 'cycle':
              this.procedureType = TXIPROCEDURETYPE.CYCLE;
            break;
            case 'water':
              this.isAnimated = false;
              this.procedureType = TXIPROCEDURETYPE.WATER;
            break;
            case 'arturo':
              this.isAnimated = false;
              this.procedureType = TXIPROCEDURETYPE.ARTURO;
            break;
            case 'random':
              this.procedureType = TXIPROCEDURETYPE.RANDOM;
            break;
            case 'ringtexdistort':
              this.procedureType = TXIPROCEDURETYPE.RINGTEXDISTORT;
            break;
            case 'dirty':
              this.isAnimated = false;
              this.procedureType = TXIPROCEDURETYPE.DIRTY;
            break;
            case 'dirty2':
              this.isAnimated = false;
              this.procedureType = TXIPROCEDURETYPE.DIRTY2;
            break;
            case 'dirty3':
              this.isAnimated = false;
              this.procedureType = TXIPROCEDURETYPE.DIRTY3;
            break;
          }
        break;
        case 'numx':
          this.numx = parseInt(args[1]);
        break;
        case 'numy':
          this.numy = parseInt(args[1]);
        break;
        case 'fps':
          // ParseField — Parse_float
          this.fps = parseFloat(args[1]);
          if(isNaN(this.fps) || this.fps <= 0) this.fps = 1;
        break;

        // Moving textures
        case 'channelscale':
        case 'channeltranslate': {
          const count = parseInt(args[1]) || 0;
          const values: number[] = [];
          for(let n = 1; n <= count && i + n < lines.length; n++) values.push(parseFloat(lines[i + n]) || 0);
          if(key === 'channelscale') this.channelScale = values;
          else this.channelTranslate = values;
          i += count;
        }
        break;
        case 'channelscale0':
        case 'channelscale1':
        case 'channelscale2':
        case 'channelscale3':
          this.channelScale[parseInt(key.slice(-1))] = parseFloat(args[1]) || 0;
        break;
        case 'channeltranslate0':
        case 'channeltranslate1':
        case 'channeltranslate2':
        case 'channeltranslate3':
          this.channelTranslate[parseInt(key.slice(-1))] = parseFloat(args[1]) || 0;
        break;
        case 'distort':
          this.distort = parseInt(args[1]) || 0;
        break;
        case 'distortangle':
          this.distortAngle = parseInt(args[1]) || 0;
        break;
        case 'distortionamplitude':
          this.distortionAmplitude = parseFloat(args[1]) || 0;
        break;
        case 'speed':
          this.speed = parseFloat(args[1]) || 0;
        break;
        case 'forcecyclespeed':
          this.forceCycleSpeed = parseFloat(args[1]) || 0;
        break;
        case 'anglecyclespeed':
          this.angleCycleSpeed = parseFloat(args[1]) || 0;
        break;
        case 'waterwidth':
          this.waterWidth = Math.max(1, parseInt(args[1]) || 0);
        break;
        case 'waterheight':
          this.waterHeight = Math.max(1, parseInt(args[1]) || 0);
        break;
        case 'arturowidth':
          this.arturoWidth = Math.max(1, parseInt(args[1]) || 0);
        break;
        case 'arturoheight':
          this.arturoHeight = Math.max(1, parseInt(args[1]) || 0);
        break;

        //FONTS
        case 'numchars':
          this.numchars = parseInt(args[1]);
        break;
        case 'fontheight':
          this.fontheight = parseFloat(args[1]);
        break;
        case 'baselineheight':
          this.baselineheight = parseFloat(args[1]);
        break;
        case 'texturewidth':
          this.texturewidth = parseFloat(args[1]);
        break;
        case 'spacingr':
          this.spacingr = parseFloat(args[1]);
        break;
        case 'spacingb':
          this.spacingb = parseFloat(args[1]);
        break;
        case 'caretindent':
          this.caretindent = parseFloat(args[1]);
        break;
        case 'upperleftcoords':
          let _num = parseInt(args[1]);

          let _max = i + 1 + _num;
          
          for(let _i = i + 1; _i < _max; _i++){
            let line = lines[_i];
            let args = line.split(' ');
            this.upperleftcoords.push({x: parseFloat(args[0]), y: parseFloat(args[1]), z: parseFloat(args[2])});
          }

          i += _num-1;

        break;
        case 'lowerrightcoords':
          let _num2 = parseInt(args[1]);

          let _max2 = i + 1 + _num2;
          
          for(let _i = i + 1; _i < _max2; _i++){
            let line = lines[_i];
            let args = line.split(' ');
            this.lowerrightcoords.push({x: parseFloat(args[0]), y:parseFloat(args[1]), z:parseFloat(args[2])});
          }

          i += _num2-1;

        break;


      }

    }
  }

}

