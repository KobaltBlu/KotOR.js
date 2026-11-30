/**
 * Catmull-Rom spline through 3D points (centripetal, chordal or uniform).
 * API-compatible with three.js `CatmullRomCurve3` for `getPoint` / `getPoints`.
 *
 * Portions adapted from three.js (MIT License, Copyright 2010-2025 three.js authors).
 */
import { Vector3 } from './Vector3';

export type CatmullRomCurveType = 'centripetal' | 'chordal' | 'catmullrom';

/** One cubic segment, reused per axis. */
class CubicPoly {
  private c0 = 0;
  private c1 = 0;
  private c2 = 0;
  private c3 = 0;

  private init(x0: number, x1: number, t0: number, t1: number): void {
    this.c0 = x0;
    this.c1 = t0;
    this.c2 = -3 * x0 + 3 * x1 - 2 * t0 - t1;
    this.c3 = 2 * x0 - 2 * x1 + t0 + t1;
  }

  initCatmullRom(x0: number, x1: number, x2: number, x3: number, tension: number): void {
    this.init(x1, x2, tension * (x2 - x0), tension * (x3 - x1));
  }

  initNonuniformCatmullRom(x0: number, x1: number, x2: number, x3: number, dt0: number, dt1: number, dt2: number): void {
    // tangents for parametrization in [t1, t2], then rescaled to [0, 1]
    let t1 = (x1 - x0) / dt0 - (x2 - x0) / (dt0 + dt1) + (x2 - x1) / dt1;
    let t2 = (x2 - x1) / dt1 - (x3 - x1) / (dt1 + dt2) + (x3 - x2) / dt2;
    t1 *= dt1;
    t2 *= dt1;
    this.init(x1, x2, t1, t2);
  }

  calc(t: number): number {
    const t2 = t * t;
    const t3 = t2 * t;
    return this.c0 + this.c1 * t + this.c2 * t2 + this.c3 * t3;
  }
}

const _tmp = new Vector3();
const _tmp2 = new Vector3();
const _px = new CubicPoly();
const _py = new CubicPoly();
const _pz = new CubicPoly();

export class CatmullRomCurve3 {
  readonly isCatmullRomCurve3 = true;
  readonly type = 'CatmullRomCurve3';

  constructor(
    public points: Vector3[] = [],
    public closed = false,
    public curveType: CatmullRomCurveType = 'centripetal',
    public tension = 0.5,
  ){}

  /** Point at `t` in [0, 1] along the spline (parameter space, not arc length). */
  getPoint(t: number, optionalTarget: Vector3 = new Vector3()): Vector3 {
    const point = optionalTarget;
    const points = this.points;
    const l = points.length;

    const p = (l - (this.closed ? 0 : 1)) * t;
    let intPoint = Math.floor(p);
    let weight = p - intPoint;

    if(this.closed){
      intPoint += intPoint > 0 ? 0 : (Math.floor(Math.abs(intPoint) / l) + 1) * l;
    }else if(weight === 0 && intPoint === l - 1){
      intPoint = l - 2;
      weight = 1;
    }

    let p0: Vector3;
    let p3: Vector3;
    if(this.closed || intPoint > 0){
      p0 = points[(intPoint - 1) % l];
    }else{
      // extrapolate first point
      _tmp2.subVectors(points[0], points[1]).add(points[0]);
      p0 = _tmp2;
    }

    const p1 = points[intPoint % l];
    const p2 = points[(intPoint + 1) % l];

    if(this.closed || intPoint + 2 < l){
      p3 = points[(intPoint + 2) % l];
    }else{
      // extrapolate last point
      _tmp.subVectors(points[l - 1], points[l - 2]).add(points[l - 1]);
      p3 = _tmp;
    }

    if(this.curveType === 'centripetal' || this.curveType === 'chordal'){
      const pow = this.curveType === 'chordal' ? 0.5 : 0.25;
      let dt0 = Math.pow(p0.distanceToSquared(p1), pow);
      let dt1 = Math.pow(p1.distanceToSquared(p2), pow);
      let dt2 = Math.pow(p2.distanceToSquared(p3), pow);

      // safety check for repeated points
      if(dt1 < 1e-4) dt1 = 1.0;
      if(dt0 < 1e-4) dt0 = dt1;
      if(dt2 < 1e-4) dt2 = dt1;

      _px.initNonuniformCatmullRom(p0.x, p1.x, p2.x, p3.x, dt0, dt1, dt2);
      _py.initNonuniformCatmullRom(p0.y, p1.y, p2.y, p3.y, dt0, dt1, dt2);
      _pz.initNonuniformCatmullRom(p0.z, p1.z, p2.z, p3.z, dt0, dt1, dt2);
    }else if(this.curveType === 'catmullrom'){
      _px.initCatmullRom(p0.x, p1.x, p2.x, p3.x, this.tension);
      _py.initCatmullRom(p0.y, p1.y, p2.y, p3.y, this.tension);
      _pz.initCatmullRom(p0.z, p1.z, p2.z, p3.z, this.tension);
    }

    return point.set(_px.calc(weight), _py.calc(weight), _pz.calc(weight));
  }

  /** `divisions + 1` points at evenly spaced parameter values. */
  getPoints(divisions = 5): Vector3[] {
    const points: Vector3[] = [];
    for(let d = 0; d <= divisions; d++){
      points.push(this.getPoint(d / divisions));
    }
    return points;
  }
}
