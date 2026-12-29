import { fitNumber } from "@apps/forge/helpers/gffForm";
import { ForgeGameObject, createHelperNode, helperBoundsGeometry, type HelperBoundsGeometry, type HelperNode } from "@apps/forge/module-editor/ForgeGameObject";
import { facingFromYaw, yawFromFacing } from "@apps/forge/helpers/gitFacing";
import {
  createVertexHandle,
  disposeVertexHandle,
  setVertexHandleSelected,
} from "@apps/forge/module-editor/vertexHandleVisuals";
import * as KotOR from "@apps/forge/KotOR";
import { ShapeUtils, Vector2, Vector3 } from "@math";
import { POLYGON_ICON_LIFT, TRIGGER_SPRITE } from "@apps/forge/module-editor/markerSprites";

const DEFAULT_OFFSET_Z = 0.01;
const TRIGGER_ICON_HEIGHT = 0.5;

export class ForgeTrigger extends ForgeGameObject {
  vertices: Vector3[] = [
    new Vector3(-0.5, -0.5, DEFAULT_OFFSET_Z),
    new Vector3(0.5, -0.5, DEFAULT_OFFSET_Z),
    new Vector3(0.5, 0.5, DEFAULT_OFFSET_Z),
    new Vector3(-0.5, 0.5, DEFAULT_OFFSET_Z)
  ];

  /**
   * ZOrientation: third component of the GIT orientation unit vector
   * (XO/YO/ZO). LoadTrigger uses Yaw of that vector to rotate geometry; typically ZO is 0.
   */
  zOrientation: number = 0;

  //GIT Instance Properties
  templateResType: typeof KotOR.ResourceTypes = KotOR.ResourceTypes.utt;

  //Blueprint Properties
  autoRemoveKey: boolean = false;
  comment: string = '';
  cursor: number = 0;
  disarmDC: number = 0;
  faction: number = 0;
  highlightHeight: number = 0;
  keyName: string = '';
  loadScreenID: number = 0;
  localizedName: KotOR.CExoLocString = new KotOR.CExoLocString();
  onClick: string = '';
  onDisarm: string = '';
  onTrapTriggered: string = '';
  onHeartbeat: string = '';
  onUserDefined: string = '';
  onEnter: string = '';
  onExit: string = '';
  paletteID: number = 0;
  portraitId: number = 0;
  tag: string = '';
  trapDetectDC: number = 0;
  trapDetectable: boolean = false;
  trapDisarmable: boolean = false;
  trapFlag: boolean = false;
  trapOneShot: boolean = false;
  trapType: number = 0;
  t_type: number = 0;

  // Area transition (GIT instance): where the trigger sends the party.
  /** Tag of the door or waypoint arrived at. */
  linkedTo: string = '';
  /** 0 none, 1 to a door, 2 to a waypoint. */
  linkedToFlags: number = 0;
  /** Module file name to go to; empty stays in this module. */
  linkedToModule: string = '';
  /** Name of the destination shown when hovering over the transition. */
  transitionDestin: KotOR.CExoLocString = new KotOR.CExoLocString(-1);

  /** The polygon's bounds (framing, selection); the viewport draws the polygon itself. */
  bufferGeometry: HelperBoundsGeometry;
  mesh: HelperNode;

  // Vertex manipulation helpers
  vertexHelpersGroup: KotOR.Gpu.Group = new KotOR.Gpu.Group();
  vertexHelpers: KotOR.Gpu.Node[] = [];
  vertexHelperSize: number = 0.125;
  /** The polygon as last triangulated, for the GPU viewport. */
  polygon: { positions: number[]; index: number[]; revision: number } = { positions: [], index: [], revision: 0 };
  selectedVertexIndex: number = -1;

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

    if(root.hasField('AutoRemoveKey')){
      this.autoRemoveKey = root.getFieldByLabel('AutoRemoveKey').getValue() || false;
    }
    if(root.hasField('Comment')){
      this.comment = root.getFieldByLabel('Comment').getValue() || '';
    }
    if(root.hasField('Cursor')){
      this.cursor = root.getFieldByLabel('Cursor').getValue() || 0;
    }
    if(root.hasField('DisarmDC')){
      this.disarmDC = root.getFieldByLabel('DisarmDC').getValue() || 0;
    }
    if(root.hasField('Faction')){
      this.faction = root.getFieldByLabel('Faction').getValue() || 0;
    }
    if(root.hasField('HighlightHeight')){
      this.highlightHeight = root.getFieldByLabel('HighlightHeight').getValue() || 0;
    }
    if(root.hasField('KeyName')){
      this.keyName = root.getFieldByLabel('KeyName').getValue() || '';
    }
    if(root.hasField('LoadScreenID')){
      this.loadScreenID = root.getFieldByLabel('LoadScreenID').getValue() || 0;
    }
    if(root.hasField('LocalizedName')){
      this.localizedName = root.getFieldByLabel('LocalizedName').getCExoLocString() || new KotOR.CExoLocString();
    }
    if(root.hasField('OnClick')){
      this.onClick = root.getFieldByLabel('OnClick').getValue() || '';
    }
    if(root.hasField('OnDisarm')){
      this.onDisarm = root.getFieldByLabel('OnDisarm').getValue() || '';
    }
    if(root.hasField('OnTrapTriggered')){
      this.onTrapTriggered = root.getFieldByLabel('OnTrapTriggered').getValue() || '';
    }
    if(root.hasField('PaletteID')){
      this.paletteID = root.getFieldByLabel('PaletteID').getValue() || 0;
    }
    if(root.hasField('PortraitId')){
      this.portraitId = root.getFieldByLabel('PortraitId').getValue() || 0;
    }
    if(root.hasField('ScriptHeartbeat')){
      this.onHeartbeat = root.getFieldByLabel('ScriptHeartbeat').getValue() || '';
    }else if(root.hasField('ScriptOnHeartbeat')){
      this.onHeartbeat = root.getFieldByLabel('ScriptOnHeartbeat').getValue() || '';
    }
    if(root.hasField('ScriptOnEnter')){
      this.onEnter = root.getFieldByLabel('ScriptOnEnter').getValue() || '';
    }
    if(root.hasField('ScriptOnExit')){
      this.onExit = root.getFieldByLabel('ScriptOnExit').getValue() || '';
    }
    if(root.hasField('ScriptUserDefine')){
      this.onUserDefined = root.getFieldByLabel('ScriptUserDefine').getValue() || '';
    }else if(root.hasField('ScriptOnUserDefine')){
      this.onUserDefined = root.getFieldByLabel('ScriptOnUserDefine').getValue() || '';
    }
    if(root.hasField('Tag')){
      this.tag = root.getFieldByLabel('Tag').getValue() || '';
    }
    if(root.hasField('TemplateResRef')){
      this.templateResRef = root.getFieldByLabel('TemplateResRef').getValue() || '';
    }
    if(root.hasField('TrapDetectDC')){
      this.trapDetectDC = root.getFieldByLabel('TrapDetectDC').getValue() || 0;
    }
    if(root.hasField('TrapDetectable')){
      this.trapDetectable = root.getFieldByLabel('TrapDetectable').getValue() || false;
    }
    if(root.hasField('TrapDisarmable')){
      this.trapDisarmable = root.getFieldByLabel('TrapDisarmable').getValue() || false;
    }
    if(root.hasField('TrapFlag')){
      this.trapFlag = root.getFieldByLabel('TrapFlag').getValue() || false;
    }
    if(root.hasField('TrapOneShot')){
      this.trapOneShot = root.getFieldByLabel('TrapOneShot').getValue() || false;
    }
    if(root.hasField('TrapType')){
      this.trapType = root.getFieldByLabel('TrapType').getValue() || 0;
    }
    if(root.hasField('Type')){
      this.t_type = root.getFieldByLabel('Type').getValue() || 0;
    }
  }

  protected buildBlueprint(): KotOR.GFFObject {
    const blueprint = new KotOR.GFFObject();
    blueprint.FileType = 'UTT ';
    blueprint.RootNode.type = -1;
    const root = blueprint.RootNode;
    if(!root) return blueprint;
    
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'AutoRemoveKey', this.autoRemoveKey ? 1 : 0) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.CEXOSTRING, 'Comment', this.comment) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'Cursor', fitNumber(KotOR.GFFDataType.BYTE, this.cursor)) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'DisarmDC', fitNumber(KotOR.GFFDataType.BYTE, this.disarmDC)) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.DWORD, 'Faction', this.faction) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'HighlightHeight', this.highlightHeight) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.CEXOSTRING, 'KeyName', this.keyName) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.WORD, 'LoadScreenID', this.loadScreenID) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.CEXOLOCSTRING, 'LocalizedName', this.localizedName) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.RESREF, 'OnClick', this.onClick) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.RESREF, 'OnDisarm', this.onDisarm) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.RESREF, 'OnTrapTriggered', this.onTrapTriggered) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'PaletteID', this.paletteID) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.WORD, 'PortraitId', this.portraitId) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.RESREF, 'ScriptHeartbeat', this.onHeartbeat) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.RESREF, 'ScriptOnEnter', this.onEnter) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.RESREF, 'ScriptOnExit', this.onExit) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.RESREF, 'ScriptUserDefine', this.onUserDefined) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.CEXOSTRING, 'Tag', this.tag) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.RESREF, 'TemplateResRef', this.templateResRef || '') );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'TrapDetectDC', fitNumber(KotOR.GFFDataType.BYTE, this.trapDetectDC)) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'TrapDetectable', this.trapDetectable ? 1 : 0) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'TrapDisarmable', this.trapDisarmable ? 1 : 0) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'TrapFlag', this.trapFlag ? 1 : 0) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'TrapOneShot', this.trapOneShot ? 1 : 0) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'TrapType', this.trapType) );
    root.addField( new KotOR.GFFField(KotOR.GFFDataType.INT, 'Type', this.t_type) );

    return blueprint;
  }

  buildGeometry(){
    const vertices = this.vertices.slice();
    const holes: Vector2[][] = [];
    const triangles = ShapeUtils.triangulateShape( vertices, holes );
    this.polygon = {
      positions: vertices.flatMap((v: Vector3) => [v.x, v.y, v.z]),
      index: triangles.flat(),
      revision: this.polygon.revision + 1,
    };
    if(!this.bufferGeometry){
      this.bufferGeometry = helperBoundsGeometry();
    }
    this.bufferGeometry.boundingBox.setFromPoints(vertices);
    if(this.mesh) this.updateBoundingBox();
  }

  async load(){
    this.buildGeometry();
    if(!this.mesh){
      this.mesh = createHelperNode('polygon-bounds', this);
      this.container.add(this.mesh);
    }
    this.mesh.geometry = this.bufferGeometry;
    this.updateBoundingBox();
    
    // Initialize vertex helpers group
    this.vertexHelpersGroup.visible = false;
    if(!this.container.children.includes(this.vertexHelpersGroup)){
      this.container.add(this.vertexHelpersGroup);
    }
  }

  gpuOutline(lines: KotOR.LineBuilder): void {
    // Lighter than the fill so the trigger's edge reads over it.
    this.polygonOutline(lines, this.vertices, 0xFF4D4D);
  }

  /** The area, its vertex handles while editing, and a tripwire icon over its middle. */
  gpuMarkers(): KotOR.ForgeMarker[] {
    const markers = this.polygonMarkers(this.polygon, 0xFF0000, { group: this.vertexHelpersGroup, list: this.vertexHelpers, selected: this.selectedVertexIndex });
    const icon = markers.length ? this.polygonSpriteMarker(TRIGGER_SPRITE, TRIGGER_ICON_HEIGHT, this.vertices, POLYGON_ICON_LIFT) : null;
    if(icon) markers.push(icon);
    return markers;
  }

  buildVertexHelpers(){
    // Clear existing helpers
    while(this.vertexHelpers.length > 0){
      const helper = this.vertexHelpers.pop();
      if(helper){
        disposeVertexHandle(helper);
      }
    }
    
    // Create helpers for each vertex
    for(let i = 0; i < this.vertices.length; i++){
      const vertex = this.vertices[i];
      const helper = createVertexHandle(this.vertexHelperSize, {
        vertexIndex: i,
        forgeGameObject: this,
      });
      helper.position.copy(vertex);
      this.vertexHelpersGroup.add(helper);
      this.vertexHelpers.push(helper);
    }
  }

  showVertexHelpers(show: boolean = true){
    this.vertexHelpersGroup.visible = show;
    if(show && this.vertexHelpers.length === 0){
      this.buildVertexHelpers();
    }
  }

  addVertex(vertex?: Vector3){
    this.vertices.push(vertex ? vertex.clone() : new Vector3(0, 0, DEFAULT_OFFSET_Z));
    this.buildGeometry();
    if(this.mesh){
      this.mesh.geometry = this.bufferGeometry;
    }
    this.buildVertexHelpers();
    return this.vertices.length - 1;
  }

  removeVertex(index: number){
    if(index < 0 || index >= this.vertices.length || this.vertices.length <= 3){
      return false;
    }
    this.vertices.splice(index, 1);
    this.buildGeometry();
    if(this.mesh){
      this.mesh.geometry = this.bufferGeometry;
    }
    this.buildVertexHelpers();
    this.selectVertex(-1);
    return true;
  }

  selectVertex(index: number = -1){
    this.selectedVertexIndex = index;
    for(let i = 0; i < this.vertexHelpers.length; i++){
      setVertexHandleSelected(this.vertexHelpers[i], i === index);
    }
  }

  updateVertexFromHelper(vertexIndex: number, helper: KotOR.Gpu.Node){
    if(vertexIndex >= 0 && vertexIndex < this.vertices.length){
      const vertex = this.vertices[vertexIndex];
      const localPos = helper.position.clone();
      
      // Update vertex position if it changed
      if(!vertex.equals(localPos)){
        vertex.copy(localPos);
        // Rebuild geometry with new vertex positions
        this.buildGeometry();
        if(this.mesh){
          this.mesh.geometry = this.bufferGeometry;
        }
      }
    }
  }

  update(delta: number = 0){
    // Update vertex positions from helpers
    if(this.vertexHelpers.length > 0 && this.vertices.length === this.vertexHelpers.length){
      let geometryNeedsUpdate = false;
      
      for(let i = 0; i < this.vertices.length; i++){
        const vertex = this.vertices[i];
        const helper = this.vertexHelpers[i];
        
        if(vertex && helper){
          const localPos = helper.position.clone();
          
          // Update vertex position if it changed
          if(!vertex.equals(localPos)){
            vertex.copy(localPos);
            geometryNeedsUpdate = true;
          }
        }
      }
      
      // Rebuild geometry if any vertices changed
      if(geometryNeedsUpdate){
        this.buildGeometry();
        if(this.mesh){
          this.mesh.geometry = this.bufferGeometry;
        }
      }
    }
  }

  getGITInstance(): KotOR.GFFStruct {
    const instance = new KotOR.GFFStruct(1);
    const facing = facingFromYaw(this.rotation.z);
    const geometryField = instance.addField(new KotOR.GFFField(KotOR.GFFDataType.LIST, 'Geometry'));
    for(let i = 0, len = this.vertices.length; i < len; i++){
      const geometryStruct = new KotOR.GFFStruct(3);
      geometryStruct.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'PointX', this.vertices[i].x));
      geometryStruct.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'PointY', this.vertices[i].y));
      geometryStruct.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'PointZ', this.vertices[i].z));
      geometryField?.addChildStruct(geometryStruct);
    }
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.RESREF, 'TemplateResRef', this.templateResRef));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.CEXOSTRING, 'Tag', this.tag));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.CEXOLOCSTRING, 'TransitionDestin'))!.setCExoLocString(this.transitionDestin);
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.RESREF, 'LinkedToModule', this.linkedToModule));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.CEXOSTRING, 'LinkedTo', this.linkedTo));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.BYTE, 'LinkedToFlags', this.linkedToFlags & 0xFF));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'XOrientation', facing.x));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'XPosition', this.position.x));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'YOrientation', facing.y));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'YPosition', this.position.y));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'ZOrientation', this.zOrientation));
    instance.addField(new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'ZPosition', this.position.z));
    return instance;
  }

  setGITInstance(strt: KotOR.GFFStruct){
    this.vertices = [];
    const geometryField = strt.getFieldByLabel('Geometry');
    if(geometryField){
      for(let i = 0, len = geometryField.getChildStructs().length; i < len; i++){
        const geometryStruct = geometryField.getChildStructs()[i];
        this.vertices.push(
          new Vector3(
            geometryStruct.getFieldByLabel('PointX').getValue() as number, 
            geometryStruct.getFieldByLabel('PointY').getValue() as number, 
            geometryStruct.getFieldByLabel('PointZ').getValue() as number
          )
        );
      }
    }
    this.templateResRef = (strt.getFieldByLabel('TemplateResRef')?.getValue() ?? this.templateResRef) as string;
    // The instance's own tag and transition win over the blueprint's.
    if(strt.hasField('Tag')) this.tag = String(strt.getFieldByLabel('Tag').getValue() || '');
    if(strt.hasField('LinkedTo')) this.linkedTo = String(strt.getFieldByLabel('LinkedTo').getValue() || '');
    if(strt.hasField('LinkedToFlags')) this.linkedToFlags = Number(strt.getFieldByLabel('LinkedToFlags').getValue()) || 0;
    if(strt.hasField('LinkedToModule')) this.linkedToModule = String(strt.getFieldByLabel('LinkedToModule').getValue() || '');
    if(strt.hasField('TransitionDestin')){
      this.transitionDestin = strt.getFieldByLabel('TransitionDestin').getCExoLocString() || new KotOR.CExoLocString(-1);
    }
    const xo = strt.hasField('XOrientation') ? strt.getFieldByLabel('XOrientation').getValue() as number : 0;
    const yo = strt.hasField('YOrientation') ? strt.getFieldByLabel('YOrientation').getValue() as number : 1;
    this.rotation.z = yawFromFacing(xo, yo);
    this.zOrientation = strt.hasField('ZOrientation') ? strt.getFieldByLabel('ZOrientation').getValue() as number : 0;
    this.position.x = (strt.getFieldByLabel('XPosition')?.getValue() ?? this.position.x) as number;
    this.position.y = (strt.getFieldByLabel('YPosition')?.getValue() ?? this.position.y) as number;
    this.position.z = (strt.getFieldByLabel('ZPosition')?.getValue() ?? this.position.z) as number;
  }

}