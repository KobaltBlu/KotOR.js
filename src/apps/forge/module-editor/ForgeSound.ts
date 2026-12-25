import { ForgeGameObject, linearHex } from "@apps/forge/module-editor/ForgeGameObject";
import * as KotOR from "@apps/forge/KotOR";
import { Vector3 } from "@math";
import { HIGHLIGHT_SELECTED_COLOR } from "@apps/forge/module-editor/kernel/highlightColors";
import { SOUND_SPRITE } from "@apps/forge/module-editor/markerSprites";

const SOUND_HELPER = 'sound-helper';
/** The emitter's icon, standing square to the camera at the height it plays, in metres. */
const SOUND_SPRITE_SIZE = 0.6;
const HALF_SPRITE = SOUND_SPRITE_SIZE / 2;
/** The ring drawn around the icon while it is selected. */
const SELECTED_RING_RADIUS = HALF_SPRITE * 1.08;
/** Heard from a place: its range is drawn. */
const SOUND_COLOR_POSITIONAL = 0xaa66ff;
/** Heard all over the area: no range to draw. */
const SOUND_COLOR_AREA = 0x33ccbb;
/** Not playing when the module starts. */
const SOUND_COLOR_INACTIVE = 0x808080;
/** The icon's tint while the sound is not playing when the module starts. */
const SPRITE_TINT_INACTIVE = 0x707070;
const RANGE_SEGMENTS = 64;

const _point = new Vector3();
const _origin = new Vector3();

/** A colour darkened toward black (0 black, 1 as is). */
function dim(hex: number, amount: number): number {
  const r = Math.round(((hex >> 16) & 0xff) * amount), g = Math.round(((hex >> 8) & 0xff) * amount), b = Math.round((hex & 0xff) * amount);
  return (r << 16) | (g << 8) | b;
}

const PRIORITY_LOOPING_AREAWIDE_AMBIENTS = 4;
const PRIORITY_POSITIONAL_AMBIENTS = 5;
const PRIORITY_SINGLE_SHOT_GLOBAL = 21;
const PRIORITY_SINGLE_SHOT_POSITIONAL = 22;

export class ForgeSound extends ForgeGameObject {
  //GIT Instance Properties
  templateResType: typeof KotOR.ResourceTypes = KotOR.ResourceTypes.uts;
  generatedType: number = 0;

  //Blueprint Properties
  active: boolean = false;
  comment: string = '';
  continuous: boolean = false;
  elevation: number = 0;
  hours: number = 0;
  interval: number = 0;
  intervalVariation: number = 0;
  locName: KotOR.CExoLocString = new KotOR.CExoLocString();
  looping: boolean = false;
  maxDistance: number = 0;
  minDistance: number = 0;
  pitchVariation: number = 0;
  positional: boolean = false;
  priority: number = 0;
  random: boolean = false;
  randomPosition: boolean = false;
  randomRangeX: number = 0;
  randomRangeY: number = 0;
  soundResRefs: string[] = [];
  tag: string = '';
  times: number = 0;
  volume: number = 0;
  volumeVariation: number = 0;
  paletteID: number = 0;

  constructor(buffer?: Uint8Array, templateResRef?: string){
    super();
    if(templateResRef){
      this.templateResRef = templateResRef;
    }
    this.applySourceBuffer(buffer);
    this.addEventListener('onPropertyChange', this.onPropertyChange.bind(this));
  }

  onPropertyChange(property: string, newValue: any, oldValue: any){
    if(property === 'looping' || property === 'positional'){
      this.calculatePriority();
    }
    if(property === 'elevation'){
      this.placeHelper();
    }
  }

  protected readBlueprint(){
    if(!this.blueprint) return;
    const root = this.blueprint.RootNode;
    if(!root) return;

    if(root.hasField('Active')){
      this.active = root.getFieldByLabel('Active').getValue() || false;
    }
    if(root.hasField('Comment')){
      this.comment = root.getFieldByLabel('Comment').getValue() || '';
    }
    if(root.hasField('Continuous')){
      this.continuous = root.getFieldByLabel('Continuous').getValue() || false;
    }
    if(root.hasField('Elevation')){
      this.elevation = root.getFieldByLabel('Elevation').getValue() || 0;
    }
    if(root.hasField('Hours')){
      this.hours = root.getFieldByLabel('Hours').getValue() || 0;
    }
    if(root.hasField('Interval')){
      this.interval = root.getFieldByLabel('Interval').getValue() || 0;
    }
    if(root.hasField('IntervalVrtn')){
      this.intervalVariation = root.getFieldByLabel('IntervalVrtn').getValue() || 0;
    }
    if(root.hasField('LocName')){
      this.locName = root.getFieldByLabel('LocName').getCExoLocString() || new KotOR.CExoLocString();
    }
    if(root.hasField('Looping')){
      this.looping = root.getFieldByLabel('Looping').getValue() || false;
    }
    if(root.hasField('MaxDistance')){
      this.maxDistance = root.getFieldByLabel('MaxDistance').getValue() || 0;
    }
    if(root.hasField('MinDistance')){
      this.minDistance = root.getFieldByLabel('MinDistance').getValue() || 0;
    }
    if(root.hasField('PaletteID')){
      this.paletteID = root.getFieldByLabel('PaletteID').getValue() || 0;
    }
    if(root.hasField('PitchVariation')){
      this.pitchVariation = root.getFieldByLabel('PitchVariation').getValue() || 0;
    }
    if(root.hasField('Positional')){
      this.positional = root.getFieldByLabel('Positional').getValue() || false;
    }
    if(root.hasField('Priority')){
      this.priority = root.getFieldByLabel('Priority').getValue() || 0;
    }
    if(root.hasField('Random')){
      this.random = root.getFieldByLabel('Random').getValue() || false;
    }
    if(root.hasField('RandomPosition')){
      this.randomPosition = root.getFieldByLabel('RandomPosition').getValue() || false;
    }
    if(root.hasField('RandomRangeX')){
      this.randomRangeX = root.getFieldByLabel('RandomRangeX').getValue() || 0;
    }
    if(root.hasField('RandomRangeY')){
      this.randomRangeY = root.getFieldByLabel('RandomRangeY').getValue() || 0;
    }
    if(root.hasField('Sounds')){
      const sounds = root.getFieldByLabel('Sounds').getChildStructs();
      this.soundResRefs = [];
      for(let i = 0; i < sounds.length; i++){
        this.soundResRefs.push(sounds[i].getFieldByLabel('Sound').getValue());
      }
    }
    if(root.hasField('Tag')){
      this.tag = root.getFieldByLabel('Tag').getValue() || '';
    }
    if(root.hasField('TemplateResRef')){
      this.templateResRef = root.getFieldByLabel('TemplateResRef').getValue() || '';
    }
    if(root.hasField('Times')){
      this.times = root.getFieldByLabel('Times').getValue() || 0;
    }
    if(root.hasField('Volume')){
      this.volume = root.getFieldByLabel('Volume').getValue() || 0;
    }
    if(root.hasField('VolumeVrtn')){
      this.volumeVariation = root.getFieldByLabel('VolumeVrtn').getValue() || 0;
    }
  }

  protected buildBlueprint(): KotOR.GFFObject {
    this.calculatePriority();
    const blueprint = new KotOR.GFFObject();
    blueprint.FileType = 'UTS ';
    blueprint.RootNode.type = -1;
    const root = blueprint.RootNode;
    if(!root) return blueprint;
    
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'Active', this.active ? 1 : 0) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.CEXOSTRING, 'Comment', this.comment) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'Continuous', this.continuous ? 1 : 0) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'Elevation', this.elevation) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.DWORD, 'Hours', this.hours) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.DWORD, 'Interval', this.interval) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.DWORD, 'IntervalVrtn', this.intervalVariation) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.CEXOLOCSTRING, 'LocName', this.locName) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'Looping', this.looping ? 1 : 0) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'MaxDistance', this.maxDistance) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'MinDistance', this.minDistance) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'PaletteID', this.paletteID) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'PitchVariation', this.pitchVariation) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'Positional', this.positional ? 1 : 0) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'Priority', this.priority) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'Random', this.random ? 1 : 0) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'RandomPosition', this.randomPosition ? 1 : 0) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'RandomRangeX', this.randomRangeX) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'RandomRangeY', this.randomRangeY) );

    const soundsField = new KotOR.GFFField(KotOR.GFFDataType.LIST, 'Sounds');
    for(let i = 0; i < this.soundResRefs.length; i++){
      const soundStruct = new KotOR.GFFStruct();
      soundStruct.addField( new KotOR.GFFField(KotOR.GFFDataType.RESREF, 'Sound', this.soundResRefs[i]) );
      soundsField.addChildStruct(soundStruct);
    }
    root.addField( soundsField );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.CEXOSTRING, 'Tag', this.tag) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.RESREF, 'TemplateResRef', this.templateResRef || '') );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'Times', this.times) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'Volume', this.volume) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'VolumeVrtn', this.volumeVariation) );

    return blueprint;
  }

  calculatePriority(){
    const isLooping = this.looping ? 1 : 0;
    const isPositional = this.positional ? 1 : 0;
    
    // Row 4: Looping area-wide ambients (looping=1, positional=0)
    if (isLooping === 1 && isPositional === 0) {
      this.priority = PRIORITY_LOOPING_AREAWIDE_AMBIENTS;
    }
    // Row 5: Looping positional ambients (looping=1, positional=1)
    else if (isLooping === 1 && isPositional === 1) {
      this.priority = PRIORITY_POSITIONAL_AMBIENTS;
    }
    // Row 21: Single-shot global (looping=0, positional=0)
    else if (isLooping === 0 && isPositional === 0) {
      this.priority = PRIORITY_SINGLE_SHOT_GLOBAL;
    }
    // Row 22: Single-shot positional (looping=0, positional=1)
    else if (isLooping === 0 && isPositional === 1) {
      this.priority = PRIORITY_SINGLE_SHOT_POSITIONAL;
    }
    // Default fallback - should not happen with valid inputs
    else {
      this.priority = PRIORITY_SINGLE_SHOT_GLOBAL;
    }
  }

  async load(){
    this.placeHelper();
  }

  /**
   * The emitter's bounds: around the point the game plays the sound from
   * (its position raised by Elevation), not its range, so framing, box
   * select and picks treat it as the small marker it is.
   */
  private placeHelper(){
    const z = this.elevation || 0;
    this.setHelperBounds(SOUND_HELPER, [-HALF_SPRITE, -HALF_SPRITE, z - HALF_SPRITE], [HALF_SPRITE, HALF_SPRITE, z + HALF_SPRITE]);
    this.updateBoundingBox();
  }

  /** Purple for a sound heard from a place, teal for one heard all over the area, grey when inactive. */
  soundColor(): number {
    if(!this.active) return SOUND_COLOR_INACTIVE;
    return this.positional ? SOUND_COLOR_POSITIONAL : SOUND_COLOR_AREA;
  }

  /** The distances the game hears it between: full volume inside the first, silent past the second. */
  hearingRange(): { min: number; max: number } {
    const min = this.minDistance > 0 ? this.minDistance : 1;
    return { min, max: Math.max(min, this.maxDistance > 0 ? this.maxDistance : min) };
  }

  /** A speaker icon at the height it plays, greyed while it does not play when the module starts. */
  gpuMarkers(): KotOR.ForgeMarker[] {
    if(!this.container.getObjectByName(SOUND_HELPER)) return [];
    const marker = this.spriteMarker(SOUND_SPRITE, SOUND_SPRITE_SIZE, { x: 0, y: 0, z: this.elevation || 0 }, { centred: true });
    if(!marker) return [];
    return [{ ...marker, color: this.active ? 0xffffff : SPRITE_TINT_INACTIVE }];
  }

  /**
   * Where it is heard from, drawn at the height it plays: a ring around the
   * icon while selected, the hearing range as flat rings (min bright, max dim), a stem down
   * to its position when Elevation lifts it and, while selected, the range
   * as a sphere and the box it plays at random within.
   */
  gpuOutline(lines: KotOR.LineBuilder, selected = false): void {
    if(!this.container.getObjectByName(SOUND_HELPER) || !this.shownInScene()) return;
    this.container.updateWorldMatrix(true, false);
    const base = _origin.setFromMatrixPosition(this.container.matrixWorld);
    const ox = base.x, oy = base.y, oz = base.z + (this.elevation || 0);
    const color = this.soundColor();
    const bright = linearHex(color);
    const faint = linearHex(dim(color, selected ? 0.8 : 0.45));

    const circle = (radius: number, hex: number, plane: 'xy' | 'xz' | 'yz' = 'xy') => {
      let px = 0, py = 0, pz = 0;
      for(let i = 0; i <= RANGE_SEGMENTS; i++){
        const a = (i / RANGE_SEGMENTS) * Math.PI * 2;
        const c = Math.cos(a) * radius, s = Math.sin(a) * radius;
        _point.set(ox, oy, oz);
        if(plane === 'xy'){ _point.x += c; _point.y += s; }
        else if(plane === 'xz'){ _point.x += c; _point.z += s; }
        else { _point.y += c; _point.z += s; }
        if(i) lines.segment(px, py, pz, _point.x, _point.y, _point.z, hex);
        px = _point.x; py = _point.y; pz = _point.z;
      }
    };

    if(Math.abs(oz - base.z) > 0.01){
      lines.segment(ox, oy, base.z, ox, oy, oz, faint);
    }
    if(selected) this.selectedRing(lines, ox, oy, oz);

    // A sound heard all over the area has no range to show.
    if(!this.positional) return;
    const range = this.hearingRange();
    circle(range.max, faint);
    if(range.min < range.max) circle(range.min, bright);
    if(selected){
      circle(range.max, faint, 'xz');
      circle(range.max, faint, 'yz');
    }
    // Often tens of metres across, so only for the sound being edited.
    if(selected && this.randomPosition && (this.randomRangeX > 0 || this.randomRangeY > 0)){
      const rx = this.randomRangeX || 0, ry = this.randomRangeY || 0;
      lines.loop([
        new Vector3(ox - rx, oy - ry, oz), new Vector3(ox + rx, oy - ry, oz),
        new Vector3(ox + rx, oy + ry, oz), new Vector3(ox - rx, oy + ry, oz),
      ], bright);
    }
  }

  /** A circle around the icon, square to the camera like the icon itself. */
  private selectedRing(lines: KotOR.LineBuilder, x: number, y: number, z: number): void {
    const camera: KotOR.Gpu.Node | null | undefined = this.context?.currentCamera;
    if(!camera) return;
    camera.updateWorldMatrix(true, false);
    const e = camera.matrixWorld.elements;
    const right = new Vector3(e[0], e[1], e[2]).normalize();
    const up = new Vector3(e[4], e[5], e[6]).normalize();
    const hex = linearHex(HIGHLIGHT_SELECTED_COLOR);
    let px = 0, py = 0, pz = 0;
    for(let i = 0; i <= RANGE_SEGMENTS; i++){
      const a = (i / RANGE_SEGMENTS) * Math.PI * 2;
      const c = Math.cos(a) * SELECTED_RING_RADIUS, s = Math.sin(a) * SELECTED_RING_RADIUS;
      const nx = x + right.x * c + up.x * s, ny = y + right.y * c + up.y * s, nz = z + right.z * c + up.z * s;
      if(i) lines.segment(px, py, pz, nx, ny, nz, hex);
      px = nx; py = ny; pz = nz;
    }
  }

  getGITInstance(): KotOR.GFFStruct {
    const instance = new KotOR.GFFStruct(6);
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.DWORD, 'GeneratedType', this.generatedType));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.RESREF, 'TemplateResRef', this.templateResRef));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'XPosition', this.position.x));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'YPosition', this.position.y));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'ZPosition', this.position.z));
    return instance;
  }

  setGITInstance(strt: KotOR.GFFStruct){
    this.generatedType = (strt.getFieldByLabel('GeneratedType')?.getValue() ?? this.generatedType) as number;
    this.templateResRef = (strt.getFieldByLabel('TemplateResRef')?.getValue() ?? this.templateResRef) as string;
    // GIT uses XPosition*; accept legacy X/Y/Z from older Forge exports
    if(strt.hasField('XPosition')){
      this.position.x = (strt.getFieldByLabel('XPosition')?.getValue() ?? this.position.x) as number;
      this.position.y = (strt.getFieldByLabel('YPosition')?.getValue() ?? this.position.y) as number;
      this.position.z = (strt.getFieldByLabel('ZPosition')?.getValue() ?? this.position.z) as number;
    } else if(strt.hasField('X')){
      this.position.x = (strt.getFieldByLabel('X')?.getValue() ?? this.position.x) as number;
      this.position.y = (strt.getFieldByLabel('Y')?.getValue() ?? this.position.y) as number;
      this.position.z = (strt.getFieldByLabel('Z')?.getValue() ?? this.position.z) as number;
    }
  }

}