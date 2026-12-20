import { Ray, Vector3 } from "@math";
import { floorPolygonTriangles, rayHitFloorPolygon } from "@engine/module/trigger-pick";

// A 4 m mine square on the floor at z = 0, centred on (54, 57).
const mine = [
  new Vector3(52, 55, 0),
  new Vector3(56, 55, 0),
  new Vector3(56, 59, 0),
  new Vector3(52, 59, 0),
];
const tris = floorPolygonTriangles(mine);

const rayFrom = (o: Vector3, to: Vector3) => new Ray(o.clone(), to.clone().sub(o).normalize());

describe('trigger floor-polygon pick', () => {
  it('hits the polygon where a ray reaches the floor inside it', () => {
    const ray = rayFrom(new Vector3(50, 58, 3), new Vector3(54, 57, 0));
    const hit = rayHitFloorPolygon(ray, mine, tris, new Vector3());
    expect(hit).not.toBeNull();
    expect(hit!.x).toBeCloseTo(54);
    expect(hit!.y).toBeCloseTo(57);
    expect(hit!.z).toBeCloseTo(0);
  });

  it('lets a ray aimed over the mine at a far creature pass', () => {
    // Camera behind the player, aiming at a creature's chest 25 m away; the ray
    // crosses the mine's footprint well above the floor.
    const ray = rayFrom(new Vector3(49, 59, 3), new Vector3(78, 48.7, 1.5));
    expect(rayHitFloorPolygon(ray, mine, tris, new Vector3())).toBeNull();
  });

  it('misses a ray that reaches the floor outside the polygon', () => {
    const ray = rayFrom(new Vector3(50, 50, 3), new Vector3(58, 50, 0));
    expect(rayHitFloorPolygon(ray, mine, tris, new Vector3())).toBeNull();
  });

  it('covers concave polygons without filling the notch', () => {
    // An L shape: the notch at the top right is not part of the trigger.
    const l = [
      new Vector3(0, 0, 0), new Vector3(4, 0, 0), new Vector3(4, 2, 0),
      new Vector3(2, 2, 0), new Vector3(2, 4, 0), new Vector3(0, 4, 0),
    ];
    const lt = floorPolygonTriangles(l);
    const down = (x: number, y: number) => new Ray(new Vector3(x, y, 5), new Vector3(0, 0, -1));
    expect(rayHitFloorPolygon(down(1, 3), l, lt, new Vector3())).not.toBeNull();
    expect(rayHitFloorPolygon(down(3, 1), l, lt, new Vector3())).not.toBeNull();
    expect(rayHitFloorPolygon(down(3, 3), l, lt, new Vector3())).toBeNull();
  });

  it('has no triangles for fewer than three vertices', () => {
    expect(floorPolygonTriangles(mine.slice(0, 2))).toEqual([]);
  });
});
