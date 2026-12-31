import * as KotOR from "@apps/forge/KotOR";
import { EditorFile } from "@apps/forge/EditorFile";
import { EditorFileProtocol } from "@apps/forge/enum/EditorFileProtocol";
import { FileTypeManager } from "@apps/forge/FileTypeManager";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { notifyError } from "@apps/forge/messages/ForgeMessages";

const STARTERS = {
  k1: { module: 'danm14aa', class: 'Soldier', weapon: 'g_w_lngswrd01', foe: 'g_kathhound01' },
  k2: { module: '605DAN', class: 'Jedi Guardian', weapon: 'g_w_lghtsbr01', foe: 'g_kathhound01' },
};

/** A power to try in a new fight. */
export interface PowerToTry {
  name: string;
  /** The project's folder that its script is in, or nothing for the project's own. */
  folder: string;
  power: number;
  onSelf: boolean;
}

/** A small fight that runs as it is, with a word on each part to change. */
export function starterScenario(game: 'k1' | 'k2', trying?: PowerToTry): string {
  const { module, class: heroClass, weapon, foe } = STARTERS[game];
  const cast = { name: trying?.name ?? 'Force Push', by: 'hero', at: trying?.onSelf ? 'hero' : foe, power: trying?.power ?? 'Force Push', ...(trying?.onSelf ? {} : { apart: 6 }) };
  return `{
  "name": ${JSON.stringify(trying?.name ?? 'New fight')},
  "game": "${game}",
  "module": "${module}",

  // Script folders of this project to lay over the module. Later ones win. "." is the project's own folder.
  "scripts": ${JSON.stringify(trying ? [trying.folder || '.'] : [])},

  "heroes": [
    {
      // Or the name of a .hero file that has these.
      "build": {
        "class": "${heroClass}",
        "level": 8,
        "equip": { "righthand": "${weapon}" },
        "items": { "g_i_medeqpmnt01": 5 }
      }
      // They start at the module's entrance. "at": the tag of anything in the module starts them there.
    }
    // A second one here is the other player's hero. They only play where the game has multiplayer.
  ],

  // Creatures to add, by the hero unless "at" says otherwise. "offset" is in metres.
  "foes": [
    { "template": "${foe}", "offset": [0, 6] }
  ],

  // How things stand when the fight begins. Creatures are named by tag.
  // "armed" ones have their weapon drawn, as a scene before the fight may have seen to.
  "start": {
    "globals": {},
    "health": {},
    "hostile": [],
    "armed": [],
    "remove": []
  },

  // Moves to play on their own once the fight is running. "by" and "at" are tags, "hero" or "hero2".
  // For part of a script, give "script" and "call" in place of "power": { "script": "name", "call": "Function()" }.
  "casts": [
    ${JSON.stringify(cast)}
  ],

  // The foe's moves a hero can do something about, for reports and heroes that play themselves. A move is known by the
  // "visual" it shows (a name in visualeffects.2da) or the "marker" it puts on the floor (a blueprint or tag).
  // "answer" is "away", "close", "stop" (stun it, or else get away) or "hurt" (stun it, or else hit on), and "reach" is in metres:
  // "Sweep": { "by": "boss", "visual": "VFX_DUR_SHIELD_GREEN_01", "answer": "away", "reach": 4 }
  "moves": {},

  // What a report holds the fights against. "wins" is in percent. There are also "helplessSeconds" and "fightSeconds".
  "checks": {
    "idleSeconds": 10,
    "wins": { "fight": [50, 100] }
  }
}
`;
}

/** Adds a scenario to the project and opens it. */
export async function createCombatScenario(): Promise<void> {
  let name = 'fight.combat';
  for (let i = 2; await ProjectFileSystem.exists(name); i++) name = `fight${i}.combat`;
  const game = KotOR.GameState.GameKey === KotOR.GameEngineType.TSL ? 'k2' : 'k1';
  if (!(await ProjectFileSystem.writeFile(name, new TextEncoder().encode(starterScenario(game))))) {
    notifyError('The scenario could not be written to the project.');
    return;
  }
  FileTypeManager.onOpenResource(new EditorFile({ path: `${EditorFileProtocol.FILE}//project.dir/${name}`, useProjectFileSystem: true }));
}
