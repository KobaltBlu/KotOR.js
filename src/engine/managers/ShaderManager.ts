import * as THREE from "three";

import { Shader } from "@engine/render/shaders/Shader";
import { ShaderAuroraGUI } from "@engine/render/shaders/ShaderAuroraGUI";
import { ShaderFogOfWar } from "@engine/render/shaders/ShaderFogOfWar";


/**
 * ShaderManager class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file ShaderManager.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ShaderManager {

  static Shaders: Map<string, Shader> = new Map();

  static AddShader(shader: Shader){
    THREE.ShaderLib[shader.name] = {
      fragmentShader: shader.getFragment(),
      vertexShader: shader.getVertex(),
      uniforms: THREE.UniformsUtils.merge(shader.getUniforms())
    };
    ShaderManager.Shaders.set(shader.name, shader);
  }

  static Init(){
    
  }

}

ShaderManager.AddShader(new ShaderAuroraGUI());
ShaderManager.AddShader(new ShaderFogOfWar());
