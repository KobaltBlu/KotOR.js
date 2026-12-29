import { LevelUpManager } from "@engine/managers/LevelUpManager";
import type { Creature } from "@engine/module/creature/Creature";
import { isGuestHero } from "@engine/multiplayer/hero/storyParty";
import { OrderRefused } from "@engine/multiplayer/orders/OrderRefused";
import type { LevelChoices } from "@engine/multiplayer/orders/workOrders";
import { canChooseForcePower } from "@engine/rules/forcePowerChart";
import { addFeatToDraft, addSpellToDraft, beginLevelUpDraft, validateLevelUpDraft } from "@engine/rules/levelUp";
import { getSkillPointCost, isSkillBlockedForCreature } from "@engine/rules/skillPoints";
import { GameState } from "@engine/runtime/GameState";

/** Raises a character by one level with a guest's choices, each checked as the level-up screens would. */
export function raiseLevel(creature: Creature, choices: LevelChoices): void {
  const refuse = (why: string): never => { throw new OrderRefused(why); };
  const draft = creature.canLevelUp() ? beginLevelUpDraft(creature, GameState.GameKey) : null;
  if(!draft) return refuse('That character can\'t gain a level yet');

  if(draft.hasAbilityStep){
    if(choices.ability < 0 || choices.ability > 5) refuse('Pick an ability to raise');
    draft.attributeIndex = choices.ability;
  }

  choices.skills.forEach((ranks, skill) => {
    if(!ranks) return;
    const cost = getSkillPointCost(creature, skill, true);
    const highest = cost === 2 ? (draft.newTotalLevel + 3) >> 1 : draft.newTotalLevel + 3;
    if(cost <= 0 || isSkillBlockedForCreature(creature, skill) || (creature.skills[skill].rank | 0) + ranks > highest){
      refuse('That skill can\'t be raised so far');
    }
    draft.skillRankChanges[skill] = ranks;
    draft.skillPointsRemaining -= cost * ranks;
  });
  if(draft.skillPointsRemaining < 0) refuse('Too many skill points were spent');

  const cls = LevelUpManager.draftClass(creature, draft);
  for(const feat of choices.feats){
    if(!cls || !LevelUpManager.canPickFeat(creature, draft, cls, feat) || !addFeatToDraft(draft, feat)) refuse('That feat can\'t be taken');
  }
  for(const power of choices.powers){
    const spell = GameState.SWRuleSet.spells[power];
    const allowed = spell && canChooseForcePower(spell, {
      isPlayer: isGuestHero(creature) || LevelUpManager.isPlayersCharacter(creature),
      classId: draft.classId,
      totalLevel: draft.newTotalLevel,
      picksRemaining: draft.powerPicksRemaining,
      owns: (id) => !!creature.getHasSpell(id) || draft.grantedSpells.includes(id),
      chosen: (id) => draft.spellsAdded.includes(id),
    });
    if(!allowed || !addSpellToDraft(draft, power)) refuse('That power can\'t be taken');
  }
  if(!validateLevelUpDraft(draft) || !LevelUpManager.applyLevelUp(creature, draft)) refuse('Some choices are missing');
}
