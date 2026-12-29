/**
 * Module info (IFO) editor: the fields of a module, by subject.
 *
 * @file TabIFOEditorState.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { GFFDataType as T } from "@core/enums/resource/GFFDataType";
import { GffFormField, GffFormSection } from "@apps/forge/helpers/gffForm";
import { GffFormTabState } from "@apps/forge/states/tabs/GffFormTabState";

const number = (path: string, label: string, info: string, type = T.BYTE, step = 1): GffFormField => ({ path, type, kind: "number", label, info, step });
const script = (path: string, label: string, info: string): GffFormField => ({ path, type: T.RESREF, kind: "script", label, info });
const text = (path: string, label: string, info: string, type = T.CEXOSTRING, maxLength = 16): GffFormField => ({ path, type, kind: "text", label, info, maxLength });

export const IFO_SECTIONS: GffFormSection[] = [
  {
    id: "basic", label: "Basic", icon: "fa-info-circle",
    fields: [
      { path: "Mod_Name", type: T.CEXOLOCSTRING, kind: "loc", label: "Name", info: "Name of the module." },
      text("Mod_Tag", "Tag", "Name scripts find the module by.", T.CEXOSTRING, 32),
      text("Mod_VO_ID", "Voice folder", "Folder of the module's voice files, such as end or tar."),
      text("Mod_StartMovie", "Start movie", "Movie played before the module loads.", T.RESREF),
      number("Mod_XPScale", "XP scale", "How much experience defeated enemies give. The game's own modules use 10."),
      { path: "Mod_Description", type: T.CEXOLOCSTRING, kind: "loc", label: "Description", info: "Notes about the module." },
    ],
  },
  {
    id: "entry", label: "Entry point", icon: "fa-location-dot",
    fields: [
      text("Mod_Entry_Area", "Area", "Area the player starts in.", T.RESREF),
      number("Mod_Entry_X", "X", "Where the player starts when no waypoint is asked for, in meters.", T.FLOAT, 0.1),
      number("Mod_Entry_Y", "Y", "Where the player starts when no waypoint is asked for, in meters.", T.FLOAT, 0.1),
      number("Mod_Entry_Z", "Z", "Where the player starts when no waypoint is asked for, in meters.", T.FLOAT, 0.1),
      number("Mod_Entry_Dir_X", "Facing X", "Direction the player faces: 0, 1 is +Y.", T.FLOAT, 0.1),
      number("Mod_Entry_Dir_Y", "Facing Y", "Direction the player faces: 0, 1 is +Y.", T.FLOAT, 0.1),
    ],
  },
  {
    id: "time", label: "Time", icon: "fa-clock",
    fields: [
      number("Mod_DawnHour", "Dawn", "Hour the day begins, 0 to 23."),
      number("Mod_DuskHour", "Dusk", "Hour the night begins, 0 to 23."),
      number("Mod_MinPerHour", "Minutes in an hour", "Real minutes one hour of game time takes."),
      number("Mod_StartHour", "Start hour", "Hour of the clock when the module starts."),
      number("Mod_StartDay", "Start day", "Day of the month when the module starts."),
      number("Mod_StartMonth", "Start month", "Month when the module starts."),
      number("Mod_StartYear", "Start year", "Year when the module starts.", T.DWORD),
    ],
  },
  {
    id: "scripts", label: "Scripts", icon: "fa-file-code",
    fields: [
      script("Mod_OnModLoad", "On module load", "Runs when the module has loaded."),
      script("Mod_OnModStart", "On module start", "Runs when the module starts."),
      script("Mod_OnClientEntr", "On player enter", "Runs when the player comes into the module."),
      script("Mod_OnClientLeav", "On player leave", "Runs when the player leaves the module."),
      script("Mod_OnHeartbeat", "On heartbeat", "Runs every six seconds."),
      script("Mod_OnUsrDefined", "On user defined", "Runs on events that scripts signal."),
      script("Mod_OnActvtItem", "On use item", "Runs when an item is used."),
      script("Mod_OnAcquirItem", "On get item", "Runs when an item is picked up."),
      script("Mod_OnUnAqreItem", "On lose item", "Runs when an item is given up."),
      script("Mod_OnPlrDeath", "On player death", "Runs when the player dies."),
      script("Mod_OnPlrDying", "On player dying", "Runs when the player is dying."),
      script("Mod_OnPlrLvlUp", "On level up", "Runs when the player goes up a level."),
      script("Mod_OnPlrRest", "On player rest", "Runs when the player rests."),
      script("Mod_OnSpawnBtnDn", "On respawn", "Runs when the player asks to come back to life."),
    ],
  },
];

export class TabIFOEditorState extends GffFormTabState {
  constructor(options: BaseTabStateOptions = {}) {
    super({ ext: "ifo", tabName: "Module Info", sections: IFO_SECTIONS }, options);
  }
}
