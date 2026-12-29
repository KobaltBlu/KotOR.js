import { ForgeGameObject } from "@apps/forge/module-editor/ForgeGameObject";
import { facingFromYaw, yawFromFacing } from "@apps/forge/helpers/gitFacing";
import * as KotOR from "@apps/forge/KotOR";
import { WAYPOINT_NOTE_SPRITE, WAYPOINT_SPRITE } from "@apps/forge/module-editor/markerSprites";

/** The pin's height in metres; its tip rests on the point. */
const WAYPOINT_PIN_HEIGHT = 0.8;
const WAYPOINT_RING_RADIUS = 0.3;
const WAYPOINT_COLOR = 0x44aaff;

export class ForgeWaypoint extends ForgeGameObject {
  //GIT Instance Properties
  templateResType: typeof KotOR.ResourceTypes = KotOR.ResourceTypes.utw;

  //Blueprint Properties
  appearance: number = 0;
  comment: string = '';
  description: KotOR.CExoLocString = new KotOR.CExoLocString();
  hasMapNote: boolean = false;
  linkedTo: string = '';
  localizedName: KotOR.CExoLocString = new KotOR.CExoLocString();
  mapNote: KotOR.CExoLocString = new KotOR.CExoLocString();
  mapNoteEnabled: boolean = false;
  paletteID: number = 0;
  tag: string = '';

  constructor(buffer?: Uint8Array, templateResRef?: string){
    super();
    if(templateResRef){
      this.templateResRef = templateResRef;
    }
    this.applySourceBuffer(buffer);
    this.addEventListener('onPropertyChange', this.onPropertyChange.bind(this));
  }

  onPropertyChange(property: string, newValue: any, oldValue: any){
  }

  protected readBlueprint(){
    if(!this.blueprint) return;
    const root = this.blueprint.RootNode;
    if(!root) return;

    if(root.hasField('Appearance')){
      this.appearance = root.getFieldByLabel('Appearance').getValue() || 0;
    }
    if(root.hasField('Comment')){
      this.comment = root.getFieldByLabel('Comment').getValue() || '';
    }
    if(root.hasField('Description')){
      this.description = root.getFieldByLabel('Description')?.getCExoLocString() || new KotOR.CExoLocString();
    }
    if(root.hasField('HasMapNote')){
      this.hasMapNote = root.getFieldByLabel('HasMapNote').getValue() || false;
    }
    if(root.hasField('LinkedTo')){
      this.linkedTo = root.getFieldByLabel('LinkedTo').getValue() || '';
    }
    if(root.hasField('LocalizedName')){
      this.localizedName = root.getFieldByLabel('LocalizedName')?.getCExoLocString() || new KotOR.CExoLocString();
    }
    if(root.hasField('MapNote')){
      this.mapNote = root.getFieldByLabel('MapNote')?.getCExoLocString() || new KotOR.CExoLocString();
    }
    if(root.hasField('MapNoteEnabled')){
      this.mapNoteEnabled = root.getFieldByLabel('MapNoteEnabled').getValue() || false;
    }
    if(root.hasField('PaletteID')){
      this.paletteID = root.getFieldByLabel('PaletteID').getValue() || 0;
    }
    if(root.hasField('Tag')){
      this.tag = root.getFieldByLabel('Tag').getValue() || '';
    }
    if(root.hasField('TemplateResRef')){
      this.templateResRef = root.getFieldByLabel('TemplateResRef').getValue() || '';
    }
  }

  protected buildBlueprint(): KotOR.GFFObject {
    const blueprint = new KotOR.GFFObject();
    blueprint.FileType = 'UTW ';
    blueprint.RootNode.type = -1;
    const root = blueprint.RootNode;
    if(!root) return blueprint;
    
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'Appearance', this.appearance) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.CEXOSTRING, 'Comment', this.comment) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.CEXOLOCSTRING, 'Description', this.description) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'HasMapNote', this.hasMapNote ? 1 : 0) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.CEXOSTRING, 'LinkedTo', this.linkedTo) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.CEXOLOCSTRING, 'LocalizedName', this.localizedName) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.CEXOLOCSTRING, 'MapNote', this.mapNote) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'MapNoteEnabled', this.mapNoteEnabled ? 1 : 0) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'PaletteID', this.paletteID) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.CEXOSTRING, 'Tag', this.tag) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.RESREF, 'TemplateResRef', this.templateResRef || '') );

    return blueprint;
  }

  async load(){
    if(!this.container.getObjectByName('waypoint-helper')){
      this.setHelperBounds('waypoint-helper', [-WAYPOINT_RING_RADIUS, -WAYPOINT_RING_RADIUS, 0], [WAYPOINT_RING_RADIUS, WAYPOINT_RING_RADIUS, WAYPOINT_PIN_HEIGHT]);
    }
    this.updateBoundingBox();
  }

  /** A pin standing on the point, its note style when the waypoint shows a map note. */
  gpuMarkers(): KotOR.ForgeMarker[] {
    if(!this.container.getObjectByName('waypoint-helper')) return [];
    const sprite = this.hasMapNote ? WAYPOINT_NOTE_SPRITE : WAYPOINT_SPRITE;
    const marker = this.spriteMarker(sprite, WAYPOINT_PIN_HEIGHT, { x: 0, y: 0, z: 0 });
    return marker ? [marker] : [];
  }

  /** A ring on the ground with an arrow along the facing. */
  gpuOutline(lines: KotOR.LineBuilder, selected = false): void {
    if(!this.container.getObjectByName('waypoint-helper')) return;
    this.groundRing(lines, WAYPOINT_RING_RADIUS, WAYPOINT_COLOR, selected, true);
  }

  getGITInstance(): KotOR.GFFStruct {
    const instance = new KotOR.GFFStruct(5);
    const facing = facingFromYaw(this.rotation.z);
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'Appearance', this.appearance));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.CEXOLOCSTRING, 'Description', this.description));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'HasMapNote', this.hasMapNote ? 1 : 0));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.CEXOSTRING, 'LinkedTo', this.linkedTo));
    const localizedNameField = instance.addField(new KotOR.GFFField(KotOR.GFFDataType.CEXOLOCSTRING, 'LocalizedName'))!;
    localizedNameField.setCExoLocString(this.localizedName);
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.CEXOLOCSTRING, 'MapNote', this.mapNote));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'MapNoteEnabled', this.mapNoteEnabled ? 1 : 0));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.CEXOSTRING, 'Tag', this.tag));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.RESREF, 'TemplateResRef', this.templateResRef));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'XOrientation', facing.x));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'XPosition', this.position.x));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'YOrientation', facing.y));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'YPosition', this.position.y));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'ZPosition', this.position.z));
    return instance;
  }

  setGITInstance(strt: KotOR.GFFStruct){
    this.appearance = (strt.getFieldByLabel('Appearance')?.getValue() ?? this.appearance) as number;
    this.description = strt.getFieldByLabel('Description')?.getCExoLocString() || new KotOR.CExoLocString();
    this.hasMapNote = (strt.getFieldByLabel('HasMapNote')?.getValue() ?? this.hasMapNote) as boolean;
    this.linkedTo = (strt.getFieldByLabel('LinkedTo')?.getValue() ?? this.linkedTo) as string;
    if(strt.hasField('LocalizedName')){
      this.localizedName = strt.getFieldByLabel('LocalizedName')?.getCExoLocString() || new KotOR.CExoLocString();
    }
    this.mapNote = strt.getFieldByLabel('MapNote')?.getCExoLocString() || new KotOR.CExoLocString();
    this.mapNoteEnabled = (strt.getFieldByLabel('MapNoteEnabled')?.getValue() ?? this.mapNoteEnabled) as boolean;
    this.tag = (strt.getFieldByLabel('Tag')?.getValue() ?? this.tag) as string;
    this.templateResRef = (strt.getFieldByLabel('TemplateResRef')?.getValue() ?? this.templateResRef) as string;
    const xo = (strt.getFieldByLabel('XOrientation')?.getValue() ?? 0) as number;
    const yo = (strt.getFieldByLabel('YOrientation')?.getValue() ?? 1) as number;
    this.rotation.z = yawFromFacing(xo, yo);
    this.position.x = (strt.getFieldByLabel('XPosition')?.getValue() ?? this.position.x) as number;
    this.position.y = (strt.getFieldByLabel('YPosition')?.getValue() ?? this.position.y) as number;
    this.position.z = (strt.getFieldByLabel('ZPosition')?.getValue() ?? this.position.z) as number;
  }
}