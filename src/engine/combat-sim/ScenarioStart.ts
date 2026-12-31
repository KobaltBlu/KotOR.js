import type { CombatScenario, ScenarioFoe, ScenarioSpot } from "@engine/combat-sim/CombatScenario";
import { arrangeSpots } from "@engine/combat-sim/arrangeSpots";
import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import { StandardFaction } from "@core/enums/nwscript/StandardFaction";
import { GFFObject } from "@core/resource/GFFObject";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { applyLocalJump } from "@engine/actions/ActionJumpToPoint";
import { ResourceLoader } from "@engine/loaders";
import type { Creature } from "@engine/module/creature/Creature";
import { swVarTableSize } from "@engine/module/serialization/SwVarTableSerializer";
import { yawFromDegrees } from "@engine/movement/facing";
import { standCreatedCreature } from "@engine/nwscript/createObject";
import { GameState } from "@engine/runtime/GameState";
import { Vector3 } from "@math";

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** What the scenario has under a creature's tag, however it is written. */
function byTag<T>(entries: Record<string, T>, tag: string): T | undefined {
  return Object.entries(entries).find(([key]) => same(key, tag))?.[1];
}

/** Put the story variables where the scenario has them. Returns the ones the game does not know. */
export function setScenarioGlobals(globals: CombatScenario['start']['globals']): string[] {
  const manager = GameState.GlobalVariableManager;
  const notes: string[] = [];
  for (const [name, value] of Object.entries(globals)) {
    const type = typeof value === 'boolean' ? 'Boolean' : typeof value === 'number' ? 'Number' : 'String';
    if (!manager.Globals[type].has(name.toLowerCase())) {
      notes.push(`The game has no ${type.toLowerCase()} story variable "${name}".`);
      continue;
    }
    if (typeof value === 'boolean') manager.SetGlobalBoolean(name, value);
    else if (typeof value === 'number') manager.SetGlobalNumber(name, value);
    else manager.SetGlobalString(name, value);
  }
  return notes;
}

export function setFaction(creature: Creature, factionId: number): void {
  creature.faction = GameState.FactionManager.factions.get(factionId);
  creature.factionId = factionId;
  GameState.FactionManager.AddCreatureToFaction(creature);
}

/**
 * Puts a loaded module in the state the scenario starts from. Creatures that
 * the module's own scripts bring in later get theirs as they appear, once each.
 */
export class ScenarioStart {
  readonly notes: string[] = [];
  /** Tags still waited for. */
  readonly #waiting: Map<string, string>;

  /** `arriving` are the tags still to come, for a fight that is already under way. */
  constructor(private readonly scenario: CombatScenario, arriving?: readonly string[]){
    const { place, health, localBooleans, localNumbers, hostile, armed, remove } = scenario.start;
    const tags = [place, health, localBooleans, localNumbers].flatMap((entry) => Object.keys(entry)).concat(hostile, armed, remove);
    this.#waiting = new Map((arriving ?? tags).map((tag) => [tag.toLowerCase(), tag]));
  }

  get waitingFor(): string[] {
    return [...this.#waiting.values()];
  }

  /** Before the first tick: the heroes and the scenario's own foes. */
  async populate(): Promise<void> {
    const { party } = GameState.PartyManager;
    this.scenario.heroes.forEach((start, i) => {
      const hero = party[i];
      if (hero && (start.at || start.position || start.offset || start.facing !== undefined)) this.#stand(hero, start, i ? 'The second hero' : 'The hero');
    });
    for (const foe of this.scenario.foes) await this.#addFoe(foe);
    this.applyToArrivals();
  }

  /** Every tick until nobody is waited for. */
  applyToArrivals(): void {
    if (!this.#waiting.size) return;
    const creatures: Creature[] = GameState.module?.area?.creatures ?? [];
    const arrived = creatures.filter((creature) =>
      creature.spawned && !creature.destroyed && this.#waiting.has((creature.getTag() || '').toLowerCase()));
    for (const creature of arrived) {
      this.#apply(creature);
    }
    for (const creature of arrived) this.#waiting.delete(creature.getTag().toLowerCase());
  }

  #apply(creature: Creature): void {
    const tag = creature.getTag();
    const { place, health, localBooleans, localNumbers, hostile, armed, remove } = this.scenario.start;
    if (remove.some((name) => same(name, tag))) {
      creature.destroy();
      return;
    }
    if (hostile.some((name) => same(name, tag))) setFaction(creature, StandardFaction.HOSTILE_1);
    const limits = swVarTableSize();
    for (const [index, value] of Object.entries(byTag(localBooleans, tag) ?? {})) {
      if (Number(index) >= limits.boolWords * 32) this.notes.push(`This game has no script flag ${index} (${tag}).`);
      else creature.setLocalBoolean(Number(index), value);
    }
    for (const [index, value] of Object.entries(byTag(localNumbers, tag) ?? {})) {
      if (Number(index) >= limits.numbers) this.notes.push(`This game has no script number ${index} (${tag}).`);
      else creature.setLocalNumber(Number(index), value);
    }
    const spot = byTag(place, tag);
    if (spot) this.#stand(creature, spot, tag);
    if (armed.some((name) => same(name, tag))) this.#arm(creature);
    const percent = byTag(health, tag);
    if (percent !== undefined) creature.setHP(Math.max(1, Math.round(creature.getMaxHP() * percent / 100)));
  }

  /** At once, since an order to draw can get lost when the fight breaks out. */
  #arm(creature: Creature): void {
    const { equipmentService: hands, equipment } = creature;
    const melee = hands.findMostDamagingMelee();
    const weapon = melee?.item ?? hands.findMostDamagingRanged();
    if (!weapon) this.notes.push(`${creature.getTag()} has no weapon to draw.`);
    else if (!Object.values(equipment).includes(weapon)) void creature.equipItem(melee?.slot ?? ModuleCreatureArmorSlot.RIGHTHAND, weapon);
  }

  /** The point and direction a spot means, or undefined when what it names is not in the module. */
  #resolve(spot: ScenarioSpot, who: string, from?: Creature): { point: Vector3; yaw: number } | undefined {
    const object = spot.at ? GameState.GameObjectManager.GetObjectByTag(spot.at) : from;
    if (spot.at && !object) {
      this.notes.push(`${who} can't stand at "${spot.at}": nothing in the module has that tag.`);
      return undefined;
    }
    const point = spot.position ? new Vector3(...spot.position) : new Vector3().copy(object!.position);
    if (spot.offset) {
      point.x += spot.offset[0];
      point.y += spot.offset[1];
    }
    return { point, yaw: spot.facing !== undefined ? yawFromDegrees(spot.facing) : object?.rotation.z ?? 0 };
  }

  #stand(creature: Creature, spot: ScenarioSpot, who: string): void {
    const place = this.#resolve(spot, who, creature);
    if (!place) return;
    creature.clearAllActions();
    standCreatedCreature(creature, GameState.module.area, place.point);
    const { x, y, z } = creature.position;
    applyLocalJump(creature, x, y, z, place.yaw);
  }

  /** As a script's CreateObject would, but finished before the fight starts. */
  async #addFoe(foe: ScenarioFoe): Promise<void> {
    const place = this.#resolve(foe, foe.template, GameState.PartyManager.party[0]);
    if (!place) return;
    const buffer = ResourceLoader.loadCachedResource(ResourceTypes.utc, foe.template);
    if (!buffer) {
      this.notes.push(`There is no creature "${foe.template}".`);
      return;
    }
    for (const [x, y] of arrangeSpots(foe.count, foe.arrange, foe.spacing)) {
      await this.#standFoe(foe, buffer, new Vector3(place.point.x + x, place.point.y + y, place.point.z), place.yaw);
    }
  }

  async #standFoe(foe: ScenarioFoe, buffer: Uint8Array, point: Vector3, yaw: number): Promise<void> {
    const { area } = GameState.module;
    const creature: Creature = new GameState.Module.Area.Creature(new GFFObject(buffer));
    creature.load();
    creature.clearAllActions();
    standCreatedCreature(creature, area, point);
    creature.setFacing(yaw, true);
    setFaction(creature, foe.hostile ? StandardFaction.HOSTILE_1 : StandardFaction.NEUTRAL);
    area.attachObject(creature);
    const model = await creature.loadModel();
    if (model) {
      model.userData.gameObject = creature;
      model.hasCollision = true;
      model.name = creature.getTag();
    }
    GameState.group.creatures.add(creature.container);
    creature.getCurrentRoom();
    if (foe.still) creature.scripts = {};
    creature.onSpawn();
  }
}
