import { Euler, Matrix3, Matrix4, Quaternion, Vector3 } from '@math';
import { Node } from '@gpu/scene/Node';

const composed = (n: Node) => Array.from(new Matrix4().compose(n.position, n.quaternion, n.scale).elements);

describe('writes to a node transform', () => {
  const v = () => new Vector3(Math.random() * 4 - 2, Math.random() * 4 - 2, Math.random() * 4 - 2);
  const q = () => new Quaternion().random();
  const m4 = () => new Matrix4().compose(v(), q(), new Vector3(1, 2, 3));
  const attribute = { getX: () => Math.random(), getY: () => Math.random(), getZ: () => Math.random(), getW: () => Math.random() } as any;
  const camera = { matrixWorld: m4(), matrixWorldInverse: m4(), projectionMatrix: m4(), projectionMatrixInverse: m4() } as any;

  const vectorWrites: Record<string, (p: Vector3) => unknown> = {
    x: (p) => { p.x += 1; }, y: (p) => { p.y = 7; }, z: (p) => { p.z *= 3; },
    set: (p) => p.set(4, 5, 6), setScalar: (p) => p.setScalar(9), setX: (p) => p.setX(8), setY: (p) => p.setY(8), setZ: (p) => p.setZ(8),
    setComponent: (p) => p.setComponent(1, 8), copy: (p) => p.copy(v()), add: (p) => p.add(v()), addScalar: (p) => p.addScalar(1),
    addVectors: (p) => p.addVectors(v(), v()), addScaledVector: (p) => p.addScaledVector(v(), 2), sub: (p) => p.sub(v()), subScalar: (p) => p.subScalar(1),
    subVectors: (p) => p.subVectors(v(), v()), multiply: (p) => p.multiply(v()), multiplyScalar: (p) => p.multiplyScalar(2), multiplyVectors: (p) => p.multiplyVectors(v(), v()),
    applyEuler: (p) => p.applyEuler(new Euler(1, 2, 3)), applyAxisAngle: (p) => p.applyAxisAngle(new Vector3(0, 0, 1), 1),
    applyMatrix3: (p) => p.applyMatrix3(new Matrix3().setFromMatrix4(m4())), applyMatrix4: (p) => p.applyMatrix4(m4()), applyQuaternion: (p) => p.applyQuaternion(q()),
    project: (p) => p.project(camera), unproject: (p) => p.unproject(camera), transformDirection: (p) => p.transformDirection(m4()),
    divide: (p) => p.divide(new Vector3(2, 3, 4)), divideScalar: (p) => p.divideScalar(2), min: (p) => p.min(new Vector3(-9, -9, -9)), max: (p) => p.max(new Vector3(9, 9, 9)),
    clampScalar: (p) => p.clampScalar(20, 30), clampLength: (p) => p.clampLength(20, 30), floor: (p) => p.floor(), negate: (p) => p.negate(), normalize: (p) => p.normalize(),
    setLength: (p) => p.setLength(5), lerp: (p) => p.lerp(v(), 0.5), lerpVectors: (p) => p.lerpVectors(v(), v(), 0.5), cross: (p) => p.cross(v()), crossVectors: (p) => p.crossVectors(v(), v()),
    setFromMatrixPosition: (p) => p.setFromMatrixPosition(m4()), setFromMatrixScale: (p) => p.setFromMatrixScale(new Matrix4().makeScale(4, 5, 6)), fromArray: (p) => p.fromArray([3, 1, 2]),
    fromBufferAttribute: (p) => p.fromBufferAttribute(attribute, 0), random: (p) => p.random(), randomDirection: (p) => p.randomDirection(),
  };
  const turnWrites: Record<string, (n: Node) => unknown> = {
    'quaternion.x': (n) => { n.quaternion.x += 0.1; }, 'quaternion.w': (n) => { n.quaternion.w = 0.3; },
    set: (n) => n.quaternion.set(0, 0, 1, 0), copy: (n) => n.quaternion.copy(q()), setFromEuler: (n) => n.quaternion.setFromEuler(new Euler(1, 2, 3)),
    setFromAxisAngle: (n) => n.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), 1), setFromRotationMatrix: (n) => n.quaternion.setFromRotationMatrix(new Matrix4().makeRotationFromQuaternion(q())),
    setFromUnitVectors: (n) => n.quaternion.setFromUnitVectors(new Vector3(1, 0, 0), v().normalize()), invert: (n) => n.quaternion.invert(), conjugate: (n) => n.quaternion.conjugate(),
    identity: (n) => n.quaternion.identity(), multiply: (n) => n.quaternion.multiply(q()), premultiply: (n) => n.quaternion.premultiply(q()),
    slerp: (n) => n.quaternion.slerp(q(), 0.5), rotateTowards: (n) => n.quaternion.rotateTowards(q(), 0.2), random: (n) => n.quaternion.random(),
    fromArray: (n) => n.quaternion.fromArray([0, 1, 0, 0]), fromBufferAttribute: (n) => n.quaternion.fromBufferAttribute(attribute, 0),
    'rotation.x': (n) => { n.rotation.x += 0.4; }, 'rotation.set': (n) => n.rotation.set(1, 2, 3), 'rotation.copy': (n) => n.rotation.copy(new Euler(3, 2, 1)),
    'rotation.order': (n) => { n.rotation.set(1, 2, 3); n.updateMatrixWorld(); n.rotation.order = 'ZYX'; },
    'rotation.setFromVector3': (n) => n.rotation.setFromVector3(v()), 'rotation.reorder': (n) => { n.rotation.reorder('YXZ'); n.rotation.z += 1; },
  };

  const node = () => {
    const n = new Node();
    n.position.set(1.5, 2.5, -3.5); n.scale.set(1.25, 2.25, 0.75); n.quaternion.copy(q());
    n.updateMatrixWorld();
    expect(n.transformTouched).toBe(false);
    return n;
  };
  const follows = (n: Node) => {
    expect(n.transformTouched).toBe(true);
    n.updateMatrixWorld();
    expect(Array.from(n.matrix.elements)).toEqual(composed(n));
    expect(Array.from(n.matrixWorld.elements)).toEqual(composed(n));
  };

  it.each(Object.keys(vectorWrites))('position and scale: %s', (name) => {
    for (const part of ['position', 'scale'] as const) { const n = node(); vectorWrites[name](n[part]); follows(n); }
  });
  it.each(Object.keys(turnWrites))('rotation: %s', (name) => { const n = node(); turnWrites[name](n); follows(n); });

  it('covers every Vector3 method that changes the vector', () => {
    // Each method is called on a plain vector; one that changes it must be listed above.
    const args: unknown[][] = [[], [v(), v(), 0.5], [2, 3, 4], [m4()], [q()], [v(), 2]];
    const missed = Object.getOwnPropertyNames(Vector3.prototype).filter((name) => {
      if (name === 'constructor' || name in vectorWrites || typeof (Vector3.prototype as any)[name] !== 'function') return false;
      return args.some((a) => {
        const p: any = new Vector3(1.5, 2.5, -3.5);
        try { p[name](...a); } catch { /* wrong kind of argument */ }
        return p.x !== 1.5 || p.y !== 2.5 || p.z !== -3.5;
      });
    });
    // These write through the same x, y and z accessors as the rest.
    const throughAccessors = ['applyNormalMatrix', 'clamp', 'ceil', 'round', 'roundToZero', 'projectOnVector', 'projectOnPlane', 'reflect',
      'setFromSpherical', 'setFromSphericalCoords', 'setFromCylindrical', 'setFromCylindricalCoords', 'setFromMatrixColumn', 'setFromMatrix3Column', 'setFromEuler', 'setFromColor'];
    expect(missed.filter((name) => !throughAccessors.includes(name))).toEqual([]);
  });

  it('a rewrite of the same values composes nothing', () => {
    const n = node(), version = n.worldVersion, turn = n.quaternion.clone();
    n.position.set(1.5, 2.5, -3.5); n.position.copy(n.position.clone());
    expect(n.transformTouched).toBe(false);
    n.quaternion.copy(turn);
    n.position.x = 9; n.position.x = 1.5;
    expect(n.transformTouched).toBe(true);
    n.updateMatrixWorld();
    expect(n.worldVersion).toBe(version);
    expect(n.transformTouched).toBe(false);
  });

  it('a node that stopped updating itself catches up when it starts again', () => {
    const n = node();
    n.matrixAutoUpdate = false;
    n.position.x = 40;
    n.updateMatrixWorld();
    expect(n.matrixWorld.elements[12]).toBe(1.5);
    n.matrixAutoUpdate = true;
    n.updateMatrixWorld();
    expect(n.matrixWorld.elements[12]).toBe(40);
  });

  it('is a Vector3 whose copies belong to no node', () => {
    const n = node(), copy = n.position.clone();
    expect(n.position).toBeInstanceOf(Vector3);
    expect(n.position.isVector3).toBe(true);
    copy.x = 99;
    expect(n.transformTouched).toBe(false);
    expect(Object.keys(copy)).toEqual(['x', 'y', 'z']);
    expect([...n.position]).toEqual([1.5, 2.5, -3.5]);
    expect(JSON.stringify(n.position)).toBe('{"x":1.5,"y":2.5,"z":-3.5}');
  });
});
