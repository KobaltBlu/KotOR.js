import type { GameObject } from "@engine/module/game-object/GameObject";
import type { MiniGameGunBank } from "@engine/module/minigame/MiniGameGunBank";
import { BitWise } from "@core/utility/BitWise";
import { GameObjectType } from "@core/enums/module/GameObjectType";

export const isMGGunBank: (o: GameObject | undefined) => o is MiniGameGunBank = (o): o is MiniGameGunBank => {
    return !!BitWise.InstanceOfObject(o, GameObjectType.MiniGameGunBank);
}
