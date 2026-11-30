/**
 * @jest-environment node
 *
 * Light gizmos are plain line lists: a light's radius sphere and falloff rings,
 * a centre marker, and for shadow casters an aim line to the focus.
 */
import { describe, expect, it } from "@jest/globals";
import { Color, Vector3 } from "@math";
import { GizmoLines, ShadowGizmoRole, addLightGizmo, addShadowLightGizmo, shadowRoleColor, type GizmoLight } from "@engine/debug/LightGizmos";

function light(radius: number, extra: Partial<GizmoLight> = {}): GizmoLight {
  return {
    worldPosition: new Vector3(1, 2, 3),
    color: new Color(1, 0.5, 0),
    fadeFactor: 1,
    shadowFadeFactor: 1,
    getRadius: () => radius,
    getShadowRadius: () => 4,
    ...extra,
  };
}

/** Segments in a 48-segment circle, and the octahedron's 12 edges. */
const CIRCLE = 48, OCTA = 12;

describe("light gizmos", () => {
  it("draws a radius sphere, two falloff rings and a centre marker", () => {
    const lines = new GizmoLines();
    addLightGizmo(lines, light(5), true);
    expect(lines.count / 2).toBe(CIRCLE * 5 + OCTA);
    // Every point of the outer sphere lies on the radius.
    const { positions } = lines.view();
    const d = Math.hypot(positions[0] - 1, positions[1] - 2, positions[2] - 3);
    expect(d).toBeCloseTo(5);
  });

  it("adds a shadow ring for shadow casters and only the marker without a radius", () => {
    const lines = new GizmoLines();
    addLightGizmo(lines, light(0, { castShadow: true }), false);
    expect(lines.count / 2).toBe(CIRCLE + OCTA);
  });

  it("dims lights outside the bound set", () => {
    const bound = new GizmoLines(), unbound = new GizmoLines();
    addLightGizmo(bound, light(5), true);
    addLightGizmo(unbound, light(5), false);
    expect(unbound.view().colors[0]).toBeLessThan(bound.view().colors[0]);
  });

  it("shadow gizmos aim at the focus in their role colour", () => {
    const lines = new GizmoLines();
    addShadowLightGizmo(lines, light(5), ShadowGizmoRole.Distant, new Vector3(9, 9, 9));
    expect(lines.count / 2).toBe(CIRCLE * 3 + 1 + OCTA);
    const aim = CIRCLE * 3 * 2 * 3;
    expect(Array.from(lines.view().positions.slice(aim, aim + 6))).toEqual([1, 2, 3, 9, 9, 9]);
    const mixed = shadowRoleColor(ShadowGizmoRole.Multi | ShadowGizmoRole.StaticMesh, new Color());
    expect(mixed.r).toBeCloseTo(1);
  });

  it("grows past its first buffer", () => {
    const lines = new GizmoLines();
    for (let i = 0; i < 20; i++) addLightGizmo(lines, light(5), true);
    expect(lines.count).toBe(20 * (CIRCLE * 5 + OCTA) * 2);
  });
});
