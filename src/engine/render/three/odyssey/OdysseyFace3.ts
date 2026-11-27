import * as THREE from "three";
import { Box3, Color, Triangle, Vector3 } from "@math";
import type { OdysseyWalkMesh } from "@engine/odyssey/OdysseyWalkMesh";
import type { SurfaceMaterial } from "@engine/movement/SurfaceMaterial";
import { IAdjacentWalkableFaces } from "@engine/interface/odyssey/IAdjacentWalkableFaces";

/**
 * OdysseyFace3 class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file OdysseyFace3.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class OdysseyFace3 {
	walkIndex:number = 0;
	coeff: number = 0;
	walkmesh: OdysseyWalkMesh;
	surfacemat: SurfaceMaterial;

	adjacent: number[] = [];
	adjacentDiff: number[] = [];

	blocksLineOfSight: boolean = false;
	walkCheck: boolean = false;
	walk: boolean = false;

	triangle: Triangle;

	adjacentWalkableFaces: IAdjacentWalkableFaces = {
		a: undefined,
		b: undefined,
		c: undefined,
	};
	
  distance: number;

	/**
	 * Vertex A index.
	 */
	a: number;

	/**
	 * Vertex B index.
	 */
	b: number;

	/**
	 * Vertex C index.
	 */
	c: number;

	/**
	 * Face normal.
	 * @default new THREE.Vector3
	 */
	normal: Vector3 = new Vector3();

	/**
	 * Array of 3 vertex normals.
	 * @default 
	 */
	vertexNormals: Vector3[];

	/**
	 * Face centroid
	 * @default 
	 */
	centroid: Vector3 = new Vector3();

	/**
	 * Face color.
	 * @default new Color
	 */
	color: Color = new Color();

	/**
	 * Array of 3 vertex colors.
	 * @default 
	 */
	vertexColors: Color[];

	/**
	 * Material index (points to {@link Mesh.material}).
	 * @default 0
	 */
	materialIndex: number;

	/** MDL face smoothing group (optional; present when model header requests smoothing groups). */
	smoothingGroup?: number;

	perimeter = {
		a: false, b: false, c: false
	};

	/** Cached local-space AABB of the three verts (filled on first overlap query). */
	aabb?: Box3;

	/**
	 * @param a Vertex A index.
	 * @param b Vertex B index.
	 * @param c Vertex C index.
	 * @param normal Face normal or array of vertex normals.
	 * @param color Face color or array of vertex colors.
	 * @param materialIndex Material index.
	 */
	constructor(
		a: number,
		b: number,
		c: number,
		normal?: Vector3,
		color?: Color,
		materialIndex?: number
	);

	constructor(
		a: number,
		b: number,
		c: number,
		normal?: Vector3,
		vertexColors?: Color[],
		materialIndex?: number
	);

	constructor(
		a: number,
		b: number,
		c: number,
		vertexNormals?: Vector3[],
		color?: Color,
		materialIndex?: number
	);

	constructor(
		a: number,
		b: number,
		c: number,
		vertexNormals?: Vector3|Vector3[],
		vertexColors?: Color|Color[],
		materialIndex?: number
	){
		this.a = a;
		this.b = b;
		this.c = c;
		this.materialIndex = materialIndex;
		if(Array.isArray(vertexNormals)){
			this.vertexNormals = vertexNormals;
		}else{
			this.normal = vertexNormals || new Vector3();
		}

		if(Array.isArray(vertexColors)){
			this.vertexColors = vertexColors;
		}else{
			this.color = vertexColors || new Color();
		}
  }

	pointInFace2d(pt: Vector3){
    let v1 = this.walkmesh.vertices[this.a];
    let v2 = this.walkmesh.vertices[this.b];
    let v3 = this.walkmesh.vertices[this.c];

    let d1 = this.sign(pt, v1, v2);
    let d2 = this.sign(pt, v2, v3);
    let d3 = this.sign(pt, v3, v1);

    let has_neg = (d1 < 0) || (d2 < 0) || (d3 < 0);
    let has_pos = (d1 > 0) || (d2 > 0) || (d3 > 0);

    return !(has_neg && has_pos);
  }

	#tmpEdge = new Vector3();
	#tmpPointToStart = new Vector3();
	#tmpPointToEnd = new Vector3();

	pointIsOnEdge(point: Vector3, side: 'a'|'b'|'c') {
		const edgeStart = side == 'a' ? this.walkmesh.vertices[this.a] : 
			side == 'b' ? this.walkmesh.vertices[this.b] : this.walkmesh.vertices[this.c];
		const edgeEnd = side == 'a' ? this.walkmesh.vertices[this.b] : 
			side == 'b' ? this.walkmesh.vertices[this.c] : this.walkmesh.vertices[this.a];

    this.#tmpEdge.set(0, 0, 0).subVectors(edgeEnd, edgeStart);
    this.#tmpPointToStart.set(0, 0, 0).subVectors(point, edgeStart);
    this.#tmpPointToEnd.set(0, 0, 0).subVectors(point, edgeEnd);

    // Check if the point lies on the edge segment
    return (
			this.#tmpPointToStart.cross(this.#tmpEdge).length() < 1e-6 && // Point is collinear
			this.#tmpPointToStart.dot(this.#tmpEdge) >= 0 && // Point is not before edgeStart
			this.#tmpPointToEnd.dot(this.#tmpEdge) <= 0 // Point is not after edgeEnd
    );
	}

  sign(p1: any, p2: any, p3: any){
    return (p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y);
  }

	clone(): this {
    return this;
  };

	copy( source: OdysseyFace3 ): this {
    return this;
  };

}