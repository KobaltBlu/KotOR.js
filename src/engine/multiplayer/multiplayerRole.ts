import type { Creature } from "@engine/module/creature/Creature";

/** Moves a creature another machine is in charge of. Returns false to leave it to the engine. */
export type CreatureDriver = (creature: Creature, delta: number) => boolean;

type Role = 'single' | 'host' | 'guest';

let role: Role = 'single';
let driver: CreatureDriver | undefined;
const remoteCreatures = new Set<number>();

export function setMultiplayerRole(next: Role, creatureDriver?: CreatureDriver): void {
  role = next;
  driver = creatureDriver;
  if(next === 'single') remoteCreatures.clear();
}

/** A guest shows what the host's game does and runs no rules, scripts or AI of its own. */
export function isMultiplayerGuest(): boolean {
  return role === 'guest';
}

export function isMultiplayerHost(): boolean {
  return role === 'host';
}

/** On the host: the creatures guests play. */
export function setRemoteCreatures(ids: Iterable<number>): void {
  remoteCreatures.clear();
  for(const id of ids) remoteCreatures.add(id);
}

/** A person on another machine plays this creature, so the AI leaves it alone. */
export function isRemotelyPlayed(creature: { id: number } | undefined): boolean {
  return !!creature && remoteCreatures.has(creature.id);
}

export function driveRemoteCreature(creature: Creature, delta: number): boolean {
  return driver ? driver(creature, delta) : false;
}
