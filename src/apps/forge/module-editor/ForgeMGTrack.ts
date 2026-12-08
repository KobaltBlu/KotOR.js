import { Vector3 } from "@math";
import type { ILayoutTrack } from "@core/interface/resource/ILayoutTrack";

export class ForgeMGTrack {
  // Basic properties
  name: string = '';
  position: Vector3 = new Vector3(0, 0, 0);
  index: number = 0;

  constructor(layout?: ILayoutTrack){
    if(layout){
      this.loadFromLayout(layout);
    }
  }

  loadFromLayout(layout: ILayoutTrack){
    this.name = layout.name.replace(/\0[\s\S]*$/g,'').toLowerCase();
    this.position.set(layout.position.x, layout.position.y, layout.position.z);
  }
}

