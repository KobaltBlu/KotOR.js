import { ERFObject } from "@core/resource/ERFObject";
import { GFFField } from "@core/resource/GFFField";
import { GFFObject } from "@core/resource/GFFObject";
import { GFFStruct } from "@core/resource/GFFStruct";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { OdysseyModelEngine } from "@core/enums/odyssey/OdysseyModelEngine";
import { OdysseyModelBinaryWriter } from "@engine/odyssey/binary/OdysseyModelBinaryWriter";
import { parseOdysseyModelAscii } from "@engine/odyssey/export/odysseyModelAsciiParser";

/** The stage's module, area and room. */
export const STAGE_NAME = 'spellstage';
/** Blueprint and tag of whoever the spells are aimed at. */
export const STAGE_TARGET = 'spelltarget';
/** Blueprints and tags of those who stand near, for spells that reach more than one. */
export const STAGE_ENEMIES = ['spellenemy1', 'spellenemy2', 'spellenemy3'];
export const STAGE_FRIENDS = ['spellfriend1', 'spellfriend2'];
/** Rows of appearance.2da. */
export interface StageLooks { target: number; enemy: number; friend: number }
const FLOOR_TEXTURE = 'spellfloor';
/** Metres from the middle of the floor to its edges. */
const SIZE = 15;

type FieldValue = string | number | StructValue[];
type Field = [type: keyof typeof GFFDataType, label: string, value: FieldValue];
interface StructValue { type: number; fields: Field[] }

const fill = (struct: GFFStruct, fields: readonly Field[]): void => {
  for (const [type, label, value] of fields) {
    const field = struct.addField(new GFFField(GFFDataType[type], label, Array.isArray(value) ? undefined : value));
    if (!Array.isArray(value)) continue;
    for (const { type: id, fields: inner } of value) {
      const child = new GFFStruct(id);
      fill(child, inner);
      field.addChildStruct(child);
    }
  }
};

function gff(type: string, fields: readonly Field[]): Uint8Array {
  const file = new GFFObject();
  file.FileType = type;
  fill(file.RootNode, fields);
  return file.getExportBuffer();
}

const text = (value: string): Uint8Array => new TextEncoder().encode(value);
/** The layout is read by lines that end as the games' own do. */
const lines = (...all: string[]): Uint8Array => text(all.map((line) => `${line}\r\n`).join(''));
const colour = (r: number, g: number, b: number): number => r | (g << 8) | (b << 16);

function moduleInfo(): Uint8Array {
  return gff('IFO ', [
    ['WORD', 'Expansion_Pack', 0],
    ['LIST', 'Mod_Area_list', [{ type: 6, fields: [['RESREF', 'Area_Name', STAGE_NAME]] }]],
    ['BYTE', 'Mod_DawnHour', 6], ['BYTE', 'Mod_DuskHour', 18], ['BYTE', 'Mod_MinPerHour', 2],
    ['RESREF', 'Mod_Entry_Area', STAGE_NAME],
    ['FLOAT', 'Mod_Entry_Dir_X', 0], ['FLOAT', 'Mod_Entry_Dir_Y', 1],
    ['FLOAT', 'Mod_Entry_X', 0], ['FLOAT', 'Mod_Entry_Y', -3], ['FLOAT', 'Mod_Entry_Z', 0],
    ['CEXOSTRING', 'Mod_Tag', STAGE_NAME], ['CEXOSTRING', 'Mod_VO_ID', STAGE_NAME],
    ['DWORD', 'Mod_Version', 3], ['BYTE', 'Mod_XPScale', 10],
  ]);
}

function areaInfo(): Uint8Array {
  const room: Field[] = [['CEXOSTRING', 'RoomName', STAGE_NAME], ['INT', 'EnvAudio', 0], ['FLOAT', 'AmbientScale', 1]];
  return gff('ARE ', [
    ['CEXOSTRING', 'Tag', STAGE_NAME],
    ['DWORD', 'DynAmbientColor', colour(120, 120, 130)],
    ['DWORD', 'SunAmbientColor', colour(90, 90, 100)],
    // With the one above, too little for pale clothes to glow, which would hide the colors of an effect.
    ['DWORD', 'SunDiffuseColor', colour(90, 90, 90)],
    ['BYTE', 'SunFogOn', 0], ['FLOAT', 'AlphaTest', 0.2], ['INT', 'CameraStyle', 0],
    ['BYTE', 'Unescapable', 0], ['BYTE', 'DisableTransit', 1], ['BYTE', 'StealthXPEnabled', 0], ['DWORD', 'Flags', 0],
    ['RESREF', 'DefaultEnvMap', ''], ['RESREF', 'Grass_TexName', ''], ['FLOAT', 'Grass_Density', 0],
    ['LIST', 'Rooms', [{ type: 0, fields: room }]],
  ]);
}

function areaObjects(): Uint8Array {
  const lists = [
    'Creature List', 'Door List', 'Encounter List', 'List', 'Placeable List', 'SoundList', 'StoreList', 'TriggerList', 'WaypointList', 'CameraList',
  ];
  return gff('GIT ', [...lists.map((label): Field => ['LIST', label, []]), ['BYTE', 'UseTemplates', 1]]);
}

function personBlueprint(tag: string, appearance: number): Uint8Array {
  return gff('UTC ', [
    ['RESREF', 'TemplateResRef', tag], ['CEXOSTRING', 'Tag', tag],
    ['BYTE', 'Race', 6], ['BYTE', 'SubraceIndex', 0], ['WORD', 'Appearance_Type', appearance], ['INT', 'Phenotype', 0], ['BYTE', 'Gender', 0],
    ['BYTE', 'BodyVariation', 1], ['BYTE', 'TextureVar', 1], ['WORD', 'PortraitId', 0], ['WORD', 'SoundSetFile', 65535],
    ['WORD', 'FactionID', 5], ['BYTE', 'Plot', 0], ['BYTE', 'Min1HP', 1],
    ['BYTE', 'Str', 10], ['BYTE', 'Dex', 10], ['BYTE', 'Con', 10], ['BYTE', 'Int', 10], ['BYTE', 'Wis', 10], ['BYTE', 'Cha', 10],
    ['INT', 'WalkRate', 7], ['BYTE', 'PerceptionRange', 11],
    ['SHORT', 'HitPoints', 100], ['SHORT', 'CurrentHitPoints', 100], ['SHORT', 'MaxHitPoints', 100], ['SHORT', 'ForcePoints', 0],
    ['BYTE', 'NaturalAC', 0], ['BYTE', 'GoodEvil', 50],
    ['LIST', 'ClassList', [{ type: 2, fields: [['INT', 'Class', 0], ['SHORT', 'ClassLevel', 5]] }]],
    ['LIST', 'FeatList', []], ['LIST', 'Equip_ItemList', []], ['LIST', 'ItemList', []], ['LIST', 'SpecAbilityList', []],
  ]);
}

/**
 * One flat square, its picture repeated once for each two metres. The plate hidden
 * under it is for the original games. Their camera starts a new world at 0 0 0,
 * looking straight down, and so inside the floor. With nothing else to draw there,
 * K1 crashes when a new game starts in the stage.
 */
function floorModel(): string {
  const S = SIZE;
  const still = '  position 0.0 0.0 0.0\n  orientation 1.0 0.0 0.0 0.0';
  return `newmodel ${STAGE_NAME}
setsupermodel ${STAGE_NAME} null
classification other
ignorefog 1
setanimationscale 1.0
beginmodelgeom ${STAGE_NAME}
  bmin ${-S} ${-S} -1.0
  bmax ${S} ${S} 10.0
  radius ${S * 1.5}
node dummy ${STAGE_NAME}
  parent NULL
${still}
endnode
node trimesh floor
  parent ${STAGE_NAME}
${still}
  diffuse 0.8 0.8 0.8
  ambient 0.8 0.8 0.8
  render 1
  shadow 0
  bitmap ${FLOOR_TEXTURE}
  verts 4
    ${-S} ${-S} 0.0
    ${S} ${-S} 0.0
    ${S} ${S} 0.0
    ${-S} ${S} 0.0
  tverts 4
    0.0 0.0
    ${S} 0.0
    ${S} ${S}
    0.0 ${S}
  faces 2
    0 1 2  1  0 1 2  1
    0 2 3  1  0 2 3  1
endnode
node trimesh underfloor
  parent ${STAGE_NAME}
${still}
  diffuse 0.8 0.8 0.8
  ambient 0.8 0.8 0.8
  render 1
  shadow 0
  bitmap ${FLOOR_TEXTURE}
  verts 4
    -1.0 -1.0 -1.0
    1.0 -1.0 -1.0
    1.0 1.0 -1.0
    -1.0 1.0 -1.0
  tverts 4
    0.0 0.0
    1.0 0.0
    1.0 1.0
    0.0 1.0
  faces 2
    0 1 2  1  0 1 2  1
    0 2 3  1  0 2 3  1
endnode
endmodelgeom ${STAGE_NAME}
donemodel ${STAGE_NAME}
`;
}

/** Two triangles that can be walked on, and the outline round them. */
function floorWalkmesh(): Uint8Array {
  const S = SIZE;
  const HEADER = 136;
  const sizes = { vertices: 48, faces: 24, materials: 8, normals: 24, distances: 8, boxes: 3 * 44, adjacent: 24, edges: 32, perimeters: 4 };
  const at = {} as Record<keyof typeof sizes, number>;
  let end = HEADER;
  for (const part of Object.keys(sizes) as (keyof typeof sizes)[]) {
    at[part] = end;
    end += sizes[part];
  }
  const bytes = new Uint8Array(end);
  bytes.set(text('BWM V1.0'));
  const view = new DataView(bytes.buffer);
  let offset = 8;
  const whole = (...values: number[]) => values.forEach((value) => { view.setUint32(offset, value >>> 0, true); offset += 4; });
  const real = (...values: number[]) => values.forEach((value) => { view.setFloat32(offset, value, true); offset += 4; });
  whole(1);
  real(...new Array<number>(15).fill(0));
  whole(4, at.vertices, 2, at.faces, at.materials, at.normals, at.distances, 3, at.boxes, 0, 2, at.adjacent, 4, at.edges, 1, at.perimeters);
  real(-S, -S, 0, S, -S, 0, S, S, 0, -S, S, 0);
  whole(0, 1, 2, 0, 2, 3);
  whole(4, 4);
  real(0, 0, 1, 0, 0, 1);
  real(0, 0);
  for (const [face, plane, left, right] of [[-1, 1, 1, 2], [0, 0, -1, -1], [1, 0, -1, -1]]) {
    real(-S, -S, -0.01, S, S, 0.01);
    whole(face, 4, plane, left, right);
  }
  whole(-1, -1, 3, 2, -1, -1);
  for (const edge of [0, 1, 4, 5]) whole(edge, -1);
  whole(4);
  return bytes;
}

/** Dark, with a thin line for every metre, so that distances can be read. */
function floorPicture(): Uint8Array {
  const pixels = 128;
  const tga = new Uint8Array(18 + pixels * pixels * 3);
  tga[2] = 2;
  tga[12] = pixels;
  tga[14] = pixels;
  tga[16] = 24;
  for (let y = 0; y < pixels; y++) {
    for (let x = 0; x < pixels; x++) {
      const shade = x % 64 < 1 || y % 64 < 1 ? 92 : 44;
      tga.set([shade + 6, shade, shade], 18 + (y * pixels + x) * 3);
    }
  }
  return tga;
}

/** An empty stage: a whole module made in memory, with nothing in it but a floor. */
export async function makeStageModule({ target, enemy, friend }: StageLooks, game: OdysseyModelEngine): Promise<ERFObject> {
  const erf = new ERFObject();
  const add = (name: string, type: number, data: Uint8Array) => erf.addResource(name, type, data);
  add('module', ResourceTypes.ifo, moduleInfo());
  add(STAGE_NAME, ResourceTypes.are, areaInfo());
  add(STAGE_NAME, ResourceTypes.git, areaObjects());
  add(STAGE_NAME, ResourceTypes.pth, gff('PTH ', [['LIST', 'Path_Points', []], ['LIST', 'Path_Conections', []]]));
  add(STAGE_NAME, ResourceTypes.lyt, lines(
    '#MAXLAYOUT ASCII', 'beginlayout', '  roomcount 1', `    ${STAGE_NAME} 0.0 0.0 0.0`,
    '  trackcount 0', '  obstaclecount 0', '  doorhookcount 0', 'donelayout',
  ));
  add(STAGE_NAME, ResourceTypes.vis, lines(`${STAGE_NAME} 1`, `  ${STAGE_NAME}`));
  // The original games can't open a model that is all text.
  const floor = OdysseyModelBinaryWriter.write(parseOdysseyModelAscii(floorModel()), { game });
  add(STAGE_NAME, ResourceTypes.mdl, floor.mdl);
  add(STAGE_NAME, ResourceTypes.mdx, floor.mdx);
  add(STAGE_NAME, ResourceTypes.wok, floorWalkmesh());
  add(FLOOR_TEXTURE, ResourceTypes.tga, floorPicture());
  for (const [tags, look] of [[[STAGE_TARGET], target], [STAGE_ENEMIES, enemy], [STAGE_FRIENDS, friend]] as const) {
    for (const tag of tags) add(tag, ResourceTypes.utc, personBlueprint(tag, look));
  }
  const module = new ERFObject(erf.getExportBuffer());
  await module.load();
  return module;
}
