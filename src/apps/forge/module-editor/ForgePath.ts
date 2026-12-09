import { ForgeGameObject } from "@apps/forge/module-editor/ForgeGameObject";
import * as KotOR from "@apps/forge/KotOR";

/**
 * Lightweight path placeholder for module scene / future GIT path markers.
 * Deep path editing remains in TabPTHEditorState (.pth).
 */
export class ForgePath extends ForgeGameObject {
  pathId: string = '';

  constructor(pathId?: string){
    super();
    if(pathId){
      this.pathId = pathId;
    }
  }

  async load(){
    // No mesh: the area's path is edited with the module editor's Path tool (ForgeAreaPath).
  }

  getEditorName(): string {
    return this.pathId || 'Path';
  }
}
