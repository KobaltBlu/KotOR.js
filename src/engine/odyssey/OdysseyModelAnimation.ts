import { Quaternion, Vector3 } from "@math";
import { OdysseyModelAnimationNode } from "@engine/odyssey/OdysseyModelAnimationNode";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { OdysseyModelNodeAnimMesh } from "@engine/odyssey/OdysseyModelNodeAnimMesh";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { OdysseyModelUtility } from "@engine/odyssey/OdysseyModelUtility";
import { IOdysseyAnimationEvent } from "@core/interface/odyssey/IOdysseyAnimationEvent";
import { keepWritten } from "@engine/odyssey/writtenNames";
import { GameState } from "@engine/runtime/GameState";
import type { SWAnimation } from '@engine/rules/SWAnimation';

/**
 * OdysseyModelAnimation class.
 * 
 * The OdysseyModelAnimation class holds the values used in animations.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file OdysseyModelAnimation.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class OdysseyModelAnimation {
  _position: Vector3 = new Vector3();
  _quaternion: Quaternion = new Quaternion();
  functionPointer0: number;
  functionPointer1: number;
  name: string;
  /** The names above as the file spelled them, by field. */
  written?: Record<string, string>;
  rootNodeOffset: number;
  nodeCount: number;
  refCount: number;
  geometryType: number;
  unknown4: Uint8Array;
  length: number;
  transition: number;
  /** Size of the clip's movements on the body playing it, when borrowed from a body of another size. */
  positionScale: number = 1;
  /** Aurora `animroot` field (32 chars in MDL); legacy alias `modelName`. */
  animRoot: string = '';
  modelName: string;
  events: IOdysseyAnimationEvent[] = [];
  nodes: OdysseyModelAnimationNode[] = [];
  rootNode: OdysseyModelAnimationNode;
  type: string;
  
  odysseyModel: OdysseyModel;

  constructor(){
    this.type = 'OdysseyModelAnimation';
    this.rootNode = new OdysseyModelAnimationNode();

    this._position = new Vector3();
    this._quaternion = new Quaternion();
  }

  readBinary(odysseyModel: OdysseyModel){
    this.odysseyModel = odysseyModel;

    //GeometryHeader
    this.functionPointer0 = this.odysseyModel.mdlReader.readUInt32(); //4Byte Function pointer
    this.functionPointer1 = this.odysseyModel.mdlReader.readUInt32(); //4Byte Function pointer

    this.name = this.odysseyModel.mdlReader.readChars(32).replace(/\0[\s\S]*$/g,'');
    this.rootNodeOffset = this.odysseyModel.mdlReader.readUInt32();
    this.nodeCount = this.odysseyModel.mdlReader.readUInt32();

    this.odysseyModel.mdlReader.skip(24); //Skip unknown array definitions

    this.refCount = this.odysseyModel.mdlReader.readUInt32();
    this.geometryType = this.odysseyModel.mdlReader.readByte(); //Model Type
    this.unknown4 = this.odysseyModel.mdlReader.readBytes(3); //Padding

    //Animation
    this.length = this.odysseyModel.mdlReader.readSingle();
    this.transition = this.odysseyModel.mdlReader.readSingle();
    const animRoot = this.odysseyModel.mdlReader.readChars(32).replace(/\0[\s\S]*$/g,'');
    this.animRoot = animRoot.toLowerCase();
    keepWritten(this, 'animRoot', animRoot);
    this.modelName = this.animRoot;

    let _eventsDef = OdysseyModelUtility.ReadArrayDefinition(this.odysseyModel.mdlReader);
    //anim.events = OdysseyModelUtility.ReadArrayFloats(this.mdlReader, this.fileHeader.ModelDataOffset + _eventsDef.offset, _eventsDef.count);
    this.events = new Array(_eventsDef.count);
    this.odysseyModel.mdlReader.skip(4); //Unknown uint32

    if (_eventsDef.count > 0) {
      this.odysseyModel.mdlReader.seek(this.odysseyModel.fileHeader.modelDataOffset + _eventsDef.offset);
      for (let i = 0; i < _eventsDef.count; i++) {
        this.events[i] = { 
          length: this.odysseyModel.mdlReader.readSingle(), 
          name: this.odysseyModel.mdlReader.readChars(32).replace(/\0[\s\S]*$/g,'') 
        };
      }
    }

    //Animation Node
    this.nodes = [];
    this.rootNode = this.readAnimationNode(this.odysseyModel.fileHeader.modelDataOffset + this.rootNodeOffset);

  }

  readAnimationNode(offset: number){
    this.odysseyModel.mdlReader.seek(offset);

    const node = new OdysseyModelAnimationNode(this);
    node.readBinary(this.odysseyModel);
    this.nodes.push(node);
    if(node.nodeType === (OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh | OdysseyModelNodeType.Anim)){
      this.odysseyModel.mdlReader.seek(offset);
      const mesh = new OdysseyModelNodeAnimMesh(undefined);
      mesh.readBinary(this.odysseyModel);
      mesh.odysseyModel = undefined;
      mesh.nodePosition = offset - this.odysseyModel.fileHeader.modelDataOffset;
      node.animMesh = mesh;
    }

    //Child Animation Nodes
    let len = node.childOffsets.length;
    for (let i = 0; i < len; i++) {
      node.children.push(
        this.readAnimationNode( this.odysseyModel.fileHeader.modelDataOffset + node.childOffsets[i] )
      );
    }

    return node;
  }

  static From(original: any){
    const anim = new OdysseyModelAnimation();
    anim.rootNode = original.rootNode;
    anim.nodes = original.nodes;
    anim.modelName = original.ModelName ?? original.modelName;
    anim.animRoot = original.animRoot ?? anim.modelName ?? '';
    anim.events = original.events;
    anim.name = original.name?.toLowerCase().trim() || '';
    anim.length = original.length;
    anim.transition = original.transition;
    anim.positionScale = original.positionScale ?? 1;

    return anim;
  }

  getDamageDelay(){
    for(let i = 0, len = this.events.length; i < len; i++){
      if(this.events[i].name?.toLowerCase() == 'hit'){
        return this.events[i].length;
      }
    }
    return 0.5;
  }

  static GetAnimation2DA(name = ''): SWAnimation {
    const animation = GameState.SWRuleSet.animationNameMap.get(name.toLowerCase());
    if(animation){
      return animation;
    }
    return {} as SWAnimation;
  }

}
