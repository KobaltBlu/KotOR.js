import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';
import type { AudioEmitter } from '@engine/audio/AudioEmitter';
import type { Creature } from '@engine/module/creature/Creature';
import { GameState } from '@engine/runtime/GameState';

const ROLLING_HEIGHT = 1.5;

const starting = new WeakSet<AudioEmitter>();

/** How fast the pose moves its creature: undefined when it stands still. */
function rollingPace(pose: ModuleCreatureAnimState): 'walk' | 'run' | undefined {
  switch(pose){
    case ModuleCreatureAnimState.WALKING:
    case ModuleCreatureAnimState.WALKING_BACK:
    case ModuleCreatureAnimState.WALK_INJ:
    case ModuleCreatureAnimState.WALK_STEALTH:
      return 'walk';
    case ModuleCreatureAnimState.RUNNING:
    case ModuleCreatureAnimState.RUN_INJ:
      return 'run';
    default:
      return undefined;
  }
}

/**
 * Wheeled and floating droids loop one sound for as long as they move, higher
 * when they run, and go quiet the moment they stop.
 */
export function updateRollingSound(creature: Creature){
  const emitter = creature.footstepEmitter;
  const sounds = GameState.SWRuleSet?.footSteps?.[creature.creatureAppearance?.footsteptype];
  if(!emitter || !sounds?.isRolling()) return;

  const pace = rollingPace(creature.animationState.index);
  if(!pace){
    if(emitter.currentSound) emitter.stop();
    return;
  }

  emitter.setPosition(creature.position.x, creature.position.y, creature.position.z + ROLLING_HEIGHT);
  emitter.setPriorityGroupId(creature.getFootstepPriorityGroup());
  emitter.isLooping = true;
  emitter.fixedVariance = pace === 'run' ? 1 + sounds.pitchOffset : 1;
  if(emitter.currentSound){
    emitter.currentSound.playbackRate.value = emitter.getPlaybackRate();
    return;
  }
  // Out of earshot it would be asked for, and refused, every frame.
  if(starting.has(emitter) || !emitter.isWithinListenerRange()) return;
  starting.add(emitter);
  emitter.playSound(sounds.getRollingResRef()).finally(() => {
    starting.delete(emitter);
    // It stopped, or left the area, while the sound was loading.
    if(emitter.isDestroyed || !rollingPace(creature.animationState.index)) emitter.stop();
  });
}
