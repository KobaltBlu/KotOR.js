import type { Creature } from '@engine/module/creature/Creature';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { getDefaultRuntimeContext } from '@engine/runtime/context';

/** Seconds a creature takes to fade out of view, or back into it. */
const FADE_SECONDS = 2;

/**
 * Keeps a stealthed or invisible creature out of the picture until whoever the
 * player controls sees or hears it. The party always sees its own.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file CreatureConcealment.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class CreatureConcealment {
  private alpha = 1;
  private started = false;

  constructor(private readonly host: Creature) {}

  /** Fully faded out. */
  isHidden(): boolean {
    return this.alpha <= 0;
  }

  private isConcealed(): boolean {
    const host = this.host;
    if(host.isDead() || host.isPartyMember() || !host.isStealthedOrInvisible()) return false;
    const runtime = getDefaultRuntimeContext();
    const mode = runtime.getMode();
    if(mode !== EngineMode.INGAME && mode !== EngineMode.FREELOOK && mode !== EngineMode.DIALOG) return false;
    const viewer = runtime.getCurrentPlayer?.() as Creature | undefined;
    return !!viewer && viewer !== host && !viewer.hasNoticed(host);
  }

  update(delta: number){
    const target = this.isConcealed() ? 0 : 1;
    if(this.alpha === target){
      this.started = true;
      return;
    }
    // One that was hidden from the start was never drawn: nothing to fade.
    const step = this.started ? delta / FADE_SECONDS : 1;
    this.started = true;
    this.alpha = target > this.alpha ? Math.min(1, this.alpha + step) : Math.max(0, this.alpha - step);
    if(!this.host.isDead()) this.host.setOpacity(this.alpha);
  }
}
