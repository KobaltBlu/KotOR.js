/**
 * TextureLoaderState class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file TextureLoaderState.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class TextureLoaderState {
  static TextureQuality = 2;

  /** The texture pack ERF (by name) used for a Texture Quality setting. */
  static packNameForQuality(quality: number = TextureLoaderState.TextureQuality): string {
    switch(quality){
      case 0: return 'swpc_tex_tpc';
      case 1: return 'swpc_tex_tpb';
      default: return 'swpc_tex_tpa';
    }
  }
}