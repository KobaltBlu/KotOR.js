import common from './chunks/common.wgsl';
import objects from './chunks/objects.wgsl';
import lights from './chunks/lights.wgsl';
import shadows from './chunks/shadows.wgsl';
import fog from './chunks/fog.wgsl';
import motionChunk from './chunks/motion.wgsl';
import motion from './motion.wgsl';
import shadow from './shadow.wgsl';
import pick from './pick.wgsl';
import reflectionFill from './reflectionFill.wgsl';
import unlit from './unlit.wgsl';
import basic from './basic.wgsl';
import present from './present.wgsl';
import distortion from './distortion.wgsl';
import cull from './cull.wgsl';
import mipmap from './mipmap.wgsl';
import skin from './skin.wgsl';
import dangly from './dangly.wgsl';
import volumetricFog from './volumetricFog.wgsl';
import depthResolve from './depthResolve.wgsl';
import outline from './outline.wgsl';
import outlineMask from './outlineMask.wgsl';
import { ShaderComposer } from './ShaderComposer';

export * from './ShaderComposer';

/** Chunks every renderer shader can #include. */
export const shaderChunks = { common, objects, lights, shadows, fog, motion: motionChunk } as const;

export const shaderSources = { unlit, basic, present, distortion, cull, mipmap, skin, dangly, shadow, pick, reflectionFill, volumetricFog, depthResolve, outline, outlineMask, motion } as const;

/** A composer preloaded with the built-in chunks. */
export function createShaderComposer(): ShaderComposer {
  return new ShaderComposer(shaderChunks);
}
