/**
 * Type guards that check the `isX` brand flags instead of `instanceof`, so
 * they accept equivalent objects from any library (three.js objects carry the
 * same flags). Use these instead of `instanceof` for math types.
 */
import type { Box3 } from './Box3';
import type { Color } from './Color';
import type { Matrix3 } from './Matrix3';
import type { Matrix4 } from './Matrix4';
import type { Quaternion } from './Quaternion';
import type { Vector2 } from './Vector2';
import type { Vector3 } from './Vector3';
import type { Vector4 } from './Vector4';

export function isVector2(v: unknown): v is Vector2 {
  return !!v && (v as Vector2).isVector2 === true;
}

export function isVector3(v: unknown): v is Vector3 {
  return !!v && (v as Vector3).isVector3 === true;
}

export function isVector4(v: unknown): v is Vector4 {
  return !!v && (v as Vector4).isVector4 === true;
}

export function isQuaternion(v: unknown): v is Quaternion {
  return !!v && (v as Quaternion).isQuaternion === true;
}

export function isMatrix3(v: unknown): v is Matrix3 {
  return !!v && (v as Matrix3).isMatrix3 === true;
}

export function isMatrix4(v: unknown): v is Matrix4 {
  return !!v && (v as any).isMatrix4 === true;
}

export function isBox3(v: unknown): v is Box3 {
  return !!v && (v as Box3).isBox3 === true;
}

export function isColor(v: unknown): v is Color {
  return !!v && (v as Color).isColor === true;
}
