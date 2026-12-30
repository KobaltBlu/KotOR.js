import { MDLLoader } from "@engine/loaders/MDLLoader";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { OdysseyModel } from "@engine/odyssey";
import { GFFField } from "@core/resource/GFFField";
import { GFFStruct } from "@core/resource/GFFStruct";
import { TwoDAObject } from "@core/resource/TwoDAObject";
import { GameEngineType } from "@core/enums/engine";
import { GameState } from "@engine/runtime/GameState";


/**
 * Planetary class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file Planetary.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class Planetary {
  static planets: Planet[];
  static selectedIndex: number;
  static selected: Planet;

  static models: Map<string, OdysseyModel> = new Map();

  static #modelsLoading?: Promise<void>;

  /** Build the planet list from planetary.2da. The models load later (see loadModels). */
  static async Init(){

    Planetary.planets = [];
    Planetary.selectedIndex = -1;
    Planetary.#modelsLoading = undefined;
    const planetary2DA = GameState.TwoDAManager.datatables.get('planetary');
    Planetary.selected = undefined;
    let planetList = planetary2DA.rows;
    for(let i = 0; i < planetary2DA.RowCount; i++){
      const planet = new Planet(planetList[i]);
      Planetary.planets.push(planet);
    }

  }

  /** Take every planet off the galaxy map and select none. */
  static Reset(){
    for(const planet of Planetary.planets || []){
      planet.enabled = false;
      planet.selectable = false;
    }
    Planetary.selectedIndex = -1;
    Planetary.selected = undefined;
  }

  /** Load every planet's model once; later calls wait on the same load. */
  static loadModels(): Promise<void> {
    if(!Planetary.#modelsLoading){
      Planetary.#modelsLoading = (async () => {
        for(const planet of Planetary.planets || []){
          if(planet.model == '****' || !planet.model || Planetary.models.has(planet.model)) continue;
          try{
            // planetary.2da names models the game doesn't ship (K1's lplanet_02..06):
            // such a planet just has none.
            const mdl = await MDLLoader.loader.load(planet.model, { optional: true });
            if(mdl){
              Planetary.models.set(planet.model, mdl);
            }
          }catch(e){
            console.error(e);
          }
        }
      })();
    }
    return Planetary.#modelsLoading;
  }

  /** A planet model by name, loading the planet models first if needed. */
  static async getModel(name: string): Promise<OdysseyModel | undefined> {
    if(!name || name == '****') return undefined;
    if(!Planetary.models.has(name)) await Planetary.loadModels();
    return Planetary.models.get(name);
  }

  /**
   * Whether the player may pick a planet on the map. TSL lets them pick one
   * that is locked and explains why on Accept; KotOR doesn't.
   */
  static CanPick( planet?: Planet ): boolean {
    if(!planet?.enabled) return false;
    return planet.selectable || GameState.GameKey === GameEngineType.TSL;
  }

  /** Select a planet (0 to 15) that may be picked; otherwise nothing changes. */
  static SetSelectedPlanet( index = 0 ){
    if(index < 0 || index >= 16){
      return;
    }
    const planet = Planetary.planets[index];
    if(!Planetary.CanPick(planet)){
      return;
    }
    Planetary.selectedIndex = index;
    Planetary.selected = planet;
  }

  /**
   * SetPlanetAvailable — no-op unless index in 0..15.
   */
  static SetPlanetAvailable(index: number, bState: boolean){
    if((index >>> 0) >= 16){ return; }
    const planet = Planetary.planets[index];
    if(!planet){ return; }
    planet.enabled = bState;
  }

  /**
   * SetPlanetSelectable — no-op unless index in 0..15.
   * Scripts may pass live-content index 16 or scripting constants; ignores those.
   */
  static SetPlanetSelectable(index: number, bState: boolean){
    if((index >>> 0) >= 16){ return; }
    const planet = Planetary.planets[index];
    if(!planet){ return; }
    planet.selectable = bState;
  }

  static GetPlanetByGUITag(sTag = ''): Planet{

    for(let i = 0; i < Planetary.planets.length; i++){
      if(Planetary.planets[i].guitag?.toLowerCase() === sTag.toLowerCase()){
        return Planetary.planets[i];
      }
    }

    return;
  }
  
  static GetPlanetByIndex(index: number = 0): Planet {
    return Planetary.planets[index];
  }

  /** GetPlanetAvailable — 0 when index out of 0..15. */
  static GetPlanetAvailable(index: number): boolean {
    if((index >>> 0) >= 16){ return false; }
    return !!Planetary.planets[index]?.enabled;
  }

  /** GetPlanetSelectable — 0 when index out of 0..15. */
  static GetPlanetSelectable(index: number): boolean {
    if((index >>> 0) >= 16){ return false; }
    return !!Planetary.planets[index]?.selectable;
  }

  /** Available planets in bits 0..15 and selectable ones in bits 16..31. */
  static GetMask(): number {
    let mask = 0;
    for(let i = 0; i < 16; i++){
      const planet = Planetary.planets[i];
      if(planet?.enabled) mask |= 1 << i;
      if(planet?.selectable) mask |= 1 << (i + 16);
    }
    return mask >>> 0;
  }

  static SetMask(mask: number){
    for(let i = 0; i < 16; i++){
      Planetary.SetPlanetAvailable(i, !!(mask & (1 << i)));
      Planetary.SetPlanetSelectable(i, !!(mask & (1 << (i + 16))));
    }
  }

  static SaveStruct(){
    let struct = new GFFStruct();

    // SaveTableInfo hardcodes GlxyMapNumPnts = 16
    const planetCount = 16;
    struct.addField( new GFFField(GFFDataType.DWORD, 'GlxyMapNumPnts') ).setValue(planetCount);

    struct.addField( new GFFField(GFFDataType.DWORD, 'GlxyMapPlntMsk') ).setValue(Planetary.GetMask());
    struct.addField( new GFFField(GFFDataType.INT, 'GlxyMapSelPnt') ).setValue(Planetary.selectedIndex);

    return struct;
  }

}

export class Planet {
  id: number;
  label: string;
  name: number;
  description: number;
  icon: string;
  model: string;
  guitag: string;
  enabled: boolean;
  selectable: boolean;
  lockedOutReason: number = -1;

  constructor(_2da: any = {}){
    this.id = parseInt(TwoDAObject.cellParser(_2da.__rowlabel));
    this.label = TwoDAObject.cellParser(_2da.label);
    this.name = parseInt( TwoDAObject.cellParser(_2da.name) );
    this.description = parseInt( TwoDAObject.cellParser(_2da.description) );
    this.icon = TwoDAObject.cellParser(_2da.icon);
    this.model = TwoDAObject.cellParser(_2da.model);
    this.guitag = TwoDAObject.cellParser(_2da.guitag);
    this.lockedOutReason = TwoDAObject.normalizeValue(_2da.lockedoutreason,'number', -1);

    this.enabled = false;
    this.selectable = false;
  }

  getId(){
    return this.id;
  }

  getLabel(){
    return this.label;
  }

  getName(): string {
    return GameState.TLKManager.TLKStrings[this.name].Value;
  }

  getDescription(): string {
    if(this.description)
      return GameState.TLKManager.TLKStrings[this.description].Value;
    else
      return '';
  }

  getIcon(){
    return this.icon;
  }

  getModel(){
    return this.model;
  }

}
