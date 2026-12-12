import { AsyncLoop } from "@core/utility/AsyncLoop";
import * as path from 'path';
import { ERFObject } from "@core/resource/ERFObject";

/**
 * ERFManager class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file ERFManager.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ERFManager {

  static ERFs: Map<string, ERFObject> = new Map();

  static #deferred: Map<string, () => Promise<ERFObject | undefined>> = new Map();
  static #pending: Map<string, Promise<ERFObject | undefined>> = new Map();

  static addERF(name: string, erf: ERFObject){
    ERFManager.#deferred.delete(name);
    ERFManager.ERFs.set(name, erf);
  }

  /** Register an archive that is only opened the first time getERF asks for it. */
  static deferERF(name: string, load: () => Promise<ERFObject | undefined>){
    if(ERFManager.ERFs.has(name)) return;
    ERFManager.#deferred.set(name, load);
  }

  /** An archive by name, opening it first if it was deferred. */
  static async getERF(name: string): Promise<ERFObject | undefined> {
    const erf = ERFManager.ERFs.get(name);
    if(erf) return erf;
    let pending = ERFManager.#pending.get(name);
    if(!pending){
      const load = ERFManager.#deferred.get(name);
      if(!load) return undefined;
      pending = load().then((loaded) => {
        if(loaded) ERFManager.addERF(name, loaded);
        return loaded;
      }, (e): undefined => {
        console.error('ERFManager.getERF: failed to open', name, e);
        return undefined;
      }).finally(() => {
        ERFManager.#pending.delete(name);
      });
      ERFManager.#pending.set(name, pending);
    }
    return pending;
  }

  static FindByPath(archivePath: string): ERFObject | undefined {
    if(!archivePath){
      return undefined;
    }
    const normalized = String(archivePath).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase();
    const base = (normalized.split('/').pop() || normalized).replace(/\.[^.]+$/, '');
    const byName = ERFManager.ERFs.get(base) || ERFManager.ERFs.get(path.parse(archivePath).name);
    if(byName){
      return byName;
    }
    for(const erf of ERFManager.ERFs.values()){
      const p = String(erf.resource_path || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase();
      if(p === normalized || p.endsWith('/' + normalized) || normalized.endsWith('/' + p)){
        return erf;
      }
    }
    return undefined;
  }

}
