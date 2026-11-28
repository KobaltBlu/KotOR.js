import * as path from "path";
import * as THREE from "three";
import { ResourceLoader } from "@core/loaders/ResourceLoader";
import { decodeTGA } from "@core/utility/TGADecoder";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { TXI } from "@core/resource/TXI";
import { OdysseyTexture } from "@engine/render/three/odyssey/OdysseyTexture";
import type { TextureLoader } from "@engine/loaders/TextureLoader";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { TXIPROCEDURETYPE } from "@core/enums/graphics/txi/TXIPROCEDURETYPE";

/** TGA descriptor origin (flags bits 4–5). */
const TGA_ORIGIN_BL = 0x00;
const TGA_ORIGIN_BR = 0x01;

/**
 * TGALoader class.
 * 
 * This TGALoader class is a modified version of the standard one that comes with THREE.js.
 * The modifications include KotOR related stuff like TXI support.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file TGALoader.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @author Daosheng Mu / https://github.com/DaoshengMu/
 * @author mrdoob / http://mrdoob.com/
 * @author takahirox / https://github.com/takahirox/
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class TGALoader {

	static TextureLoader: typeof TextureLoader;

	async fetch( resRef: string ): Promise<OdysseyTexture> {
		const texture = new OdysseyTexture();
		
		try{
			const buffer = await ResourceLoader.loadResource(ResourceTypes.tga, resRef);
			if(!buffer || buffer.length == 0){
				return undefined
			}

			texture.image = this.parse( buffer, resRef );
			this.copyTgaOrigin(texture);
			texture.needsUpdate = true;
			texture.name = resRef;
			texture.bumpMapType = 'BUMP';
			texture.generateMipmaps = true;

			texture.txi = new TXI('');

			//Check for TXI info
			try{
				const txiBuffer = await ResourceLoader.loadResource(ResourceTypes.txi, resRef);

				if(typeof txiBuffer !== 'undefined' && txiBuffer.length > 0){
					texture.txi = new TXI(txiBuffer);
					this.applyCycleFrames(texture);
					return texture;
				}

				return texture;
			}catch(e){
				// console.error(e);
				return texture;
			}
		}catch(e){
			// console.error(e);
			return undefined;
		}
	}

	async fetchOverride ( name: string ): Promise<OdysseyTexture> {
		const dir = path.join('Override');
		const texture = new OdysseyTexture();
	
		try{
			const buffer = await GameFileSystem.readFile(path.join(dir, name)+'.tga');

			texture.image = this.parse( buffer, name );
			this.copyTgaOrigin(texture);
			texture.needsUpdate = true;
			texture.name = name;
			texture.bumpMapType = 'BUMP';
			texture.generateMipmaps = true;
			texture.txi = new TXI('');

			const txiBuffer = await GameFileSystem.readFile(path.join(dir, name)+'.txi');

			const tpcCheck = await TGALoader.TextureLoader.tpcLoader.fetch(name);

			if(tpcCheck){
				texture.txi = tpcCheck.txi;
				this.applyCycleFrames(texture);
				return texture;
			}else{
				texture.txi = new TXI('');
				return texture;
			}
		}catch(e){
			// console.error(e);
			throw e;
		}
	}
	
	async fetchLocal( resRef: string ) {
		const texture = new OdysseyTexture();
	
		try{
			const buffer = await GameFileSystem.readFile(resRef);
			texture.image = this.parse( buffer, resRef );
			this.copyTgaOrigin(texture);
			texture.needsUpdate = true;
			texture.name = resRef;
			texture.bumpMapType = 'BUMP';
			texture.generateMipmaps = true;
	
			//fs.readFile(path.join(dir, name)+'.txi', (err, txiBuffer) => {
	
				//if(err){
			
				try{
					const tpcCheck = await TGALoader.TextureLoader.tpcLoader.fetch(resRef);
	
					/*if(tpcCheck){
						texture.txi = tpcCheck.txi;
						onLoad( texture );
					}else{*/
						texture.txi = new TXI('');
					//}
				}catch(e){

				}

				/*}else{
					texture.txi = new TXI(txiBuffer);
					if(typeof onLoad == 'function')
						onLoad( texture );
				}*/
	
			//});
			return texture;
		}catch(e){
			throw e;
		}
	}

	// reference from vthibault, https://github.com/vthibault/roBrowser/blob/master/src/Loaders/Targa.js
	/**
	 * Decode a TGA into an upright canvas (or six canvases for a cube strip),
	 * tagged with the file's origin so cycle-sheet slicing can index rows the
	 * way the game does.
	 */
	parse( buffer: Uint8Array, _name: string ): HTMLCanvasElement | HTMLCanvasElement[] {
		const decoded = decodeTGA( buffer );
		const toCanvas = ( rows: Uint8Array, width: number, height: number ): HTMLCanvasElement => {
			const canvas = document.createElement( 'canvas' );
			canvas.width = width;
			canvas.height = height;
			const context = canvas.getContext( '2d' );
			const imageData = context.createImageData( width, height );
			// decodeTGA rows are bottom-up; canvases are top-down.
			const rowBytes = width * 4;
			for ( let y = 0; y < height; y ++ ) {
				imageData.data.set( rows.subarray( ( height - 1 - y ) * rowBytes, ( height - y ) * rowBytes ), y * rowBytes );
			}
			context.putImageData( imageData, 0, 0 );
			( canvas as any ).tgaOrigin = decoded.origin;
			return canvas;
		};
		if ( decoded.faces ) {
			return decoded.faces.map( ( face ) => toCanvas( face, decoded.width, decoded.width ) );
		}
		return toCanvas( decoded.data, decoded.width, decoded.height );
	}

	/** Copy TGA origin from the parsed canvas onto the OdysseyTexture. */
	private copyTgaOrigin(texture: OdysseyTexture): void {
		const img = texture.image as any;
		if(img && typeof img.tgaOrigin === 'number'){
			texture.tgaOrigin = img.tgaOrigin;
		}else if(Array.isArray(img) && img[0] && typeof img[0].tgaOrigin === 'number'){
			texture.tgaOrigin = img[0].tgaOrigin;
		}
	}

	/**
	 * CreateTexture — uncompressed cycle sheets are
	 * ImageGetSubImage'd at (i % numx)*subW, (i / numx)*subH into one GL tid per frame.
	 * parse remaps BL/BR into an upright canvas, so row indexing is inverted for those
	 * origins to match 's raw bottom-up buffer (frame 0 = bottom-left cell).
	 */
	applyCycleFrames(texture: OdysseyTexture): void {
		const txi = texture.txi;
		if(!txi || txi.procedureType !== TXIPROCEDURETYPE.CYCLE) return;
		const numx = txi.numx | 0;
		const numy = txi.numy | 0;
		if(numx <= 1 && numy <= 1) return;
		if(numx < 1 || numy < 1) return;

		const src = texture.image as HTMLCanvasElement | HTMLImageElement;
		if(!src || typeof (src as any).width !== 'number') return;

		const sheetW = (src as any).width as number;
		const sheetH = (src as any).height as number;
		const frameW = Math.floor(sheetW / numx);
		const frameH = Math.floor(sheetH / numy);
		if(frameW < 1 || frameH < 1) return;

		const origin = texture.tgaOrigin | 0;
		const invertRows = origin === TGA_ORIGIN_BL || origin === TGA_ORIGIN_BR;

		const frameCount = numx * numy;
		const cycleFrames: OdysseyTexture[] = [];

		for(let i = 0; i < frameCount; i++){
			const col = i % numx;
			const rowFromIndex = Math.floor(i / numx);
			const row = invertRows ? (numy - 1 - rowFromIndex) : rowFromIndex;
			const canvas = document.createElement('canvas');
			canvas.width = frameW;
			canvas.height = frameH;
			const ctx = canvas.getContext('2d');
			if(!ctx) continue;
			ctx.drawImage(src as CanvasImageSource, col * frameW, row * frameH, frameW, frameH, 0, 0, frameW, frameH);

			if(i === 0){
				texture.image = canvas as any;
				texture.needsUpdate = true;
				cycleFrames.push(texture);
			}else{
				const frameTex = new OdysseyTexture(canvas as any);
				frameTex.name = texture.name;
				frameTex.txi = texture.txi;
				frameTex.tgaOrigin = texture.tgaOrigin;
				frameTex.bumpMapType = texture.bumpMapType;
				frameTex.generateMipmaps = texture.generateMipmaps;
				frameTex.wrapS = THREE.RepeatWrapping;
				frameTex.wrapT = THREE.RepeatWrapping;
				frameTex.minFilter = texture.minFilter;
				frameTex.magFilter = texture.magFilter;
				frameTex.needsUpdate = true;
				cycleFrames.push(frameTex);
			}
		}

		texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
		texture.cycleFrames = cycleFrames;
		for(let f = 1; f < cycleFrames.length; f++){
			(cycleFrames[f] as OdysseyTexture).cycleFrames = cycleFrames;
		}
	}

}
