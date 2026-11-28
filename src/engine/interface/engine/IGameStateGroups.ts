import { Group } from "@gpu/scene/Node";

/**
 * IGameStateGroups interface.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file IGameStateGroups.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 * @interface
 */
export interface IGameStateGroups {
  creatures: Group;
  doors: Group;
  placeables: Group;
  rooms: Group;
  grass: Group;
  sounds: Group;
  triggers: Group;
  waypoints: Group;
  party: Group;
  lights: Group;
  path_helpers: Group;
  emitters: Group;
  effects: Group;
  stunt: Group;
  weather_effects: Group;
  room_walkmeshes: Group;
  spell_instances: Group;
  debug: Group;
  collision_helpers: Group;
};