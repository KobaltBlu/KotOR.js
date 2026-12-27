import { GameEventType } from "@core/enums/events/GameEventType";
import { EventSpellImpact } from "@engine/events/EventSpellImpact";

/**
 * EventItemOnHitSpellImpact class: a power set off by a weapon hit. It waits,
 * lands and is saved like a cast one.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file EventItemOnHitSpellImpact.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EventItemOnHitSpellImpact extends EventSpellImpact {

  constructor(){
    super();
    this.type = GameEventType.EventItemOnHitSpellImpact;
  }

}
