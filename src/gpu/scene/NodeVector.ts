import { Vector3, type Vector3Like } from '@math';

/** What a {@link NodeVector} tells when a component changes. */
export interface NodeVectorOwner { touchTransform(): void }

/**
 * A node's position or scale: a Vector3 that marks its node when a component
 * is written with a new value, however it is written (`x += 1`, `copy`,
 * `lerp`, …). Nodes whose mark is clear need no check of their matrix.
 *
 * It is given Vector3's methods below rather than extending it: Vector3's
 * constructor would write the components before the owner is known, and its
 * fields would hide these accessors.
 */
class NodeVectorImpl {
  _x: number;
  _y: number;
  _z: number;
  private readonly _owner: NodeVectorOwner;

  constructor(owner: NodeVectorOwner, x: number, y: number, z: number) {
    this._x = x;
    this._y = y;
    this._z = z;
    this._owner = owner;
  }

  get x(): number { return this._x; }
  set x(value: number) { if (value !== this._x) { this._x = value; this._owner.touchTransform(); } }
  get y(): number { return this._y; }
  set y(value: number) { if (value !== this._y) { this._y = value; this._owner.touchTransform(); } }
  get z(): number { return this._z; }
  set z(value: number) { if (value !== this._z) { this._z = value; this._owner.touchTransform(); } }

  // What posing writes bones with, every frame: once through the fields and
  // one mark, not an accessor per component.

  set(x: number, y: number, z: number = this._z): this {
    if (x !== this._x || y !== this._y || z !== this._z) {
      this._x = x;
      this._y = y;
      this._z = z;
      this._owner.touchTransform();
    }
    return this;
  }

  setScalar(value: number): this { return this.set(value, value, value); }

  copy(v: Vector3Like): this { return this.set(v.x, v.y, v.z); }

  add(v: Vector3Like): this { return this.set(this._x + v.x, this._y + v.y, this._z + v.z); }

  lerp(v: Vector3Like, alpha: number): this {
    const x = this._x, y = this._y, z = this._z;
    return this.set(x + (v.x - x) * alpha, y + (v.y - y) * alpha, z + (v.z - z) * alpha);
  }

  /** A plain vector: a copy belongs to no node. */
  clone(): Vector3 { return new Vector3(this._x, this._y, this._z); }

  toJSON(): { x: number; y: number; z: number } { return { x: this._x, y: this._y, z: this._z }; }
}
Object.setPrototypeOf(NodeVectorImpl.prototype, Vector3.prototype);

/** The components are also readable as fields, for the matrix code that reads every node's. */
export type NodeVector = Vector3 & { readonly _x: number; readonly _y: number; readonly _z: number };
export const NodeVector = NodeVectorImpl as unknown as new (owner: NodeVectorOwner, x: number, y: number, z: number) => NodeVector;
