/**
 * Area (ARE) editor: the fields of an area, by subject.
 *
 * @file TabAREEditorState.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { GFFDataType as T } from "@core/enums/resource/GFFDataType";
import { GffFormField, GffFormSection } from "@apps/forge/helpers/gffForm";
import { GffFormTabState } from "@apps/forge/states/tabs/GffFormTabState";

const number = (path: string, label: string, info: string, type = T.INT, step = 1): GffFormField => ({ path, type, kind: "number", label, info, step });
const float = (path: string, label: string, info: string, step = 0.1) => number(path, label, info, T.FLOAT, step);
const check = (path: string, label: string, info: string, more: Partial<GffFormField> = {}): GffFormField => ({ path, type: T.BYTE, kind: "check", label, info, ...more });
const color = (path: string, label: string, info: string, more: Partial<GffFormField> = {}): GffFormField => ({ path, type: T.DWORD, kind: "color", label, info, ...more });
const script = (path: string, label: string, info: string): GffFormField => ({ path, type: T.RESREF, kind: "script", label, info });

const light = (path: "Sun" | "Moon", when: string): GffFormField[] => [
  color(`${path}AmbientColor`, `${path} ambient`, `Light on everything ${when}, added to the ambient color above.`),
  color(`${path}DiffuseColor`, `${path} light`, `Color of the light from the ${path.toLowerCase()}.`),
  check(`${path}Shadows`, `${path} shadows`, `Whether the ${path.toLowerCase()} casts shadows.`),
  check(`${path}FogOn`, `${path} fog`, `Fog ${when}.`),
  color(`${path}FogColor`, `${path} fog color`, "Color of the fog and of the empty background."),
  float(`${path}FogNear`, `${path} fog start`, "Meters from the camera where the fog begins."),
  float(`${path}FogFar`, `${path} fog end`, "Meters from the camera where the fog hides everything."),
];

export const ARE_SECTIONS: GffFormSection[] = [
  {
    id: "basic", label: "Basic", icon: "fa-info-circle",
    fields: [
      { path: "Name", type: T.CEXOLOCSTRING, kind: "loc", label: "Name", info: "Shown on the map and in saved games." },
      { path: "Tag", type: T.CEXOSTRING, kind: "text", maxLength: 32, label: "Tag", info: "Name scripts find the area by." },
      { path: "LoadScreenID", type: T.WORD, kind: "table", table: "loadscreens", label: "Load screen", info: "Row of loadscreens.2da." },
      { path: "CameraStyle", type: T.INT, kind: "table", table: "camerastyle", label: "Camera style", info: "Row of camerastyle.2da: distance, pitch and view angle." },
      check("Unescapable", "Cannot leave", "The player can't return to the base (the Ebon Hawk) from here."),
      check("DisableTransit", "No transit", "Turns off travel from the map.", { tslOnly: true }),
      { path: "Flags", type: T.DWORD, kind: "check", bit: 1, label: "Indoors", info: "Interior area." },
      { path: "Flags", type: T.DWORD, kind: "check", bit: 2, label: "Underground", info: "Underground area." },
      { path: "Flags", type: T.DWORD, kind: "check", bit: 4, label: "Natural", info: "Natural area, not a built one." },
      { path: "Comments", type: T.CEXOSTRING, kind: "comment", label: "Comments", info: "Notes for whoever edits the area. The game ignores them." },
    ],
  },
  {
    id: "lighting", label: "Lighting", icon: "fa-sun",
    fields: [
      color("DynAmbientColor", "Ambient", "Light on characters and objects everywhere in the area."),
      check("DayNightCycle", "Day and night", "The area changes between sun and moon as time passes."),
      check("IsNight", "Always night", "Use the moon settings, when day and night don't change."),
      ...light("Sun", "by day"),
      ...light("Moon", "at night"),
      { ...number("ShadowOpacity", "Shadow strength", "How dark shadows are, 0 to 255.", T.BYTE) },
      { path: "DefaultEnvMap", type: T.RESREF, kind: "texture", label: "Reflections", info: "Environment map for shiny things that name none of their own." },
      float("AlphaTest", "Alpha test", "Pixels of cut-out textures less solid than this are not drawn.", 0.01),
    ],
  },
  {
    id: "weather", label: "Weather", icon: "fa-cloud-rain",
    fields: [
      number("ChanceRain", "Rain", "Chance of rain, in percent."),
      number("ChanceSnow", "Snow", "Chance of snow, in percent."),
      number("ChanceLightning", "Lightning", "Chance of lightning, in percent."),
      { path: "WindPower", type: T.INT, kind: "choice", choices: [[0, "None"], [1, "Weak"], [2, "Strong"]], label: "Wind", info: "How much grass and cloth move." },
    ],
  },
  {
    id: "grass", label: "Grass", icon: "fa-seedling",
    fields: [
      { path: "Grass_TexName", type: T.RESREF, kind: "texture", label: "Texture", info: "Four kinds of grass in one picture, one in each quarter." },
      float("Grass_Density", "Density", "How much grass grows. 0 is none."),
      float("Grass_QuadSize", "Size", "Size of each tuft in meters."),
      color("Grass_Ambient", "Ambient", "Light on the grass from everywhere."),
      color("Grass_Diffuse", "Light", "Light on the grass from the sun."),
      color("Grass_Emissive", "Glow", "Light the grass gives itself.", { tslOnly: true }),
      float("Grass_Prob_UL", "Upper left", "How often the kind in the upper left of the texture is used. The four add up to 1.", 0.01),
      float("Grass_Prob_UR", "Upper right", "How often the kind in the upper right is used.", 0.01),
      float("Grass_Prob_LL", "Lower left", "How often the kind in the lower left is used.", 0.01),
      float("Grass_Prob_LR", "Lower right", "How often the kind in the lower right is used.", 0.01),
    ],
  },
  {
    id: "scripts", label: "Scripts", icon: "fa-file-code",
    fields: [
      script("OnEnter", "On enter", "Runs when a creature comes into the area."),
      script("OnExit", "On exit", "Runs when a creature leaves the area."),
      script("OnHeartbeat", "On heartbeat", "Runs every six seconds."),
      script("OnUserDefined", "On user defined", "Runs on events that scripts signal."),
    ],
  },
  {
    id: "stealth", label: "Stealth", icon: "fa-user-secret",
    fields: [
      check("StealthXPEnabled", "Stealth XP", "Sneaking past enemies earns experience."),
      number("StealthXPMax", "Most XP", "Experience for crossing the area unseen.", T.DWORD),
      number("StealthXPLoss", "XP lost", "Taken off each time the player is noticed.", T.DWORD),
      number("ModSpotCheck", "Spot bonus", "Added to every Awareness check to see someone."),
      number("ModListenCheck", "Listen bonus", "Added to every Awareness check to hear someone."),
    ],
  },
  {
    id: "map", label: "Map", icon: "fa-map",
    fields: [
      { path: "Map.NorthAxis", type: T.INT, kind: "choice", choices: [[0, "+Y is up"], [1, "-Y is up"], [2, "-X is up"], [3, "+X is up"]], label: "North", info: "Which way in the area is up on the map." },
      number("Map.MapResX", "Fog columns", "How many squares across the unexplored part of the map is made of."),
      number("Map.MapZoom", "Zoom", "How close the small map is."),
      float("Map.WorldPt1X", "Point 1, area X", "A place in the area, in meters. The two points line the picture up with the area.", 0.01),
      float("Map.WorldPt1Y", "Point 1, area Y", "A place in the area, in meters.", 0.01),
      float("Map.MapPt1X", "Point 1, picture X", "The same place on the picture, from 0 (left) to 1 (right).", 0.001),
      float("Map.MapPt1Y", "Point 1, picture Y", "The same place on the picture, from 0 to 1.", 0.001),
      float("Map.WorldPt2X", "Point 2, area X", "Another place, as far from the first as possible.", 0.01),
      float("Map.WorldPt2Y", "Point 2, area Y", "Another place, as far from the first as possible.", 0.01),
      float("Map.MapPt2X", "Point 2, picture X", "The second place on the picture, from 0 to 1.", 0.001),
      float("Map.MapPt2Y", "Point 2, picture Y", "The second place on the picture, from 0 to 1.", 0.001),
    ],
  },
  {
    id: "rooms", label: "Rooms", icon: "fa-door-open",
    fields: [],
    list: {
      path: "Rooms",
      empty: "This area lists no rooms. The module editor adds them from the layout.",
      columns: [
        { path: "RoomName", type: T.CEXOSTRING, kind: "text", label: "Room", info: "Model of the room, as the layout (LYT) names it." },
        number("EnvAudio", "Echo", "Row of the game's list of room echoes (EAX)."),
        float("AmbientScale", "Ambient", "How much of the area's ambient light reaches the room, 0 to 1.", 0.01),
        { ...number("ForceRating", "Force", "Below 0 the dark side is stronger here, above 0 the light side."), tslOnly: true },
        check("DisableWeather", "No weather", "Rain and snow don't fall in the room.", { tslOnly: true }),
      ],
    },
  },
];

export class TabAREEditorState extends GffFormTabState {
  constructor(options: BaseTabStateOptions = {}) {
    super({ ext: "are", tabName: "Area", sections: ARE_SECTIONS }, options);
  }
}
