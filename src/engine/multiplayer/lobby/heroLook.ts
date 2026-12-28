import type { GFFStruct } from "@core/resource/GFFStruct";
import { charGenClasses } from "@engine/games/CharGenClasses";
import { numberOf, structsIn, textOf } from "@engine/multiplayer/guest-saves/multiplayerFile";
import type { Creature } from "@engine/module/creature/Creature";
import { NO_HERO } from "@engine/multiplayer/session/campaignInfo";
import { clipText, MAX_NAME_BYTES } from "@engine/multiplayer/wire/messages";
import type { HeroChoices, HeroLook } from "@engine/multiplayer/wire/messages";
import { SWRuleSet } from "@engine/rules/SWRuleSet";

const NO_PORTRAIT = 0xffff;
/** As good as the game's scale of light and dark goes. */
const GOOD = 100;

const nameIn = (hero: GFFStruct, label: string): string =>
  hero.hasField(label) ? hero.getFieldByLabel(label).getCExoLocString()?.getValue() ?? '' : '';

/** A character as a save or a template describes it. */
export function lookOfHero(hero: GFFStruct, isReturning = false): HeroLook {
  const classes = structsIn(hero, 'ClassList');
  const id = numberOf(hero, 'PortraitId', NO_PORTRAIT);
  const portrait = SWRuleSet.portraits[id]?.getPortraitGoodEvil(numberOf(hero, 'GoodEvil', GOOD)) ?? textOf(hero, 'Portrait');
  return {
    name: clipText(nameIn(hero, 'Mod_FirstName') || nameIn(hero, 'FirstName'), MAX_NAME_BYTES),
    // A Jedi class comes after the one they began with.
    classId: classes.length ? numberOf(classes[classes.length - 1], 'Class') : 0,
    level: classes.reduce((sum, cls) => sum + numberOf(cls, 'ClassLevel'), 0),
    portrait: clipText(portrait, 32),
    isReturning,
  };
}

/** A character as they are in the game right now. */
export function lookOfCreature(creature: Creature): HeroLook {
  const { classes } = creature;
  return {
    name: clipText(creature.getName(), MAX_NAME_BYTES), classId: classes[classes.length - 1]?.id ?? 0, level: creature.getTotalClassLevel(),
    portrait: clipText(creature.getPortraitResRef() ?? '', 32), isReturning: false,
  };
}

/** A character that was only just made. */
export function lookOfChoices({ slot, portrait, name }: HeroChoices): HeroLook {
  const cls = charGenClasses()[slot];
  return cls ? { name, classId: cls.id, level: 1, portrait: clipText(SWRuleSet.portraits[portrait]?.baseresref ?? '', 32), isReturning: false } : NO_HERO;
}
