/**
 * A door's (.dwk) or placeable's (.pwk) own walkmesh, read for the module
 * editor's Walkmeshes layer. Many placeables have none.
 *
 * @file objectWalkmesh.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import * as KotOR from "@apps/forge/KotOR";
import { ForgeState } from "@apps/forge/states/ForgeState";

export async function loadObjectWalkmesh(kind: 'dwk' | 'pwk', resref: string): Promise<KotOR.OdysseyWalkMesh | undefined> {
  const name = String(resref || '').toLowerCase();
  if(!name || !ForgeState.hasGameData) return undefined;
  try{
    const buffer = await KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes[kind], name);
    if(!buffer?.length) return undefined;
    const wok = new KotOR.OdysseyWalkMesh(new KotOR.BinaryReader(buffer));
    wok.name = name;
    return wok;
  }catch{
    return undefined;
  }
}
