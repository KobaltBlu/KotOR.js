import type { Creature } from "@engine/module/creature/Creature";
import { BitWise } from "@core/utility/BitWise";
import { GameObjectType } from "@core/enums/module/GameObjectType";

export const isCreature: (o: unknown) => o is Creature = (o): o is Creature => {
    return !!BitWise.InstanceOfObject(o, GameObjectType.Creature);
}