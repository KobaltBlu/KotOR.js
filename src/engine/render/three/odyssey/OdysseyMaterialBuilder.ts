import * as THREE from "three";
import { Color } from "@math";
import { TXIBlending } from "@core/enums/graphics/txi/TXIBlending";
import { TXIPROCEDURETYPE } from "@core/enums/graphics/txi/TXIPROCEDURETYPE";
import { OdysseyTexture } from "@engine/render/three/odyssey/OdysseyTexture";
import { TextureLoader } from "@engine/loaders";
import { TextureAnimationManager } from "@engine/managers/TextureAnimationManager";
import { syncOdysseyMapTransforms } from "@engine/render/shaders/chunks/OdysseyLighting";

function applyWrapToCycleFrames(texture: OdysseyTexture): void {
  const frames = texture?.cycleFrames;
  if(!frames || frames.length < 2) return;
  for(let i = 0; i < frames.length; i++){
    const frame = frames[i];
    if(!frame || frame === texture) continue;
    frame.wrapS = texture.wrapS;
    frame.wrapT = texture.wrapT;
    frame.needsUpdate = true;
  }
}

export type OdysseyTextureResolver = (resRef: string, noCache?: boolean) => Promise<OdysseyTexture>;

export interface ApplyTXIOptions {
  resolveTexture: OdysseyTextureResolver;
  noCache?: boolean;
  managedTextures?: Set<OdysseyTexture>;
}

export class OdysseyMaterialBuilder {
  /**
   * Current area DefaultEnvMap resref. envmap assign resolves
   * the envmap resref "DEFAULT" to the module area's DefaultEnvMap before binding.
   * Set by Area (game) / ForgeArea (forge) when an area is loaded.
   */
  static defaultEnvMap: string = '';

  /**
   * Resolve an envmap resref like envmap assign:
   * "DEFAULT" maps to the current area's DefaultEnvMap; an empty result means skip binding.
   */
  static resolveEnvMapResRef(resRef: string): string {
    if(!resRef){ return ''; }
    if(resRef.trim().toUpperCase() === 'DEFAULT'){
      return OdysseyMaterialBuilder.defaultEnvMap || '';
    }
    return resRef;
  }

  static createOdysseyMaterial(map?: THREE.Texture): THREE.ShaderMaterial {
    const uniforms = THREE.UniformsUtils.clone((THREE.ShaderLib as any).odyssey.uniforms);
    uniforms.map.value = map ?? null;
    if(map){
      syncOdysseyMapTransforms(uniforms, 'map', map);
    }
    uniforms.time.value = 0;
    uniforms.opacity.value = 1.0;
    uniforms.diffuse.value = new Color(1, 1, 1);
    uniforms.tweakColor.value = new Color(1, 1, 1);

    const material = new THREE.ShaderMaterial({
      fragmentShader: (THREE.ShaderLib as any).odyssey.fragmentShader,
      vertexShader: (THREE.ShaderLib as any).odyssey.vertexShader,
      uniforms,
      side: THREE.DoubleSide,
      lights: false,
      fog: false,
      transparent: false,
    });

    material.defines = material.defines || {};
    material.defines.AURORA = "";
    material.defines.USE_UV = "";
    if(map){
      material.defines.USE_MAP = "";
    }
    material.defines.MAX_ODYSSEY_LIGHTS = "8";
    return material;
  }

  static disposeManagedTextures(managedTextures?: Set<OdysseyTexture>): void {
    if(!managedTextures) return;
    managedTextures.forEach((tex) => tex?.dispose?.());
    managedTextures.clear();
  }

  static resetMaterialTXIState(material: THREE.Material): void {
    if(!(material instanceof THREE.RawShaderMaterial || material instanceof THREE.ShaderMaterial)){
      return;
    }
    TextureAnimationManager.unregisterMaterial(material);

    material.defines = material.defines || {};
    delete material.defines.CYCLE_MAP;
    delete material.defines.CYCLE_BUMP;
    delete material.defines.WATER;
    delete material.defines.USE_DISPLACEMENTMAP;
    delete material.defines.RANDOM;
    delete material.defines.RINGTEXDISTORT;
    delete material.defines.USE_ENVMAP;
    delete material.defines.ENVMAP_TYPE_CUBE;
    delete material.defines.ENVMAP_MODE_REFLECTION;
    delete material.defines.ENVMAP_BLENDING_ADD;
    delete material.defines.ENVMAP_BLENDING_MIX;
    delete material.defines.ENVMAP_BLENDING_LERP;
    delete material.defines.ENV_WORLDPOS;

    if(material.uniforms.envMap){
      material.uniforms.envMap.value = null;
    }
    if(material.uniforms.envMapAlpha){
      material.uniforms.envMapAlpha.value = 1;
    }
    if(material.uniforms.waterAlpha){
      material.uniforms.waterAlpha.value = 1;
    }

    material.blending = THREE.NormalBlending;
    material.transparent = false;
    material.alphaTest = 0;
    material.uniformsNeedUpdate = true;
    material.needsUpdate = true;
  }

  static async applyTXIToMaterial(texture: OdysseyTexture, material: THREE.Material, options: ApplyTXIOptions): Promise<void> {
    if(!texture?.txi) return;
    const registerManagedTexture = (tex?: OdysseyTexture) => {
      if(tex && options.managedTextures){
        options.managedTextures.add(tex);
      }
    };

    // Object-level envmap override (appearance.2da ENVMAP / baseitems partEnvMap) wins over the
    // TXI envmap — RenderEnvironmentMapped checks the gob envmap first.
    const envMapResRef = OdysseyMaterialBuilder.resolveEnvMapResRef(
      (material.userData?.envMapOverride as string) || texture.txi.envMapTexture
    );

    if(!!envMapResRef){
      const envmap: OdysseyTexture = await options.resolveTexture(envMapResRef, options.noCache ?? true);
      if(!!envmap){
        registerManagedTexture(envmap);
        if((envmap as any).header?.isCubemap || (envmap as any).isCubeTexture){
          // CreateCubeTexture — GL_CLAMP_TO_EDGE on S/T/R.
          envmap.wrapS = envmap.wrapT = THREE.ClampToEdgeWrapping;
        }else{
          envmap.wrapS = envmap.wrapT = THREE.RepeatWrapping;
        }

        if(material instanceof THREE.RawShaderMaterial || material instanceof THREE.ShaderMaterial){
          if(material.uniforms.envMap){
            material.uniforms.envMap.value = envmap;
          }
          envmap.updateMatrix();
          if(material.uniforms.map?.value){
            material.uniforms.map.value.updateMatrix();
          }
          material.defines.USE_ENVMAP = "";
          material.defines.ENVMAP_TYPE_CUBE = "";
          material.defines.ENVMAP_MODE_REFLECTION = "";
          // Per-fragment env sampling — same effect master got from #define PHONG
          // (Three envmap chunks set ENV_WORLDPOS for worldpos/envmap varyings).
          material.defines.ENV_WORLDPOS = "";
          // Default TXI envmaps use ADD (master / environmentMapDest!=0 @
          // : glBlendFunc(ONE_MINUS_DST_ALPHA, ONE) → litDiffuse + env*(1-a)).
          // dest==0 LERP replaces albedo with the cubemap and crushes dark maps
          // like CM_Baremetal; ADD keeps armor color and layers sparse highlights.
          material.defines.ENVMAP_BLENDING_ADD = "";
          // Envmapped meshes are lit in RenderFlat — clear IGNORE so the binder
          // packs nearest lights (same pattern as lightmaps in TextureLoader).
          delete material.defines.IGNORE_LIGHTING;
          if(material.uniforms.envMapAlpha){
            // TXI envmapalpha — one-pass writes this to output alpha; multipass
            // does not scale the RGB blend. Kept for alpha / gob scaling callers.
            material.uniforms.envMapAlpha.value = texture.txi.envMapAlpha ?? 1;
          }
          // TPC faces are uploaded in GL order (CreateCubeTexture). Do not apply
          // Three's CubeTextureLoader X-flip (would mirror / look color-inverted).
          if(material.uniforms.flipEnvMap){
            material.uniforms.flipEnvMap.value = 1;
          }
          if(material.uniforms.reflectivity){
            material.uniforms.reflectivity.value = 1;
          }
          material.uniformsNeedUpdate = true;
        }

        material.side = THREE.FrontSide;
        if(texture.txi.waterAlpha == null){
          if(material instanceof THREE.MeshBasicMaterial || material instanceof THREE.MeshPhongMaterial){
            material.combine = THREE.AddOperation;
            material.reflectivity = 1;
          }
        }
        const shaderMaterial = material instanceof THREE.RawShaderMaterial || material instanceof THREE.ShaderMaterial
          ? material
          : undefined;
        const opacity = shaderMaterial?.uniforms.opacity?.value ?? material.opacity;
        if(!texture.txi.decal && opacity >= 1 && !shaderMaterial?.defines?.hasOwnProperty("HOLOGRAM")){
          material.transparent = false;
        }
        material.needsUpdate = true;

        if(shaderMaterial){
          if(shaderMaterial.defines.hasOwnProperty("HOLOGRAM")){
            material.blending = THREE.NormalBlending;
            material.transparent = true;
            shaderMaterial.uniformsNeedUpdate = true;
          }
        }
      }else{
        console.error(`Envmap missing: ${envMapResRef}`);
      }
    }

    if(!!texture.txi.bumpMapTexture){
      const bumpMap: OdysseyTexture = await options.resolveTexture(texture.txi.bumpMapTexture, options.noCache ?? false);
      if(!!bumpMap){
        registerManagedTexture(bumpMap);
        bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
        applyWrapToCycleFrames(bumpMap);

        if(material instanceof THREE.RawShaderMaterial || material instanceof THREE.ShaderMaterial){
          if(bumpMap.txi.procedureType){
            switch(bumpMap.txi.procedureType){
              case TXIPROCEDURETYPE.CYCLE:
                // swaps the bound texture — no CYCLE_BUMP UV offset
                break;
              case TXIPROCEDURETYPE.RANDOM:
                material.defines.RANDOM = "";
                break;
              case TXIPROCEDURETYPE.RINGTEXDISTORT:
                material.defines.RINGTEXDISTORT = "";
                break;
              case TXIPROCEDURETYPE.WATER:
                material.defines.WATER = "";
                break;
            }
          }
        }

        (bumpMap as any).material = material;

        if(bumpMap.bumpMapType === "NORMAL"){
          if(material instanceof THREE.RawShaderMaterial || material instanceof THREE.ShaderMaterial){
            material.uniforms.normalMap.value = bumpMap;
            syncOdysseyMapTransforms(material.uniforms, 'normalMap', bumpMap);
            material.defines.USE_NORMALMAP = "";
            material.uniformsNeedUpdate = true;
            material.defines.TANGENTSPACE_NORMALMAP = "";
            delete material.defines.USE_BUMPMAP;
            delete material.defines.OBJECTSPACE_NORMALMAP;
            if(bumpMap.txi.procedureType === TXIPROCEDURETYPE.CYCLE){
              TextureAnimationManager.register(bumpMap, material, 'normalMap');
            }
          }else if(
            material instanceof THREE.MeshStandardMaterial ||
            material instanceof THREE.MeshPhongMaterial
          ){
            material.normalMap = bumpMap;
            material.normalMapType = THREE.ObjectSpaceNormalMap;
          }
          material.transparent = false;
        }else{
          if(material instanceof THREE.RawShaderMaterial || material instanceof THREE.ShaderMaterial){
            material.uniforms.bumpMap.value = bumpMap;
            syncOdysseyMapTransforms(material.uniforms, 'bumpMap', bumpMap);
            material.defines.USE_BUMPMAP = "";
            // Height bumps must not leave TANGENTSPACE_NORMALMAP — Three's
            // normal_fragment_maps samples normalMap under that define alone.
            delete material.defines.USE_NORMALMAP;
            delete material.defines.TANGENTSPACE_NORMALMAP;
            delete material.defines.OBJECTSPACE_NORMALMAP;
            material.uniformsNeedUpdate = true;
            if(bumpMap.txi.procedureType === TXIPROCEDURETYPE.CYCLE){
              TextureAnimationManager.register(bumpMap, material, 'bumpMap');
            }
            if(material.uniforms?.bumpScale){
              material.uniforms.bumpScale.value = bumpMap.txi.bumpMapScaling;
            }
          }else if(material instanceof THREE.MeshPhongMaterial){
            material.bumpMap = bumpMap;
          }
        }

        if(texture.txi.waterAlpha != null && (material instanceof THREE.RawShaderMaterial || material instanceof THREE.ShaderMaterial)){
          material.defines = material.defines || {};
          material.defines.WATER = "";
          // uses height→normal bump lighting only (ConvertHeightFieldAndLoadNormalMapTexture
          //) — no vertex displacement.
          delete material.defines.USE_DISPLACEMENTMAP;
          material.defines.ENVMAP_BLENDING_MIX = "";
          // Drop the full normal-map path; leave USE_BUMPMAP for height→normal.
          // TANGENTSPACE_NORMALMAP without USE_NORMALMAP leaves normalMap undeclared.
          delete material.defines.USE_NORMALMAP;
          delete material.defines.TANGENTSPACE_NORMALMAP;
          delete material.defines.OBJECTSPACE_NORMALMAP;
          delete material.defines.ENVMAP_BLENDING_ADD;
          delete material.defines.ENVMAP_BLENDING_LERP;

          if(material.uniforms.bumpMap?.value){
            material.uniforms.bumpMap.value.minFilter = THREE.LinearFilter;
            material.uniforms.bumpMap.value.magFilter = THREE.LinearFilter;
            material.uniforms.bumpMap.value.generateMipmaps = false;
          }
          if(material.uniforms.displacementMap){
            material.uniforms.displacementMap.value = null;
          }

          material.uniforms.bumpScale.value = bumpMap.txi.bumpMapScaling * 0.1;
          material.uniforms.reflectivity.value = 1;
          material.transparent = false;
          material.premultipliedAlpha = false;
          material.needsUpdate = true;
          material.blending = THREE.AdditiveBlending;
          material.uniforms.waterAlpha.value = texture.txi.waterAlpha;

          if(bumpMap.txi.procedureType === TXIPROCEDURETYPE.CYCLE){
            TextureAnimationManager.register(bumpMap, material, 'bumpMap');
          }
        }
      }
    }

    if(material instanceof THREE.RawShaderMaterial || material instanceof THREE.ShaderMaterial){
      if(material.uniforms.map?.value){
        material.name = material.uniforms.map.value.name;
        material.defines.USE_MAP = "";
        syncOdysseyMapTransforms(material.uniforms, 'map', material.uniforms.map.value);
        material.uniformsNeedUpdate = true;
        // Recompile so HOLOGRAM / map_pars pick up USE_MAP (needsUpdate may have
        // already been set earlier in TextureLoader before this define existed).
        material.needsUpdate = true;
      }

      if(texture.txi.procedureType){
        switch(texture.txi.procedureType){
          case TXIPROCEDURETYPE.CYCLE:
            // CycleTIDTextureController — swap bound map texture, do not remesh UVs
            TextureAnimationManager.register(texture, material, 'map');
            break;
          case TXIPROCEDURETYPE.RANDOM:
            material.defines.RANDOM = "";
            break;
          case TXIPROCEDURETYPE.RINGTEXDISTORT:
            material.defines.RINGTEXDISTORT = "";
            break;
          case TXIPROCEDURETYPE.WATER:
            // Real water sets WATER via waterAlpha / bump-water path above.
            // Diffuse proceduretype water alone (force-distort FX) must not.
            break;
        }
      }
    }

    // Decals and non-additive water get DoubleSide. Additive proceduretype-water
    // (plc_frcdist01 force cages) must stay FrontSide — DualSide coplanar shells
    // depth-fight with the outer additive layer.
    const additiveBlending = texture.txi.blending === TXIBlending.ADDITIVE;
    if(texture.txi.decal || (texture.txi.procedureType == TXIPROCEDURETYPE.WATER && !additiveBlending)){
      material.side = THREE.DoubleSide;
      material.depthWrite = false;
      material.transparent = true;
      (material as any).defines = (material as any).defines || {};
      (material as any).defines.IGNORE_LIGHTING = "";
    }

    switch(texture.txi.blending){
      case TXIBlending.ADDITIVE:
        // Sabers, force-shield shells, and alpha/transparencyHint FX stay in the
        // transparent list so they draw after opaque body / TXI decals.
        // Other additive FX stay opaque.
        {
          const defines = (material as any).defines;
          const shieldOrSaber = !!(defines && ('SABER' in defines || 'FORCE_SHIELD' in defines));
          const alphaFx = !!(material.userData && material.userData.odysseyAlphaFx);
          material.transparent = shieldOrSaber || alphaFx;
        }
        material.blending = THREE.AdditiveBlending;
        material.depthWrite = false;
        break;
      case TXIBlending.PUNCHTHROUGH:
        material.transparent = false;
        material.blending = THREE.NormalBlending;
        break;
    }

    material.dispatchEvent({
      type: "txi",
      txi: texture.txi,
    });
  }
}
