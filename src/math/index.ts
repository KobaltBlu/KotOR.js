/**
 * @math — renderer-independent math library.
 *
 * API-compatible with the three.js math classes so engine code can move off
 * `three` by changing imports only. Nothing in this layer may import a
 * renderer (three.js or WebGPU); it is shared by @core, @engine and @gpu.
 */
export * from './types';
export * from './MathUtils';
export { Vector2, type Vector2Tuple } from './Vector2';
export { Vector3, type Vector3Tuple } from './Vector3';
export { Vector4, type Vector4Tuple } from './Vector4';
export { Quaternion, type QuaternionTuple } from './Quaternion';
export { Euler, type EulerOrder, type EulerTuple } from './Euler';
export { Matrix3, type Matrix3Tuple } from './Matrix3';
export { Matrix4, type Matrix4Tuple } from './Matrix4';
export { Box2 } from './Box2';
export { Box3, type BoundableObject } from './Box3';
export { Sphere } from './Sphere';
export { Plane } from './Plane';
export { Frustum, type FrustumCullable } from './Frustum';
export { Ray } from './Ray';
export { Line3 } from './Line3';
export { Triangle } from './Triangle';
export { Spherical } from './Spherical';
export { CatmullRomCurve3, type CatmullRomCurveType } from './CatmullRomCurve3';
export { QuadraticBezierCurve3 } from './QuadraticBezierCurve3';
export { Timer } from './Timer';
export { Color, type ColorRepresentation, type HSL, type RGB } from './Color';
export {
  ColorManagement, NoColorSpace, SRGBColorSpace, LinearSRGBColorSpace,
  SRGBToLinear, LinearToSRGB, type ColorSpace,
} from './ColorManagement';
export { Layers } from './Layers';
export {
  Raycaster, type Intersection, type Raycastable, type RaycasterParameters,
} from './Raycaster';
export {
  isVector2, isVector3, isVector4, isQuaternion, isMatrix3, isMatrix4, isBox3, isColor,
} from './guards';
export { ShapeUtils } from './ShapeUtils';
