import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFStruct } from '@core/resource/GFFStruct';
import { CExoLocString } from '@core/resource/CExoLocString';
import { ScriptHook } from '@core/enums/module/ScriptHook';
import type { Creature } from '@engine/module/creature/Creature';
import type { DeserializeContext, GameObjectSerializer, SerializeContext } from '@engine/module/serialization/types';
import { gffRootOf, type GFFRoot } from '@engine/module/serialization/types';
import {
  addByte,
  addChar,
  addDword,
  addFloat,
  addInt,
  addLocString,
  addResRef,
  addShort,
  addString,
  addWord,
  readBoolByte,
  readByte,
  readChar,
  readDword,
  readFloat,
  readInt,
  readLocString,
  readObjectId,
  readResRef,
  readShort,
  readString,
  readTag,
  readWord,
} from '@engine/module/serialization/gffFields';
import { CUSTOM_PORTRAIT_ID, NO_PORTRAIT_ID } from '@engine/module/creature/customPortrait';
import { directionFromYaw } from '@engine/movement/facing';
import { SwVarTableSerializer } from '@engine/module/serialization/SwVarTableSerializer';
import { NamedVarTableSerializer } from '@engine/module/serialization/NamedVarTableSerializer';
import { PositionOrientationTransform } from '@engine/module/serialization/transforms/PositionOrientationTransform';
import { ActionListSerializer } from '@engine/module/serialization/ActionListSerializer';
import { EffectListSerializer } from '@engine/module/serialization/EffectListSerializer';
import { itemSerializer } from '@engine/module/serialization/ItemSerializer';
import { CombatInformationSerializer } from '@engine/module/serialization/CombatInformationSerializer';
import { CombatRoundSerializer } from '@engine/module/serialization/CombatRoundSerializer';
import { CreatureClassSerializer } from '@engine/module/serialization/CreatureClassSerializer';
import { TalentFeatSerializer } from '@engine/module/serialization/TalentFeatSerializer';
import { TalentSkillSerializer } from '@engine/module/serialization/TalentSkillSerializer';
import { ExpressionListSerializer } from '@engine/module/serialization/ExpressionListSerializer';
import {
  createDefaultPartyFollowInfoDto,
  PartyFollowInfoSerializer,
} from '@engine/module/serialization/PartyFollowInfoSerializer';
import { LevelStatListSerializer } from '@engine/module/serialization/LevelStatListSerializer';
import { NestedItemListSerializer } from '@engine/module/serialization/NestedItemListSerializer';

export const CREATURE_SCRIPT_KEYS = [
  ScriptHook.CreatureOnAttacked,
  ScriptHook.CreatureOnDamaged,
  ScriptHook.CreatureOnDeath,
  ScriptHook.CreatureOnDialog,
  ScriptHook.CreatureOnDisturbed,
  ScriptHook.CreatureOnEndDialog,
  ScriptHook.CreatureOnEndRound,
  ScriptHook.CreatureOnHeartbeat,
  ScriptHook.CreatureOnBlocked,
  ScriptHook.CreatureOnNotice,
  ScriptHook.CreatureOnRested,
  ScriptHook.CreatureOnSpawn,
  ScriptHook.CreatureOnSpellAt,
  ScriptHook.CreatureOnUserDefined,
];

const CREATURE_SCRIPT_SAVE_FIELDS: Array<[string, string]> = [
  ['ScriptAttacked', ScriptHook.CreatureOnAttacked],
  ['ScriptDamaged', ScriptHook.CreatureOnDamaged],
  ['ScriptDeath', ScriptHook.CreatureOnDeath],
  ['ScriptDialogue', ScriptHook.CreatureOnDialog],
  ['ScriptDisturbed', ScriptHook.CreatureOnDisturbed],
  ['ScriptEndDialogu', ScriptHook.CreatureOnEndDialog],
  ['ScriptEndRound', ScriptHook.CreatureOnEndRound],
  ['ScriptHeartbeat', ScriptHook.CreatureOnHeartbeat],
  ['ScriptOnBlocked', ScriptHook.CreatureOnBlocked],
  ['ScriptOnNotice', ScriptHook.CreatureOnNotice],
  ['ScriptRested', ScriptHook.CreatureOnRested],
  ['ScriptSpawn', ScriptHook.CreatureOnSpawn],
  ['ScriptSpellAt', ScriptHook.CreatureOnSpellAt],
  ['ScriptUserDefine', ScriptHook.CreatureOnUserDefined],
];

/**
 * Creature UTC/GIT serializer — scalar + common list fields.
 * Nested construction that needs GameState (classes, feats, equipment, effects,
 * conversation, perceptionRange, skill templates) stays in the Creature facade.
 */
export class CreatureSerializer implements GameObjectSerializer<Creature, GFFObject, GFFObject> {
  deserialize(target: Creature, source: GFFObject, context?: DeserializeContext): void {
    const root = gffRootOf(source);
    const needsRegister = !target.initialized;

    if (needsRegister) {
      const objectId = readObjectId(root);
      if (objectId !== undefined) target.id = objectId;
    }

    if (root.hasField('Appearance_Type')) {
      // setAppearance may touch appearance tables — store id; facade may re-call setAppearance.
      (target as any)._pendingAppearance = readWord(root, 'Appearance_Type');
    }

    if (root.hasField('AreaId')) target.savedAreaId = readDword(root, 'AreaId');
    if (root.hasField('Age')) target.age = readInt(root, 'Age');
    if (root.hasField('AIState')) target.aiState = readInt(root, 'AIState');
    if (root.hasField('AmbientAnimState')) target.ambientAnimState = readByte(root, 'AmbientAnimState');
    if (root.hasField('Appearance_Head')) target.appearanceHead = readByte(root, 'Appearance_Head');
    if (root.hasField('Color_Hair')) target.colorHair = readByte(root, 'Color_Hair');
    if (root.hasField('Color_Skin')) target.colorSkin = readByte(root, 'Color_Skin');
    if (root.hasField('Color_Tattoo1')) target.colorTattoo1 = readByte(root, 'Color_Tattoo1');
    if (root.hasField('Color_Tattoo2')) target.colorTattoo2 = readByte(root, 'Color_Tattoo2');
    if (root.hasField('DuplicatingHead')) target.duplicatingHead = readByte(root, 'DuplicatingHead');
    if (root.hasField('UseBackupHead')) target.useBackupHead = readByte(root, 'UseBackupHead');
    if (root.hasField('Tail')) target.tail = readByte(root, 'Tail');
    if (root.hasField('Wings')) target.wings = readByte(root, 'Wings');
    if (root.hasField('BodyBag')) target.bodyBag = readByte(root, 'BodyBag');
    if (root.hasField('BodyVariation')) target.bodyVariation = readByte(root, 'BodyVariation');
    if (root.hasField('Gold')) target.gold = readDword(root, 'Gold');
    if (root.hasField('BlindSpot')) target.blindSpot = readFloat(root, 'BlindSpot');
    if (root.hasField('ChallengeRating')) target.challengeRating = readFloat(root, 'ChallengeRating');
    if (root.hasField('CreatnScrptFird')) target.spawnScriptFired = readBoolByte(root, 'CreatnScrptFird');
    if (root.hasField('MultiplierSet')) target.multiplierSet = readByte(root, 'MultiplierSet');
    if (root.hasField('PCLevelAtSpawn')) target.pcLevelAtSpawn = readByte(root, 'PCLevelAtSpawn');

    if (root.hasField('Conversation')) {
      (target as any)._conversationResRef = readResRef(root, 'Conversation');
    }

    if (root.hasField('CurrentForce')) target.currentForce = readShort(root, 'CurrentForce');
    if (root.hasField('HitPoints')) target.hitPoints = readShort(root, 'HitPoints');
    if (root.hasField('CurrentHitPoints')) {
      target.currentHitPoints = readShort(root, 'CurrentHitPoints');
    } else {
      target.currentHitPoints = target.hitPoints;
    }

    if (root.hasField('Disarmable')) target.disarmable = readByte(root, 'Disarmable');
    if (root.hasField('Experience')) target.experience = readDword(root, 'Experience');
    if (root.hasField('Listening')) target.setListening(readBoolByte(root, 'Listening'));
    if (root.hasField('Commandable')) target.setCommadable(readByte(root, 'Commandable'));

    if (root.hasField('StealthMode')) {
      (target as any)._pendingStealthMode = readBoolByte(root, 'StealthMode');
    }

    if (root.hasField('FactionID')) {
      target.factionId = readWord(root, 'FactionID');
      if ((target.factionId & 0xFFFFFFFF) === -1) target.factionId = 0;
    }

    if (root.hasField('FirstName')) target.firstName = readLocString(root, 'FirstName') as any;
    if (root.hasField('CurrentForm')) target.currentForm = readDword(root, 'CurrentForm');
    if (root.hasField('Deity')) target.deity = readString(root, 'Deity');
    if (root.hasField('Description')) target.description = readLocString(root, 'Description') as any;
    if (root.hasField('ForcePoints')) target.forcePoints = readShort(root, 'ForcePoints');
    if (root.hasField('Gender')) target.gender = readByte(root, 'Gender');
    if (root.hasField('GoodEvil')) {
      target.goodEvil = readByte(root, 'GoodEvil');
      target.baseGoodEvil = target.goodEvil;
    }
    // TSL companions keep their own alignment beside the one influence gives them.
    if (root.hasField('BaseCNPCAlignment')) {
      const base = readChar(root, 'BaseCNPCAlignment');
      if (base >= 0) target.baseGoodEvil = Math.min(100, base);
    }
    if (root.hasField('Hologram')) target.isHologram = readBoolByte(root, 'Hologram');
    if (root.hasField('WillNotRender')) target.enableRendering = !readBoolByte(root, 'WillNotRender');
    if (root.hasField('IgnoreCrePath')) target.ignoresCreatures = readBoolByte(root, 'IgnoreCrePath');
    if (root.hasField('Interruptable')) target.interruptable = readByte(root, 'Interruptable');
    if (root.hasField('IsPC')) target.isPC = readByte(root, 'IsPC');
    if (root.hasField('JoiningXP')) target.joiningXP = readInt(root, 'JoiningXP');
    if (root.hasField('PlayerCreated')) target.playerCreated = readInt(root, 'PlayerCreated') !== 0;
    if (root.hasField('LastName')) target.lastName = readLocString(root, 'LastName') as any;

    // Maximum vitality and Force are always worked out, never read. The stored
    // vitality maximum only helps with older saves (see reconcileSavedVitals).
    if (root.hasField('ObjectId') && root.hasField('MaxHitPoints')) {
      (target as any)._pendingSavedMaxHitPoints = readShort(root, 'MaxHitPoints');
    }
    if (root.hasField('BonusForcePoints')) target.bonusForcePoints = readInt(root, 'BonusForcePoints');
    if (root.hasField('AssignedPup')) target.assignedPuppetId = readInt(root, 'AssignedPup');
    if (root.hasField('ForceAlwaysUpdate')) target.forceAlwaysUpdate = readBoolByte(root, 'ForceAlwaysUpdate');
    if (!root.hasField('CurrentForce')) target.currentForce = target.forcePoints | 0;

    if (root.hasField('Confused')) target.changedSides = readBoolByte(root, 'Confused');
    if (root.hasField('Min1HP')) target.min1HP = readBoolByte(root, 'Min1HP');
    if (root.hasField('NaturalAC')) target.naturalAC = readByte(root, 'NaturalAC');
    if (root.hasField('NoPermDeath')) target.noPermDeath = readByte(root, 'NoPermDeath');
    if (root.hasField('NotReorienting')) target.notReorienting = readByte(root, 'NotReorienting');
    if (root.hasField('PartyInteract')) target.partyInteract = readByte(root, 'PartyInteract');
    if (root.hasField('PerceptionRange')) {
      (target as any)._pendingPerceptionRangeId = readByte(root, 'PerceptionRange');
    }
    if (root.hasField('Phenotype')) target.phenotype = readInt(root, 'Phenotype');
    if (root.hasField('Plot')) target.plot = readBoolByte(root, 'Plot');
    if (root.hasField('IsDestroyable')) target.isDestroyable = readBoolByte(root, 'IsDestroyable');
    if (root.hasField('IsRaiseable')) target.isRaisable = readBoolByte(root, 'IsRaiseable');
    if (root.hasField('DeadSelectable')) target.isDeadSelectable = readBoolByte(root, 'DeadSelectable');
    target.portraitId = root.hasField('PortraitId') ? readWord(root, 'PortraitId') : NO_PORTRAIT_ID;
    if (target.portraitId >= CUSTOM_PORTRAIT_ID && root.hasField('Portrait')) {
      target.portraitResRef = readResRef(root, 'Portrait');
    }
    if (root.hasField('Race')) target.race = readByte(root, 'Race');

    if (root.hasField('ClassList')) {
      const classes = root.getFieldByLabel('ClassList').getChildStructs?.() || [];
      target.classes = classes.map((entry: GFFStruct) =>
        CreatureClassSerializer.deserialize(entry)
      );
    }

    if (root.hasField('FeatList')) {
      const feats = root.getFieldByLabel('FeatList').getChildStructs?.() || [];
      target.feats = feats.map((entry: GFFStruct) =>
        TalentFeatSerializer.deserialize(entry)
      );
    }

    if (root.hasField('SkillList')) {
      const skills = root.getFieldByLabel('SkillList').getChildStructs?.() || [];
      if (!target.skills) target.skills = [];
      for (let i = 0; i < skills.length; i++) {
        target.skills[i] = TalentSkillSerializer.deserialize(
          skills[i],
          i,
          target.skills?.[i],
        );
      }
    }

    if (root.hasField('SoundSetFile')) target.soundSetFile = readWord(root, 'SoundSetFile');

    if (root.hasField('SpecAbilityList')) {
      target.specialAbilities = [];
      const list = root.getFieldByLabel('SpecAbilityList').getChildStructs?.() || [];
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        target.specialAbilities.push({
          spell: s.hasField('Spell') ? (s.getFieldByLabel('Spell').getValue() | 0) : 0,
          spellFlags: s.hasField('SpellFlags') ? (s.getFieldByLabel('SpellFlags').getValue() | 0) : 0,
          spellCasterLevel: s.hasField('SpellCasterLevel') ? (s.getFieldByLabel('SpellCasterLevel').getValue() | 0) : 0,
        });
      }
    }

    if (root.hasField('StartingPackage')) target.startingPackage = readByte(root, 'StartingPackage');
    if (root.hasField('SubRace')) target.subraceName = readString(root, 'SubRace');
    if (root.hasField('Tag')) target.tag = readTag(root);
    if (root.hasField('TemplateResRef')) target.templateResRef = readResRef(root, 'TemplateResRef');
    if (root.hasField('TextureVar')) target.textureVar = readByte(root, 'TextureVar');

    if (root.hasField('MovementRate')) target.walkRate = readByte(root, 'MovementRate');
    else if (root.hasField('WalkRate')) target.walkRate = readByte(root, 'WalkRate');

    if (root.hasField('Str')) target.str = readByte(root, 'Str');
    if (root.hasField('Dex')) target.dex = readByte(root, 'Dex');
    if (root.hasField('Con')) target.con = readByte(root, 'Con');
    if (root.hasField('Cha')) target.cha = readByte(root, 'Cha');
    if (root.hasField('Wis')) target.wis = readByte(root, 'Wis');
    if (root.hasField('Int')) target.int = readByte(root, 'Int');

    PositionOrientationTransform.deserialize(target, root);

    // The *SaveThrow fields hold finished totals, written for display only.
    // Older saves of ours left them at zero for a character created here, and
    // kept that character's level 1 class saves in the bonus fields.
    const totals = ['FortSaveThrow', 'RefSaveThrow', 'WillSaveThrow'];
    const staleBonuses = totals.every((label) => root.hasField(label) && !readChar(root, label));
    if (!staleBonuses) {
      if (root.hasField('fortbonus')) target.fortbonus = readChar(root, 'fortbonus');
      if (root.hasField('refbonus')) target.refbonus = readChar(root, 'refbonus');
      if (root.hasField('willbonus')) target.willbonus = readChar(root, 'willbonus');
    }
    if (root.hasField('SubraceIndex')) target.subraceIndex = readByte(root, 'SubraceIndex');

    SwVarTableSerializer.deserialize(target, root);

    if (root.hasField('PM_Appearance')) target.pm_Appearance = readWord(root, 'PM_Appearance');
    if (root.hasField('PM_IsDisguised')) target.pm_IsDisguised = readBoolByte(root, 'PM_IsDisguised');

    if (root.hasField('PerceptionList')) {
      const perceptionList = root.getFieldByLabel('PerceptionList').getChildStructs?.() || [];
      if (perceptionList.length) target.perceptionList = [];
      for (let i = 0; i < perceptionList.length; i++) {
        const perception = perceptionList[i];
        target.perceptionList.push({
          object: undefined,
          objectId: perception.getFieldByLabel('ObjectId').getValue(),
          data: perception.getFieldByLabel('PerceptionData').getValue(),
        });
      }
    }

    // Script resrefs use Script* save labels — hydrate from those field names.
    for (const [field, hook] of CREATURE_SCRIPT_SAVE_FIELDS) {
      if (root.hasField(field) && typeof target.scriptResRefs[hook] !== 'string') {
        target.scriptResRefs[hook] = readResRef(root, field);
      }
    }

    NamedVarTableSerializer.deserialize(target, root);
    (target as any)._pendingListeningPatterns = ExpressionListSerializer.read(root);
    target.partyFollowInfo = PartyFollowInfoSerializer.read(root);
    target.levelStats = LevelStatListSerializer.read(root);
    if (root.hasField('SkillPoints')) target.skillPoints = readWord(root, 'SkillPoints');
    if (target.isPC && !target.skillPoints) {
      // Older saves lost the unspent points but kept them in the level history.
      target.skillPoints = target.levelStats[target.levelStats.length - 1]?.skillPointsRemaining | 0;
    }
    if (root.hasField('Animation')) {
      (target as any)._pendingAnimation = readInt(root, 'Animation');
    }
    (target as any)._pendingEquipmentEntries =
      NestedItemListSerializer.readEquipment(root);
    (target as any)._pendingInventoryEntries =
      NestedItemListSerializer.readInventory(root);
    ActionListSerializer.deserializeFromContext(target as any, root, context);
    EffectListSerializer.deserializeFromContext(target as any, root, context);

    if (root.hasField('CombatInfo')) {
      const combatInfo = root.getFieldByLabel('CombatInfo').getChildStructs?.()[0];
      if (combatInfo) {
        CombatInformationSerializer.deserialize(target.combatInformation, combatInfo);
        target.arcaneSpellFailure =
          target.combatInformation.arcaneSpellFail || target.arcaneSpellFailure;
      }
    }

    if (root.hasField('CombatRoundData')) {
      const combatRound = root.getFieldByLabel('CombatRoundData').getChildStructs?.()[0];
      // Only the round itself is restored. Loading a save never puts a
      // creature into combat; that waits for a new attack or sighting.
      if (combatRound) {
        CombatRoundSerializer.deserialize(target.combatRound, combatRound);
      }
    }

  }

  serialize(source: Creature, context?: SerializeContext): GFFObject {
    const gff = new GFFObject();
    gff.FileType = 'UTC ';
    gff.RootNode.type = 4;

    addDword(gff.RootNode, 'ObjectId', source.id);
    addInt(gff.RootNode, 'AIState', source.aiState | 0);
    ActionListSerializer.writeField(gff.RootNode, source as any);
    addInt(gff.RootNode, 'Age', source.age | 0);
    addByte(gff.RootNode, 'AmbientAnimState', source.ambientAnimState | 0);
    addInt(gff.RootNode, 'Animation', source.animationState?.index ?? 10000);
    addByte(gff.RootNode, 'Appearance_Head', source.appearanceHead | 0);
    addWord(gff.RootNode, 'Appearance_Type', source.appearance);
    addDword(gff.RootNode, 'AreaId', source.getSaveAreaId?.() || (source.savedAreaId >>> 0));
    addShort(gff.RootNode, 'ArmorClass', source.getAC());
    if (context?.gameKey === 'k2') addFloat(gff.RootNode, 'BlindSpot', source.blindSpot);
    addByte(gff.RootNode, 'BodyBag', source.bodyBag);
    addByte(gff.RootNode, 'Cha', source.cha);
    // Only TSL has forms.
    if (source.currentForm) addDword(gff.RootNode, 'CurrentForm', source.currentForm);
    addFloat(gff.RootNode, 'ChallengeRating', source.challengeRating);

    const classList = gff.RootNode.addField(new GFFField(GFFDataType.LIST, 'ClassList'));
    for (let i = 0; i < source.classes.length; i++) {
      classList.addChildStruct(CreatureClassSerializer.serialize(source.classes[i]));
    }
    addByte(gff.RootNode, 'MClassLevUpIn', Math.max(0, (source.classes?.length || 1) - 1));

    addByte(gff.RootNode, 'Color_Hair', source.colorHair | 0);
    addByte(gff.RootNode, 'Color_Skin', source.colorSkin | 0);
    addByte(gff.RootNode, 'Color_Tattoo1', source.colorTattoo1 | 0);
    addByte(gff.RootNode, 'Color_Tattoo2', source.colorTattoo2 | 0);

    const combatInfoStruct = gff.RootNode.addField(new GFFField(GFFDataType.STRUCT, 'CombatInfo'));
    source.syncCombatInformationForSave?.();
    combatInfoStruct.addChildStruct(
      CombatInformationSerializer.serialize(source.combatInformation, 0xCAAA),
    );

    const combatRoundDataStruct = gff.RootNode.addField(new GFFField(GFFDataType.STRUCT, 'CombatRoundData'));
    if (source.combatRound.roundStarted) {
      combatRoundDataStruct.addChildStruct(
        CombatRoundSerializer.serialize(source.combatRound, 0xCADA),
      );
    } else {
      combatRoundDataStruct.addChildStruct(new GFFStruct(0xCADA));
    }

    addByte(gff.RootNode, 'Commandable', source.getCommadable() ? 1 : 0);
    addByte(gff.RootNode, 'Con', source.con);
    addResRef(gff.RootNode, 'Conversation', source.conversation ? source.conversation.resref : '');
    addByte(gff.RootNode, 'CreatnScrptFird', source.spawned ? 1 : 0);
    addInt(gff.RootNode, 'CreatureSize', source.getAppearance()?.sizecategory ?? 3);
    addShort(gff.RootNode, 'CurrentForce', source.currentForce);
    addShort(gff.RootNode, 'CurrentHitPoints', source.currentHitPoints);
    addByte(gff.RootNode, 'DeadSelectable', source.isDeadSelectable);
    addString(gff.RootNode, 'Deity', source.deity || '');
    addLocString(
      gff.RootNode,
      'Description',
      source.description instanceof CExoLocString ? source.description : new CExoLocString(),
    );
    addByte(gff.RootNode, 'DetectMode', source.detectMode ? 1 : 0);
    addByte(gff.RootNode, 'Dex', source.dex);
    addByte(gff.RootNode, 'Disarmable', source.disarmable);
    addByte(gff.RootNode, 'DuplicatingHead', source.duplicatingHead | 0);

    EffectListSerializer.writeField(gff.RootNode, source.effects);

    const equipItemList = gff.RootNode.addField(new GFFField(GFFDataType.LIST, 'Equip_ItemList'));
    // K1 saves 18 slots; TSL 20, which adds the second weapon set
    // (RIGHTHAND2 / LEFTHAND2).
    const slotCount = context?.gameKey === 'k2' ? 20 : 18;
    for (let slot = 1, n = 0; n < slotCount; slot <<= 1, n++) {
      const equipped = source.GetItemInSlot(slot);
      if (!equipped) continue;
      const equipItem = itemSerializer.serialize(equipped, context);
      equipItem.addField(new GFFField(GFFDataType.DWORD, 'ObjectId')).setValue(equipped.id >>> 0);
      equipItem.setType(slot);
      equipItemList.addChildStruct(equipItem);
    }

    addDword(gff.RootNode, 'Experience', source.experience);

    ExpressionListSerializer.writeField(gff.RootNode, source.listeningPatterns);

    addWord(gff.RootNode, 'FactionID', source.faction ? source.faction.id : source.factionId);

    if (source.feats.length > 0) {
      const featList = gff.RootNode.addField(new GFFField(GFFDataType.LIST, 'FeatList'));
      for (let i = 0; i < source.feats.length; i++) {
        const featStruct = TalentFeatSerializer.serialize(source.feats[i]);
        if (typeof featStruct.setType === 'function') featStruct.setType(1);
        featList.addChildStruct(featStruct);
      }
    }

    addLocString(
      gff.RootNode,
      'FirstName',
      source.firstName instanceof CExoLocString ? source.firstName : new CExoLocString(),
    );
    addShort(gff.RootNode, 'ForcePoints', source.forcePoints | 0);
    addChar(gff.RootNode, 'FortSaveThrow', source.getFortitudeSave());
    addByte(gff.RootNode, 'Gender', source.gender);
    addDword(gff.RootNode, 'Gold', source.gold || 0);
    addByte(gff.RootNode, 'GoodEvil', source.goodEvil);
    const ownAlignment = source.getSavedOwnAlignment?.();
    if (ownAlignment !== undefined) addChar(gff.RootNode, 'BaseCNPCAlignment', ownAlignment);
    addShort(gff.RootNode, 'HitPoints', source.hitPoints);
    addByte(gff.RootNode, 'Int', source.int);
    addByte(gff.RootNode, 'Interruptable', source.interruptable);
    addByte(gff.RootNode, 'IsDestroyable', source.isDestroyable);
    addByte(gff.RootNode, 'IsPC', source.isPC);
    addByte(gff.RootNode, 'IsRaiseable', source.isRaisable);
    if (source.playerCreated) {
      addInt(gff.RootNode, 'PlayerCreated', 1);
    }

    const itemList = gff.RootNode.addField(new GFFField(GFFDataType.LIST, 'ItemList'));
    for (let i = 0; i < source.inventory.length; i++) {
      const invItem = source.inventory[i];
      const itemStruct = itemSerializer.serialize(invItem, context);
      itemStruct.addField(new GFFField(GFFDataType.DWORD, 'ObjectId')).setValue(invItem.id >>> 0);
      itemList.addChildStruct(itemStruct);
    }

    addInt(gff.RootNode, 'JoiningXP', source.joiningXP ? source.joiningXP : 0);
    addLocString(
      gff.RootNode,
      'LastName',
      source.lastName instanceof CExoLocString ? source.lastName : new CExoLocString(),
    );
    addByte(gff.RootNode, 'Listening', source.isListening);
    addShort(gff.RootNode, 'MaxForcePoints', source.getMaxFP());
    addShort(gff.RootNode, 'MaxHitPoints', source.getMaxHP());
    addByte(gff.RootNode, 'Min1HP', source.min1HP);
    addByte(gff.RootNode, 'MovementRate', source.getMovementRate());
    addByte(gff.RootNode, 'NaturalAC', source.naturalAC);
    if (context?.gameKey === 'k2') {
      addByte(gff.RootNode, 'Hologram', source.isHologram ? 1 : 0);
      addByte(gff.RootNode, 'WillNotRender', source.enableRendering === false ? 1 : 0);
      addByte(gff.RootNode, 'IgnoreCrePath', source.ignoresCreatures ? 1 : 0);
      addByte(gff.RootNode, 'Confused', source.changedSides ? 1 : 0);
      addInt(gff.RootNode, 'BonusForcePoints', source.bonusForcePoints | 0);
      addInt(gff.RootNode, 'AssignedPup', source.assignedPuppetId ?? -1);
      addByte(gff.RootNode, 'ForceAlwaysUpdate', source.forceAlwaysUpdate ? 1 : 0);
      addByte(gff.RootNode, 'NoPermDeath', source.noPermDeath);
      addByte(gff.RootNode, 'MultiplierSet', source.multiplierSet | 0);
      addByte(gff.RootNode, 'PCLevelAtSpawn', source.pcLevelAtSpawn | 0);
    }
    addByte(gff.RootNode, 'NotReorienting', source.notReorienting);

    // PM_Appearance is the appearance the creature had before its disguise.
    addByte(gff.RootNode, 'PM_IsDisguised', source.pm_IsDisguised ? 1 : 0);
    if (source.pm_IsDisguised) {
      addWord(gff.RootNode, 'PM_Appearance', source.pm_Appearance);
    }

    addByte(gff.RootNode, 'PartyInteract', source.partyInteract);

    const perceptionList = gff.RootNode.addField(new GFFField(GFFDataType.LIST, 'PerceptionList'));
    for (let i = 0; i < source.perceptionList.length; i++) {
      const percept = source.perceptionList[i];
      const perceptionStruct = new GFFStruct();
      perceptionStruct.addField(new GFFField(GFFDataType.DWORD, 'ObjectId')).setValue(percept.objectId);
      perceptionStruct.addField(new GFFField(GFFDataType.BYTE, 'PerceptionData')).setValue(percept.data & 0xFF);
      perceptionList.addChildStruct(perceptionStruct);
    }

    addInt(gff.RootNode, 'Phenotype', source.phenotype);
    addByte(gff.RootNode, 'Plot', source.plot);
    if (source.portraitId === NO_PORTRAIT_ID) {
      addResRef(gff.RootNode, 'Portrait', source.portraitResRef || '');
    } else {
      addWord(gff.RootNode, 'PortraitId', source.portraitId);
    }
    addShort(gff.RootNode, 'PregameCurrent', source.getOwnHP() | 0);
    addByte(gff.RootNode, 'Race', source.race);
    addChar(gff.RootNode, 'RefSaveThrow', source.getReflexSave());

    SwVarTableSerializer.writeField(gff.RootNode, source);

    for (const [field, hook] of CREATURE_SCRIPT_SAVE_FIELDS) {
      addResRef(gff.RootNode, field, source.scripts[hook]?.name || source.scriptResRefs[hook] || '');
    }

    const skillList = gff.RootNode.addField(new GFFField(GFFDataType.LIST, 'SkillList'));
    for (let i = 0; i < 8; i++) {
      skillList.addChildStruct(TalentSkillSerializer.serialize(source.skills[i]));
    }

    addWord(gff.RootNode, 'SkillPoints', source.skillPoints ? source.skillPoints : 0);
    addWord(gff.RootNode, 'SoundSetFile', source.soundSetFile);

    if (source.specialAbilities.length > 0) {
      const specAbilityList = gff.RootNode.addField(new GFFField(GFFDataType.LIST, 'SpecAbilityList'));
      for (let i = 0; i < source.specialAbilities.length; i++) {
        const sa = source.specialAbilities[i];
        if (!sa) continue;
        const saStruct = new GFFStruct(4);
        saStruct.addField(new GFFField(GFFDataType.WORD, 'Spell')).setValue((sa.spell ?? 0) | 0);
        saStruct.addField(new GFFField(GFFDataType.BYTE, 'SpellFlags')).setValue((sa.spellFlags ?? 0) | 0);
        saStruct.addField(new GFFField(GFFDataType.BYTE, 'SpellCasterLevel')).setValue((sa.spellCasterLevel ?? 0) | 0);
        specAbilityList.addChildStruct(saStruct);
      }
    }

    addByte(gff.RootNode, 'StartingPackage', source.startingPackage | 0);
    addByte(gff.RootNode, 'StealthMode', source.stealthMode ? 1 : 0);
    addByte(gff.RootNode, 'Str', source.str);
    addString(gff.RootNode, 'Subrace', '');
    addByte(gff.RootNode, 'SubraceIndex', source.subraceIndex | 0);
    addString(gff.RootNode, 'Tag', source.tag);
    addByte(gff.RootNode, 'Tail', source.tail | 0);
    addByte(gff.RootNode, 'UseBackupHead', source.useBackupHead ? 1 : 0);
    NamedVarTableSerializer.writeField(gff.RootNode, source);
    addChar(gff.RootNode, 'WillSaveThrow', source.getWillSave());
    addByte(gff.RootNode, 'Wings', source.wings | 0);
    addByte(gff.RootNode, 'Wis', source.wis);

    addFloat(gff.RootNode, 'XPosition', source.position.x);
    addFloat(gff.RootNode, 'YPosition', source.position.y);
    addFloat(gff.RootNode, 'ZPosition', source.position.z);

    const facing = directionFromYaw(source.rotation.z);
    addFloat(gff.RootNode, 'XOrientation', facing.x);
    addFloat(gff.RootNode, 'YOrientation', facing.y);
    addFloat(gff.RootNode, 'ZOrientation', 0);

    addShort(gff.RootNode, 'fortbonus', source.fortbonus);
    addShort(gff.RootNode, 'refbonus', source.refbonus);
    addShort(gff.RootNode, 'willbonus', source.willbonus);

    // Party-member FollowInfo — observed on savegame UTC for party members.
    if (source.isPM) {
      const follow = source.partyFollowInfo || createDefaultPartyFollowInfoDto();
      source.partyFollowInfo = follow;
      PartyFollowInfoSerializer.writeField(gff.RootNode, follow);
    }

    // PC level-up history is emitted only while the PC is directly controlled.
    // Callers may provide this decision during isolated serialization.
    const includePcLevelStats = context?.includePcLevelStats ??
      (context?.controlledNpcIndex === undefined || context.controlledNpcIndex === -1);
    if (
      source.isPC &&
      includePcLevelStats &&
      source.levelStats?.length > 0
    ) {
      LevelStatListSerializer.writeField(gff.RootNode, source.levelStats);
    }

    return gff;
  }
}

export const creatureSerializer = new CreatureSerializer();
