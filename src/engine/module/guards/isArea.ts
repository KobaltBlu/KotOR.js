import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Area } from "@engine/module/area/Area";
import { BitWise } from "@core/utility/BitWise";
import { GameObjectType } from "@core/enums/module/GameObjectType";

export const isArea: (o: GameObject | undefined) => o is Area = (o): o is Area => {
    return !!BitWise.InstanceOfObject(o, GameObjectType.Area);
}
