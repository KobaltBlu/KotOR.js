import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';
import { ModuleTriggerType } from '@core/enums/module/ModuleTriggerType';
import { MineSkillResult, resolvePassiveMineDetect } from '@engine/actions/mineSkill';
import { AutoPauseState } from '@engine/enums/engine/AutoPauseState';
import { logMineSpotted } from '@engine/combat/combatLog';
import type { Creature } from '@engine/module/creature/Creature';
import type { GameObject } from '@engine/module/game-object/GameObject';
import type { Trigger } from '@engine/module/Trigger';
import { GameState } from '@engine/runtime/GameState';
import { getDefaultRuntimeContext, type GameObjectRuntimeContext } from '@engine/runtime/context';
import { Vector3 } from '@math';

/** Seconds between looks, and how far they reach, while searching and while not. */
const SEARCHING = { interval: 0.1, range: 20 } as const;
const PASSING = { interval: 3, range: 3 } as const;

/** Someone this friendly with a trap's owner has nothing to look out for. */
const FRIENDLY_REPUTATION = 90;

const nearest = new Vector3();

/**
 * Spotting mines, and trapped doors and containers, by Awareness.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file CreatureMineSpotting.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class CreatureMineSpotting {
  private timer = 0;

  constructor(
    private readonly host: Creature,
    private readonly runtime: GameObjectRuntimeContext = getDefaultRuntimeContext(),
  ) {}

  /** Standing still counts as searching in KotOR; TSL needs the detect mode, which is on by default. */
  private isSearching(): boolean {
    if(this.host.detectMode) return true;
    return this.runtime.getGameKey?.() !== 'k2' &&
      this.host.animationState?.index === ModuleCreatureAnimState.IDLE;
  }

  update(delta = 0){
    const area = this.host.area;
    if(!area || !this.host.spawned || this.host.isDead() || !this.runtime.isReadyToProcessEvents()) return;

    this.timer += delta;
    const searching = this.isSearching();
    const { interval, range } = searching ? SEARCHING : PASSING;
    if(this.timer < interval) return;
    this.timer = 0;

    for(const trigger of area.triggers ?? []){
      if(trigger.type !== ModuleTriggerType.TRAP) continue;
      const at = trigger.getNearestPoint(this.host.position, nearest);
      if(this.host.position.distanceTo(at) <= range) this.lookAt(trigger, searching);
    }
    for(const objects of [area.doors, area.placeables]){
      for(const object of objects ?? []){
        if(!object.trapFlag) continue;
        if(this.host.position.distanceTo(object.position) <= range) this.lookAt(object, searching);
      }
    }
  }

  private lookAt(trap: GameObject, searching: boolean){
    if(trap.isTrapDetectedBy(this.host)) return;
    if(trap.setByPlayerParty && this.host.isPartyMember()){
      this.reveal(trap);
      return;
    }
    if(!trap.trapDetectable || this.isFriendly(trap)) return;
    const check = resolvePassiveMineDetect(this.host, trap, { detectMode: searching });
    if(check.result !== MineSkillResult.SUCCESS) return;
    if(!trap.trapFlagged) logMineSpotted(this.host, trap, check);
    this.reveal(trap);
    if(this.host === this.runtime.getCurrentPlayer?.()){
      GameState.AutoPauseManager.SignalAutoPauseEvent(AutoPauseState.MineSighted);
    }
  }

  private isFriendly(trap: GameObject): boolean {
    const own = this.host.faction?.id ?? this.host.factionId;
    const theirs = trap.faction?.id ?? trap.factionId;
    return own === theirs || GameState.FactionManager.GetReputation(trap, this.host) >= FRIENDLY_REPUTATION;
  }

  /** What one party member spots, the whole party knows about. */
  private reveal(trap: GameObject){
    const finders = this.host.isPartyMember() ? this.runtime.getParty?.() ?? [this.host] : [this.host];
    for(const finder of finders) trap.setTrapDetectedBy(finder);
    (trap as Trigger).showTrapState?.();
  }
}
