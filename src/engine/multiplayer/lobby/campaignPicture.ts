import { decodeTGA } from "@core/utility/TGADecoder";
import { GUI_IMAGES } from "@engine/gui/GUIDrawState";
import { OdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";

/** Raised for each picture: the renderer keeps the one it has for a name. */
let serial = 0;
let kept: { id: number; texture: OdysseyTexture } | undefined;

const BYTES_PER_PIXEL = 4;

/** Guest: the picture of the host's save, under the number the lobby gives it. */
export function keepPicture(id: number, tga: Uint8Array): void {
  forgetPicture();
  try{
    const { width, height, data } = decodeTGA(tga);
    const row = width * BYTES_PER_PIXEL;
    const pixels = new Uint8Array(row * height);
    for(let y = 0; y < height; y++) pixels.set(data.subarray(y * row, (y + 1) * row), (height - 1 - y) * row);
    const texture = new OdysseyTexture();
    texture.name = `mp_campaign_${++serial}`;
    GUI_IMAGES.set(texture.name, { pixels, width, height });
    kept = { id, texture };
  }catch(e){
    console.warn('Could not read the picture of the host\'s save', e);
  }
}

export function forgetPicture(): void {
  if(kept) GUI_IMAGES.delete(kept.texture.name);
  kept = undefined;
}

/** Undefined while it is still on its way. */
export const pictureOf = (id: number): OdysseyTexture | undefined => id && kept?.id === id ? kept.texture : undefined;
