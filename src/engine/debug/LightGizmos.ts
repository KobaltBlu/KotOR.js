import { Color } from "@math";
import type { Vector3 } from "@math";

/** Bit flags for which shadow light selection pools include a light. */
export const ShadowGizmoRole = {
  Multi: 1,
  StaticMesh: 2,
  Distant: 4,
} as const;

/** What a light gizmo needs from a light. */
export interface GizmoLight {
  worldPosition: Vector3;
  color: { readonly r: number; readonly g: number; readonly b: number };
  isAmbient?: boolean;
  castShadow?: boolean;
  fadeFactor: number;
  shadowFadeFactor: number;
  getRadius(): number;
  getShadowRadius(): number;
}

/** Distance scale where attenuation is about 0.5: d/r = sqrt((1/0.5 - 1) / 4.5). */
const ATTEN_HALF_SCALE = Math.sqrt((1 / 0.5 - 1) / 4.5);
/** Distance scale where attenuation is about 0.25. */
const ATTEN_QUARTER_SCALE = Math.sqrt((1 / 0.25 - 1) / 4.5);
const CIRCLE_SEGMENTS = 48;

const SHADOW_RING_COLOR = new Color(0xffaa33);
const AMBIENT_TINT = new Color(0x66ccff);
const COLOR_MULTI = new Color(0xff8800);
const COLOR_STATIC = new Color(0xff4466);
const COLOR_DISTANT = new Color(0xffdd44);

const OCTA_AXES: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
];

const _color = new Color();
const _shade = new Color();

/**
 * A growable line list (xyz pairs with per-vertex rgb). Lines carry no alpha,
 * so a gizmo's opacity darkens its colour instead.
 */
export class GizmoLines {
  positions = new Float32Array(1024 * 3);
  colors = new Float32Array(1024 * 3);
  count = 0;

  reset(): void {
    this.count = 0;
  }

  /** The used part of the buffers. */
  view(): { positions: Float32Array; colors: Float32Array } {
    return { positions: this.positions.subarray(0, this.count * 3), colors: this.colors.subarray(0, this.count * 3) };
  }

  segment(ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: Color): void {
    this.reserve(2);
    this.vertex(ax, ay, az, color);
    this.vertex(bx, by, bz, color);
  }

  /** A circle around `center` in one axis plane. */
  circle(center: Vector3, radius: number, plane: 'xy' | 'xz' | 'yz', color: Color): void {
    let px = 0, py = 0, pz = 0;
    for (let i = 0; i <= CIRCLE_SEGMENTS; i++) {
      const a = (i / CIRCLE_SEGMENTS) * Math.PI * 2;
      const c = Math.cos(a) * radius, s = Math.sin(a) * radius;
      const x = center.x + (plane === 'yz' ? 0 : c);
      const y = center.y + (plane === 'xy' ? s : plane === 'yz' ? c : 0);
      const z = center.z + (plane === 'xy' ? 0 : s);
      if (i > 0) this.segment(px, py, pz, x, y, z, color);
      px = x; py = y; pz = z;
    }
  }

  /** Three great circles: a sparse sphere outline. */
  sphere(center: Vector3, radius: number, color: Color): void {
    this.circle(center, radius, 'xy', color);
    this.circle(center, radius, 'xz', color);
    this.circle(center, radius, 'yz', color);
  }

  /** An octahedron's edges: the light's centre marker. */
  octahedron(center: Vector3, size: number, color: Color): void {
    for (let i = 0; i < 6; i++) {
      for (let j = i + 1; j < 6; j++) {
        const a = OCTA_AXES[i], b = OCTA_AXES[j];
        if (a[0] === -b[0] && a[1] === -b[1] && a[2] === -b[2]) continue;
        this.segment(
          center.x + a[0] * size, center.y + a[1] * size, center.z + a[2] * size,
          center.x + b[0] * size, center.y + b[1] * size, center.z + b[2] * size,
          color,
        );
      }
    }
  }

  private vertex(x: number, y: number, z: number, color: Color): void {
    const o = this.count * 3;
    this.positions[o] = x; this.positions[o + 1] = y; this.positions[o + 2] = z;
    this.colors[o] = color.r; this.colors[o + 1] = color.g; this.colors[o + 2] = color.b;
    this.count++;
  }

  private reserve(n: number): void {
    const need = (this.count + n) * 3;
    if (need <= this.positions.length) return;
    const size = Math.max(need, this.positions.length * 2);
    const positions = new Float32Array(size), colors = new Float32Array(size);
    positions.set(this.positions); colors.set(this.colors);
    this.positions = positions; this.colors = colors;
  }
}

/**
 * A gizmo colour at full brightness, dimmed a little by `opacity`. Lines
 * have no alpha and dim light colours read as black against the scene, so
 * the colour is normalised and opacity only shades it down to half.
 */
function shade(color: Color, opacity: number): Color {
  const peak = Math.max(color.r, color.g, color.b);
  _shade.copy(color);
  if (peak > 0) _shade.multiplyScalar(1 / peak);
  else _shade.setRGB(1, 1, 1);
  return _shade.multiplyScalar(0.5 + 0.5 * Math.min(1, Math.max(0, opacity)));
}

/**
 * A point light's gizmo: its radius as a sphere outline, rings where its
 * falloff reaches half and a quarter, its shadow radius, and a centre marker.
 * Lights in the bound (faded-in) set draw brighter.
 */
export function addLightGizmo(lines: GizmoLines, light: GizmoLight, bound: boolean): void {
  const p = light.worldPosition;
  _color.copy(light.color);
  if (light.isAmbient) _color.lerp(AMBIENT_TINT, 0.35);
  const fade = Math.min(1, Math.max(0, light.fadeFactor));

  const radius = Math.max(0, light.getRadius());
  if (radius > 0) {
    const shell = (bound ? 0.28 : 0.12) * Math.max(0.15, fade);
    lines.sphere(p, radius, shade(_color, (bound ? 0.5 : 0.22) * Math.max(0.2, fade)));
    lines.circle(p, radius * ATTEN_HALF_SCALE, 'xy', shade(_color, shell));
    lines.circle(p, radius * ATTEN_QUARTER_SCALE, 'xy', shade(_color, shell * 0.7));
  }
  const shadowRadius = light.castShadow ? Math.max(0, light.getShadowRadius()) : 0;
  if (shadowRadius > 0) {
    lines.circle(p, shadowRadius, 'xy', shade(SHADOW_RING_COLOR, (bound ? 0.45 : 0.22) * Math.max(0.2, fade)));
  }
  lines.octahedron(p, bound ? 0.12 : 0.08, shade(_color, Math.max(0.4, fade) * (bound ? 0.95 : 0.5)));
}

/** The colour for a set of shadow pool roles; several roles average their colours. */
export function shadowRoleColor(roles: number, out: Color): Color {
  out.setRGB(0, 0, 0);
  let n = 0;
  if (roles & ShadowGizmoRole.Multi) { out.add(COLOR_MULTI); n++; }
  if (roles & ShadowGizmoRole.StaticMesh) { out.add(COLOR_STATIC); n++; }
  if (roles & ShadowGizmoRole.Distant) { out.add(COLOR_DISTANT); n++; }
  return n ? out.multiplyScalar(1 / n) : out.copy(COLOR_MULTI);
}

/** A shadow-casting light's gizmo: its shadow radius, an aim line to the focus, and a centre marker. */
export function addShadowLightGizmo(lines: GizmoLines, light: GizmoLight, roles: number, focus: Vector3): void {
  const p = light.worldPosition;
  shadowRoleColor(roles, _color);
  const boost = 0.25 + 0.75 * Math.min(1, Math.max(0, light.shadowFadeFactor));
  const radius = Math.max(0, light.getShadowRadius());
  if (radius > 0) lines.sphere(p, radius, shade(_color, 0.22 * boost));
  lines.segment(p.x, p.y, p.z, focus.x, focus.y, focus.z, shade(_color, 0.3 * boost));
  lines.octahedron(p, 0.1 + 0.08 * Math.min(1, Math.max(0, light.shadowFadeFactor)), shade(_color, 0.55 * boost));
}
