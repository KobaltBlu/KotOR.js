import { TPCObject } from "@core/resource/TPCObject";
import * as path from "path";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { ERFManager } from "@core/managers/ERFManager";
import { KEYManager } from "@core/managers/KEYManager";
import { ResourceLoader, ResourceSource } from "@core/loaders/ResourceLoader";
import { toResRef } from "@core/resource/resourceNames";
import { OdysseyCompressedTexture } from "@engine/render/odyssey";
import { IFindTPCResult } from "@core/interface/graphics/IFindTPCResult";
import { TextureLoaderState } from "@engine/loaders/TextureLoaderState";
import { loadTextureSettings } from "@engine/loaders/textureSettings";
import { tpcToCompressedTexture } from "@engine/loaders/tpcToCompressedTexture";

/**
 * TPCLoader class.
 * 
 * TPCLoader class is used to decode the TPC image format found in the game archives.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file TPCLoader.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class TPCLoader {
  
  async findTPC( resRef: string ): Promise<IFindTPCResult> {
    const found = await this.locateTPC(resRef);
    if(!found) throw new Error('TPC not found in game resources!');
    return { pack: found.pack, buffer: await found.read() };
  }

  /** Whether a texture is taken from its .tpc: the better source counts, and in a tie the .tpc. */
  async prefersTPC( resRef: string ): Promise<boolean> {
    const found = await this.locateTPC(resRef);
    return !!found && found.source <= ResourceLoader.findSource(ResourceTypes['tga'], resRef);
  }

  /** The .tpc of a name: Override, patch and module files come before the texture packs. */
  private async locateTPC( resRef: string ): Promise<{ source: ResourceSource, pack: number, read: () => Promise<Uint8Array> } | undefined> {
    resRef = toResRef(resRef);
    const quality = TextureLoaderState.TextureQuality || 2;

    const loose = ResourceLoader.findSource(ResourceTypes['tpc'], resRef);
    if(loose < ResourceSource.KEY){
      return { source: loose, pack: quality, read: () => ResourceLoader.loadResource(ResourceTypes['tpc'], resRef) };
    }

    const guiPack = await ERFManager.getERF('swpc_tex_gui');
    const guiResource = guiPack?.getResourceInfo(resRef, ResourceTypes['tpc']);
    if(guiResource && guiPack){
      return { source: ResourceSource.ERF, pack: 0, read: () => guiPack.getResourceBuffer(guiResource) };
    }

    // The other quality packs are only opened if the player switches to them.
    const activeTexturePack = await ERFManager.getERF(TextureLoaderState.packNameForQuality());

    const packResource = activeTexturePack?.getResourceInfo(resRef, ResourceTypes['tpc']);
    if(packResource && activeTexturePack){
      return { source: ResourceSource.ERF, pack: quality, read: () => activeTexturePack.getResourceBuffer(packResource) };
    }

    const resKey = KEYManager.Key?.getFileKey(resRef, ResourceTypes['tpc']);
    if(resKey){
      return { source: ResourceSource.KEY, pack: quality, read: () => KEYManager.Key.getFileBuffer(resKey) };
    }

    return undefined;
  }
  
  async fetch(resRef: string = ''): Promise<OdysseyCompressedTexture>{
    try{
      const result = await this.findTPC(resRef);
      const tpc = new TPCObject({
        filename: resRef,
        file: result.buffer,
        pack: result.pack,
      });

      const texture = tpcToCompressedTexture(tpc);
      texture.txi = await loadTextureSettings(resRef, tpc.txi);

      return texture;
    }catch(e){
      // console.error(e);
      return undefined;
    }
  }
  
  async fetchOverride(resRef: string = ''): Promise<OdysseyCompressedTexture> {
    const dir = path.join('Override');
  
    try{
      const buffer = await GameFileSystem.readFile(path.join(dir, resRef)+'.tpc');
      if(!buffer){
        throw new Error(`Failed to load ${resRef}.tpc from the override folder`);
      }
  
      const tpc = new TPCObject({
        filename: resRef,
        file: buffer
      });
  
      const texture = tpcToCompressedTexture(tpc);

      return texture;
    }catch(e){

    }
  };
  
  /*fetchLocal(resRef = '', onLoad?: Function, onProgress?: Function, onError?: Function) {
  
    let file_info = path.parse(resRef);
    if(file_info.ext == '.tpc'){
      GameFileSystem.readFile(resRef).then( (buffer) => {
        let tpc = new TPCObject({
          filename: file_info.name,
          file: buffer
        });
  
        let texture = tpcToCompressedTexture(tpc);
        //console.log("loaded texture", texName);
  
        if ( typeof onLoad === 'function' ) onLoad( texture );
  
      }).catch( (err) => {
        throw err; // Fail if the file can't be read.
      })
    }else{
      onError('Unsupported File Format');
    }
  
  };

  loadFromArchive( archive: string, tex: string, onComplete?: Function, onError?: Function ){
    let resKey = ERFManager.ERFs.get(archive).getResource(tex, ResourceTypes['tpc']);
    if(resKey instanceof Object){
  
      if (typeof onComplete === 'function') {
        ERFManager.ERFs.get(archive).getResourceBufferByResRef(tex, ResourceTypes['tpc']).then((buffer: Uint8Array) => {
          onComplete(
            new TPCObject({
              filename: tex,
              file: buffer
            })
          );
        });
      }
  
      return;
    }
  
    if (typeof onError === 'function') {
      onError('TPC not found in game archive '+archive+'.erf!');
    }
  }
  
  async load( resRef: string, isLocal = false ): Promise<TPCObject> {
    if(!isLocal){
      try{
        const result = await this.findTPC(resRef);
        const tpc = new TPCObject({
          filename: resRef,
          file: result.buffer,
          pack: result.pack,
        });
  
        return tpc;
      }catch(e){
        console.error(e);
        return undefined;
      }
  
    }else{
      console.warn('Local files not implemented yet');
    }
    return undefined;
  };*/

}
