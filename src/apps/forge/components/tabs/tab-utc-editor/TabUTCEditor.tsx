import { fitNumber } from "@apps/forge/helpers/gffForm";
import { ForgeNumberField } from "@apps/forge/components/ui/ForgeNumberField";
import { pressable } from "@apps/forge/helpers/pressable";
import { FormField } from "@apps/forge/components/form-field/FormField";
import { ResRefInput } from "@apps/forge/components/resref-input/ResRefInput";
import React, { useCallback, useEffect, useState } from "react"
import { BaseTabProps } from "@apps/forge/interfaces/BaseTabProps"
import { TabUTCEditorState } from "@apps/forge/states/tabs";
import type{ CreatureClassEntry, ForgeCreature, KnownSpellEntry, SpecialAbilityEntry } from "@apps/forge/module-editor/ForgeCreature";
import { UI3DRendererView } from "@apps/forge/components/UI3DRendererView";
import { SubTabHost, SubTab } from "@apps/forge/components/sub-tab-host";
import * as KotOR from "@apps/forge/KotOR";
import { CExoLocStringEditor } from "@apps/forge/components/cexolocstring-editor";
import { ForgeCheckbox } from "@apps/forge/components/forge-checkbox/ForgeCheckbox";
import { TextureCanvas } from "@apps/forge/components/texture-canvas/TextureCanvas";
import { InfoBubble } from "@apps/forge/components/info-bubble/InfoBubble";
import { faArrowRight } from "@fortawesome/free-solid-svg-icons/faArrowRight";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { UTCEquipmentTab } from "@apps/forge/components/tabs/tab-utc-editor/UTCEquipmentTab";
import { ScriptResRefInput } from "@apps/forge/components/script-resref-input/ScriptResRefInput";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { useForgeHasGameData } from "@apps/forge/helpers/useForgeHasGameData";
import { UTCGFFStructList } from "@apps/forge/components/tabs/tab-utc-editor/UTCGFFStructList";
import { UTCRuleIndexField } from "@apps/forge/components/tabs/tab-utc-editor/UTCRuleIndexField";
import {
  UTC_CLASS_GFF_COLUMNS,
  UTC_FEAT_GFF_COLUMNS,
  UTC_KNOWN_SPELL_GFF_COLUMNS,
  UTC_SKILL_GFF_COLUMNS,
  UTC_SPEC_ABILITY_GFF_COLUMNS,
  featGffRowsToIds,
  featIdsToGffRows,
  skillGffRowsToRanks,
  skillRanksToGffRows,
  utcRuleSetHasClassOptions,
  utcRuleSetHasFeatGrid,
  utcRuleSetHasSkillGrid,
  utcRuleSetHasSpellGrid,
} from "@apps/forge/components/tabs/tab-utc-editor/utcGffList";
import "@/apps/forge/components/tabs/tab-utc-editor/TabUTCEditor.scss";

export const TabUTCEditor = function(props: BaseTabProps){

  const tab: TabUTCEditorState = props.tab as TabUTCEditorState;
  const hasGameData = useForgeHasGameData();
  const [appearanceType, setAppearanceType] = useState<number>(0);
  const [bodyBag, setBodyBag] = useState<number>(0);
  const [bodyVariation, setBodyVariation] = useState<number>(0);
  const [cha, setCha] = useState<number>(10);
  const [challengeRating, setChallengeRating] = useState<number>(0);
  const [classList, setClassList] = useState<CreatureClassEntry[]>([]);
  const [comment, setComment] = useState<string>('');
  const [con, setCon] = useState<number>(10);
  const [conversation, setConversation] = useState<string>('');
  const [currentForce, setCurrentForce] = useState<number>(0);
  const [currentHitPoints, setCurrentHitPoints] = useState<number>(0);
  const [deity, setDeity] = useState<string>('');
  const [description, setDescription] = useState<KotOR.CExoLocString>(new KotOR.CExoLocString());
  const [dex, setDex] = useState<number>(10);
  const [disarmable, setDisarmable] = useState<boolean>(false);
  const [factionID, setFactionID] = useState<number>(0);
  const [featList, setFeatList] = useState<number[]>([]);
  const [firstName, setFirstName] = useState<KotOR.CExoLocString>(new KotOR.CExoLocString());
  const [forcePoints, setForcePoints] = useState<number>(0);
  const [gender, setGender] = useState<number>(0);
  const [goodEvil, setGoodEvil] = useState<number>(50);
  const [hitPoints, setHitPoints] = useState<number>(0);
  const [int, setInt] = useState<number>(10);
  const [interruptable, setInterruptable] = useState<boolean>(true);
  const [isPC, setIsPC] = useState<boolean>(false);
  const [itemList, setItemList] = useState<string[]>([]);
  const [lastName, setLastName] = useState<KotOR.CExoLocString>(new KotOR.CExoLocString());
  const [lawfulChaotic, setLawfulChaotic] = useState<number>(0);
  const [maxHitPoints, setMaxHitPoints] = useState<number>(0);
  const [min1HP, setMin1HP] = useState<boolean>(false);
  const [naturalAC, setNaturalAC] = useState<number>(0);
  const [noPermDeath, setNoPermDeath] = useState<boolean>(false);
  const [notReorienting, setNotReorienting] = useState<boolean>(false);
  const [partyInteract, setPartyInteract] = useState<boolean>(false);
  const [perceptionRange, setPerceptionRange] = useState<number>(0);
  const [phenotype, setPhenotype] = useState<number>(0);
  const [plot, setPlot] = useState<boolean>(false);
  const [palletID, setPalletID] = useState<number>(0);
  const [portraitId, setPortraitId] = useState<number>(0);
  const [race, setRace] = useState<number>(0);
  const [scriptAttacked, setScriptAttacked] = useState<string>('');
  const [scriptDamaged, setScriptDamaged] = useState<string>('');
  const [scriptDeath, setScriptDeath] = useState<string>('');
  const [scriptDialogu, setScriptDialogu] = useState<string>('');
  const [scriptDisturbed, setScriptDisturbed] = useState<string>('');
  const [scriptEndDialogue, setScriptEndDialogue] = useState<string>('');
  const [scriptEndRound, setScriptEndRound] = useState<string>('');
  const [scriptHeartbeat, setScriptHeartbeat] = useState<string>('');
  const [scriptOnBlocked, setScriptOnBlocked] = useState<string>('');
  const [scriptOnNotice, setScriptOnNotice] = useState<string>('');
  const [scriptRested, setScriptRested] = useState<string>('');
  const [scriptSpawn, setScriptSpawn] = useState<string>('');
  const [scriptSpellAt, setScriptSpellAt] = useState<string>('');
  const [scriptUserDefined, setScriptUserDefined] = useState<string>('');
  const [skillList, setSkillList] = useState<number[]>([]);
  const [soundSetFile, setSoundSetFile] = useState<number>(0);
  const [str, setStr] = useState<number>(10);
  const [subrace, setSubrace] = useState<string>('');
  const [subraceIndex, setSubraceIndex] = useState<number>(0);
  const [tag, setTag] = useState<string>('');
  const [templateResRef, setTemplateResRef] = useState<string>('');
  const [textureVar, setTextureVar] = useState<number>(1);
  const [walkRate, setWalkRate] = useState<number>(7);
  const [wis, setWis] = useState<number>(10);
  const [fortbonus, setFortbonus] = useState<number>(0);
  const [refbonus, setRefbonus] = useState<number>(0);
  const [willbonus, setWillbonus] = useState<number>(0);
  const [specialAbilities, setSpecialAbilities] = useState<SpecialAbilityEntry[]>([]);

  // Equipment Slots
  const [slotArmor, setSlotArmor] = useState<string>('');
  const [slotBelt, setSlotBelt] = useState<string>('');
  const [slotClaw1, setSlotClaw1] = useState<string>('');
  const [slotClaw2, setSlotClaw2] = useState<string>('');
  const [slotClaw3, setSlotClaw3] = useState<string>('');
  const [slotHide, setSlotHide] = useState<string>('');
  const [slotLeftArmband, setSlotLeftArmband] = useState<string>('');
  const [slotLeftHand, setSlotLeftHand] = useState<string>('');
  const [slotRightArmband, setSlotRightArmband] = useState<string>('');
  const [slotRightHand, setSlotRightHand] = useState<string>('');
  const [slotRightHand2, setSlotRightHand2] = useState<string>('');
  const [slotLeftHand2, setSlotLeftHand2] = useState<string>('');
  const [slotImplant, setSlotImplant] = useState<string>('');
  const [slotHead, setSlotHead] = useState<string>('');
  const [slotArms, setSlotArms] = useState<string>('');

  const [feats, setFeats] = useState<KotOR.TalentFeat[]>([]);
  const [spells, setSpells] = useState<KotOR.TalentSpell[]>([]);
  const [specialAbilitiesList, setSpecialAbilitiesList] = useState<KotOR.TalentSpell[]>([]);
  const [classes, setClasses] = useState<KotOR.CreatureClass[]>([]);
  const [creatureClass, setCreatureClass] = useState<number>(0);
  const [creatureLevel, setCreatureLevel] = useState<number>(1);
  const [knownList0, setKnownList0] = useState<KnownSpellEntry[]>([]);
  const [knownClassIndex, setKnownClassIndex] = useState<number>(0);
  const [appearanceList, setAppearanceList] = useState<KotOR.SWCreatureAppearance[]>([]);
  const [raceList, setRaceList] = useState<KotOR.SWRace[]>([]);

  const [portrait, setPortrait] = useState<KotOR.SWPortrait>(new KotOR.SWPortrait());

  useEffect(() => {
    if(!portraitId) return;
    setPortrait(KotOR.SWRuleSet.portraits?.[portraitId] ?? new KotOR.SWPortrait());
  }, [portraitId]);

  const onCreatureChange = useCallback(() => {
    setAppearanceType(tab.creature.appearanceType);
    setBodyBag(tab.creature.bodyBag);
    setBodyVariation(tab.creature.bodyVariation);
    setCha(tab.creature.cha);
    setChallengeRating(tab.creature.challengeRating);
    setClassList([...tab.creature.classList]);
    setComment(tab.creature.comment);
    setCon(tab.creature.con);
    setConversation(tab.creature.conversation);
    setCurrentForce(tab.creature.currentForce);
    setCurrentHitPoints(tab.creature.currentHitPoints);
    setDeity(tab.creature.deity);
    setDescription(tab.creature.description);
    setDex(tab.creature.dex);
    setDisarmable(tab.creature.disarmable);
    setFactionID(tab.creature.factionID);
    setFeatList([...tab.creature.featList]);
    setFirstName(tab.creature.firstName);
    setForcePoints(tab.creature.forcePoints);
    setGender(tab.creature.gender);
    setGoodEvil(tab.creature.goodEvil);
    setHitPoints(tab.creature.hitPoints);
    setInt(tab.creature.int);
    setInterruptable(tab.creature.interruptable);
    setIsPC(tab.creature.isPC);
    setItemList([...tab.creature.itemList]);
    setLastName(tab.creature.lastName);
    setLawfulChaotic(tab.creature.lawfulChaotic);
    setMaxHitPoints(tab.creature.maxHitPoints);
    setMin1HP(tab.creature.min1HP);
    setNaturalAC(tab.creature.naturalAC);
    setNoPermDeath(tab.creature.noPermDeath);
    setNotReorienting(tab.creature.notReorienting);
    setPartyInteract(tab.creature.partyInteract);
    setPerceptionRange(tab.creature.perceptionRange);
    setPhenotype(tab.creature.phenotype);
    setPlot(tab.creature.plot);
    setPalletID(tab.creature.palletID);
    setPortraitId(tab.creature.portraitId);
    setRace(tab.creature.race);
    setScriptAttacked(tab.creature.scriptAttacked);
    setScriptDamaged(tab.creature.scriptDamaged);
    setScriptDeath(tab.creature.scriptDeath);
    setScriptDialogu(tab.creature.scriptDialogu);
    setScriptDisturbed(tab.creature.scriptDisturbed);
    setScriptEndDialogue(tab.creature.scriptEndDialogue);
    setScriptEndRound(tab.creature.scriptEndRound);
    setScriptHeartbeat(tab.creature.scriptHeartbeat);
    setScriptOnBlocked(tab.creature.scriptOnBlocked);
    setScriptOnNotice(tab.creature.scriptOnNotice);
    setScriptRested(tab.creature.scriptRested);
    setScriptSpawn(tab.creature.scriptSpawn);
    setScriptSpellAt(tab.creature.scriptSpellAt);
    setScriptUserDefined(tab.creature.scriptUserDefined);
    setSkillList([...tab.creature.skillList]);
    setSoundSetFile(tab.creature.soundSetFile);
    setStr(tab.creature.str);
    setSubrace(tab.creature.subrace);
    setSubraceIndex(tab.creature.subraceIndex);
    setTag(tab.creature.tag);
    setTemplateResRef(tab.creature.templateResRef);
    setTextureVar(tab.creature.textureVar);
    setWalkRate(tab.creature.walkRate);
    setWis(tab.creature.wis);
    setFortbonus(tab.creature.fortbonus);
    setRefbonus(tab.creature.refbonus);
    setWillbonus(tab.creature.willbonus);
    setSpecialAbilities(tab.creature.specAbilityList);

    // Equipment Slots
    setSlotArmor(tab.creature.slotArmor);
    setSlotBelt(tab.creature.slotBelt);
    setSlotClaw1(tab.creature.slotClaw1);
    setSlotClaw2(tab.creature.slotClaw2);
    setSlotClaw3(tab.creature.slotClaw3);
    setSlotHide(tab.creature.slotHide);
    setSlotLeftArmband(tab.creature.slotLeftArmband);
    setSlotLeftHand(tab.creature.slotLeftHand);
    setSlotRightArmband(tab.creature.slotRightArmband);
    setSlotRightHand(tab.creature.slotRightHand);
    setSlotRightHand2(tab.creature.slotRightHand2);
    setSlotLeftHand2(tab.creature.slotLeftHand2);
    setSlotImplant(tab.creature.slotImplant);
    setSlotHead(tab.creature.slotHead);
    setSlotArms(tab.creature.slotArms);
    setPortrait(KotOR.SWRuleSet.portraits?.[portraitId] ?? new KotOR.SWPortrait());

    // Update classList state
    if(tab.creature.classList[0]){
      setCreatureClass(tab.creature.classList[0].class);
      setCreatureLevel(tab.creature.classList[0].level);
      setKnownList0(tab.creature.classList[0].knownList0);
    }
  }, [tab]);

  const refreshRuleCatalog = useCallback(() => {
    setFeats((KotOR.SWRuleSet.feats || []).filter(feat => feat?.label != '' && feat.prereqFeat2 == -1 && feat.prereqFeat1 == -1));
    setSpells((KotOR.SWRuleSet.spells || []).filter(spell => spell?.userType == 1 && (spell.prerequisites || []).length == 0));
    setSpecialAbilitiesList((KotOR.SWRuleSet.spells || []).filter(spell => spell?.userType == 2 && (spell.prerequisites || []).length == 0));
    setClasses((KotOR.SWRuleSet.classes || []).slice());
    setAppearanceList(Array.from(KotOR.AppearanceManager?.appearances?.values?.() ?? []));
  }, []);

  useEffect(() => {
    if(!tab) return;
    refreshRuleCatalog();
    onCreatureChange();
    tab.addEventListener('onEditorFileLoad', onCreatureChange);
    tab.addEventListener('onEditorFileChange', onCreatureChange);
    ForgeState.addEventListener('onGameDataChanged', refreshRuleCatalog);
    return () => {
      tab.removeEventListener('onEditorFileLoad', onCreatureChange);
      tab.removeEventListener('onEditorFileChange', onCreatureChange);
      ForgeState.removeEventListener('onGameDataChanged', refreshRuleCatalog);
    };
  }, []);

  const onUpdateNumberField = (setter: (value: number) => void, property: keyof ForgeCreature, parser: (value: number) => number = (v) => v) => 
    tab.creature.createNumberFieldHandler(setter, property, tab.creature, tab, parser);

  const onUpdateDecimalField = (setter: (value: number) => void, property: keyof ForgeCreature) => 
    tab.creature.createDecimalFieldHandler(setter, property, tab.creature, tab);

  const onUpdateNumberArrayField = (setter: (value: number[]) => void, index: number, property: keyof ForgeCreature) => 
    tab.creature.createNumberArrayFieldHandler(setter, index, property, tab.creature, tab);

  const onUpdateBooleanField = (setter: (value: boolean) => void, property: keyof ForgeCreature) => 
    tab.creature.createBooleanFieldHandler(setter, property, tab.creature, tab);

  const onUpdateResRefField = (setter: (value: string) => void, property: keyof ForgeCreature) => 
    tab.creature.createResRefFieldHandler(setter, property, tab.creature, tab);

  const onUpdateCExoStringField = (setter: (value: string) => void, property: keyof ForgeCreature) => 
    tab.creature.createCExoStringFieldHandler(setter, property, tab.creature, tab);

  const onUpdateCExoLocStringField = (setter: (value: KotOR.CExoLocString) => void, property: keyof ForgeCreature) => 
    tab.creature.createCExoLocStringFieldHandler(setter, property, tab.creature, tab);

  const onUpdateForgeCheckboxField = (setter: (value: boolean) => void, property: keyof ForgeCreature) => 
    tab.creature.createForgeCheckboxFieldHandler(setter, property, tab.creature, tab);

  const onUpdateClassListField = (setter: (value: number) => void, property: 'class' | 'level') => {
    return (e: React.ChangeEvent<HTMLInputElement> | React.ChangeEvent<HTMLSelectElement>) => {
      const raw = fitNumber(property === 'level' ? KotOR.GFFDataType.BYTE : KotOR.GFFDataType.WORD, parseInt(e.target.value) || 0);
      setter(raw);
      if(tab.creature.classList[0]){
        const updated = [...tab.creature.classList];
        updated[0] = { ...updated[0], [property]: raw };
        tab.creature.setProperty('classList', updated);
        tab.updateFile();
      }
    };
  };

  const hasPrereqFeat = (feat: KotOR.TalentFeat) => {
    const hasPrereqFeat1 = feat.prereqFeat1 >= 0 ? featList.includes(feat.prereqFeat1) : true;
    const hasPrereqFeat2 = feat.prereqFeat2 >= 0 ? featList.includes(feat.prereqFeat2) : true;
    return hasPrereqFeat1 && hasPrereqFeat2;
  }

  const onFeatClick = (index: number) => (e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const feat = KotOR.SWRuleSet.feats[index];
    if(!feat) return;

    const wasEnabled = featList.includes(index);
    const idx = featList.indexOf(index);
    const updated: number[] = [...featList];

    //remove the feat from the list if it already exists
    if(idx >= 0){
      updated.splice(idx, 1);
    }

    //add the feat to the list if it doesn't exist and has met the prerequisites
    if(!wasEnabled && hasPrereqFeat(feat)){
      updated.push(index);
    }

    //remove child feats if the feat is disabled
    if(wasEnabled){
      if(feat.nextFeat){
        const idx = updated.indexOf(feat.nextFeat.id);
        if(idx >= 0){
          updated.splice(idx, 1);
        }
      }
      if(feat.nextFeat?.nextFeat){
        const idx = updated.indexOf(feat.nextFeat.nextFeat.id);
        if(idx >= 0){
          updated.splice(idx, 1);
        }
      }
    }

    setFeatList(updated);
    tab.creature.setProperty('featList', updated.sort((a, b) => a - b));
    tab.updateFile();
  };

  const onSpellClick = (index: number) => (e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const spell = KotOR.SWRuleSet.spells[index];
    if(!spell) return;

    const spellList = tab.creature.classList[0].knownList0;

    const wasEnabled = spellList.find(spell => spell.spell == index);
    const idx = spellList.findIndex(spell => spell.spell == index);
    const updated: KnownSpellEntry[] = [...spellList];

    //remove the feat from the list if it already exists
    if(idx >= 0){
      updated.splice(idx, 1);
    }

    const hasPrereq = spell.prerequisites.length == 0 || spell.prerequisites.map(id => spellList.find(s => s.spell == id)).every(has => has);

    //add the feat to the list if it doesn't exist and has met the prerequisites
    if(!wasEnabled && hasPrereq){
      updated.push({
        spell: index,
        spellMetaMagic: 0,
        spellFlags: 0,
      });
    }

    //remove child feats if the feat is disabled
    if(wasEnabled){
      if(spell.nextSpell){
        const idx = updated.findIndex(s => s.spell == spell.nextSpell.id);
        if(idx >= 0){
          updated.splice(idx, 1);
        }
      }
      if(spell.nextSpell?.nextSpell){
        const idx = updated.findIndex(s => s.spell == spell.nextSpell.nextSpell.id);
        if(idx >= 0){
          updated.splice(idx, 1);
        }
      }
    }

    setKnownList0(updated);
    tab.creature.classList[0].knownList0 = updated;
    tab.updateFile();
  };

  const onSpecialAbilityClick = (index: number) => (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const specialAbility = KotOR.SWRuleSet.spells[index];
    if(!specialAbility) return;

    const wasEnabled = specialAbilities.find(s => s.spell == index);
    const idx = specialAbilities.findIndex(s => s.spell == index);
    const updated: SpecialAbilityEntry[] = [...specialAbilities];

    //remove the feat from the list if it already exists
    if(idx >= 0){
      updated.splice(idx, 1);
    }

    const hasPrereq = specialAbility.prerequisites.length == 0 || specialAbility.prerequisites.map(id => specialAbilities.find(s => s.spell == id)).every(has => has);

    //add the feat to the list if it doesn't exist and has met the prerequisites
    if(!wasEnabled && hasPrereq){
      updated.push({
        spell: index,
        spellCasterLevel: 1,
        spellFlags: 0,
      });
    }

    //remove child feats if the feat is disabled
    if(wasEnabled){
      if(specialAbility.nextSpell){
        const idx = updated.findIndex(s => s.spell == specialAbility.nextSpell.id);
        if(idx >= 0){
          updated.splice(idx, 1);
        }
      }
      if(specialAbility.nextSpell?.nextSpell){
        const idx = updated.findIndex(s => s.spell == specialAbility.nextSpell.nextSpell.id);
        if(idx >= 0){
          updated.splice(idx, 1);
        }
      }
    }

    setSpecialAbilities(updated);
    tab.creature.setProperty('specAbilityList', updated);
    tab.updateFile();
  };

  const commitClassList = (updated: CreatureClassEntry[]) => {
    tab.creature.setProperty('classList', updated);
    setClassList(updated);
    if(updated[0]){
      setCreatureClass(updated[0].class);
      setCreatureLevel(updated[0].level);
    }
    const idx = Math.min(Math.max(0, knownClassIndex), Math.max(0, updated.length - 1));
    setKnownList0(updated[idx]?.knownList0 || []);
    tab.updateFile();
  };

  const ensureClassList = (): CreatureClassEntry[] => {
    if(tab.creature.classList?.length){
      return tab.creature.classList;
    }
    const created: CreatureClassEntry[] = [{ class: 0, level: 1, knownList0: [] }];
    tab.creature.setProperty('classList', created);
    setClassList(created);
    setCreatureClass(0);
    setCreatureLevel(1);
    return created;
  };

  const onFeatGffListChange = (rows: { Feat: number }[]) => {
    const updated = featGffRowsToIds(rows);
    setFeatList(updated);
    tab.creature.setProperty('featList', updated);
    tab.updateFile();
  };

  const onKnownSpellGffListChange = (rows: KnownSpellEntry[]) => {
    const classes = ensureClassList();
    const idx = Math.min(Math.max(0, knownClassIndex), Math.max(0, classes.length - 1));
    const updated = classes.map((entry, index) => (
      index === idx ? { ...entry, knownList0: rows } : entry
    ));
    tab.creature.setProperty('classList', updated);
    setClassList(updated);
    setKnownList0(rows);
    tab.updateFile();
  };

  const onSpecAbilityGffListChange = (rows: SpecialAbilityEntry[]) => {
    setSpecialAbilities(rows);
    tab.creature.setProperty('specAbilityList', rows);
    tab.updateFile();
  };

  const onClassGffListChange = (rows: { class: number; level: number }[]) => {
    const updated: CreatureClassEntry[] = rows.map((row, index) => ({
      class: row.class || 0,
      level: row.level || 1,
      knownList0: classList[index]?.knownList0 || [],
    }));
    commitClassList(updated);
  };

  const onSkillGffListChange = (rows: { Rank: number }[]) => {
    const updated = skillGffRowsToRanks(rows);
    setSkillList(updated);
    tab.creature.setProperty('skillList', updated);
    tab.updateFile();
  };

  const hasFeatGrid = utcRuleSetHasFeatGrid(KotOR.SWRuleSet.feats);
  const hasSpellGrid = utcRuleSetHasSpellGrid(KotOR.SWRuleSet.spells, 1);
  const hasAbilityGrid = utcRuleSetHasSpellGrid(KotOR.SWRuleSet.spells, 2);
  const hasClassOptions = utcRuleSetHasClassOptions(KotOR.SWRuleSet.classes);
  const hasSkillGrid = utcRuleSetHasSkillGrid(KotOR.SWRuleSet.skills);

  const tabs: SubTab[] = [
    {
      id: 'basic',
      label: 'Basic',
      headerIcon: 'fa-user',
      headerTitle: 'Basic',
      content: (
        <>
          <fieldset>
            <legend>Personal</legend>
            <table style={{width: '100%'}}>
              <tbody>
                  <FormField label="First Name">
                    <CExoLocStringEditor
                        value={firstName}
                        onChange={onUpdateCExoLocStringField(setFirstName, 'firstName')}
                      />
                  </FormField>
                  <FormField label="Last Name">
                    <CExoLocStringEditor
                        value={lastName}
                        onChange={onUpdateCExoLocStringField(setLastName, 'lastName')}
                      />
                  </FormField>
                  <FormField label="Tag">
                    <input type="text" maxLength={32} value={tag} onChange={onUpdateCExoStringField(setTag, 'tag')} />
                  </FormField>
                  <FormField label="Race">
                    <UTCRuleIndexField
                        value={race}
                        onChange={onUpdateNumberField(setRace, 'race')}
                        emptyTitle="racialtypes.2da not loaded"
                        options={(KotOR.SWRuleSet.racialtypes || []).map((row) => ({ id: row.id, label: row.getName() }))}
                      />
                  </FormField>
                  <FormField label="Appearance">
                    {appearanceList.length ? (
                        <select className="form-select" value={appearanceType} onChange={onUpdateNumberField(setAppearanceType, 'appearanceType')}>
                          {appearanceList.map((appearance) => (
                            <option key={appearance.id} value={appearance.id}>{appearance.label}</option>
                          ))}
                        </select>
                      ) : (
                        <input type="number" min="0" value={appearanceType} onChange={onUpdateNumberField(setAppearanceType, 'appearanceType')} title="appearance.2da not loaded" />
                      )}
                  </FormField>
                  <FormField label="Phenotype">
                    <UTCRuleIndexField
                        value={phenotype}
                        onChange={onUpdateNumberField(setPhenotype, 'phenotype')}
                        emptyTitle="phenotype.2da not loaded"
                        options={(KotOR.SWRuleSet.phenotypes || []).map((row) => ({ id: row.id, label: row.getName() }))}
                      />
                  </FormField>
                  <FormField label="Gender">
                    <UTCRuleIndexField
                        value={gender}
                        onChange={onUpdateNumberField(setGender, 'gender')}
                        emptyTitle="gender.2da not loaded"
                        options={(KotOR.SWRuleSet.genders || []).map((row) => ({ id: row.id, label: row.getName() }))}
                      />
                  </FormField>
                  <FormField label="Description">
                    <CExoLocStringEditor
                        value={description}
                        onChange={onUpdateCExoLocStringField(setDescription, 'description')}
                      />
                  </FormField>
                  <FormField label="BodyBag">
                    <UTCRuleIndexField
                        value={bodyBag}
                        onChange={onUpdateNumberField(setBodyBag, 'bodyBag')}
                        emptyTitle="bodybag.2da not loaded"
                        options={(KotOR.SWRuleSet.bodyBags || []).map((row) => ({ id: row.id, label: row.label }))}
                      />
                  </FormField>
              </tbody>
            </table>
          </fieldset>

          <fieldset>
            <legend>Portrait</legend>
            <div className="flex-horizontal">
              <div className="flex-grow-1">
                <TextureCanvas texture={portrait?.baseresref || ''} width={64} height={64} />
              </div>
              <div className="flex-grow-1">
                {(KotOR.SWRuleSet.portraits || []).length ? (
                  <select className="form-select" aria-label="Portrait" value={portraitId} onChange={onUpdateNumberField(setPortraitId, 'portraitId')}>
                    {KotOR.SWRuleSet.portraits.map((row) => (
                      <option key={row.id} value={row.id}>{row.baseresref}</option>
                    ))}
                  </select>
                ) : (
                  <input type="number" min="0" aria-label="Portrait" value={portraitId} onChange={onUpdateNumberField(setPortraitId, 'portraitId')} title="portraits.2da not loaded" />
                )}
              </div>
            </div>
          </fieldset>

          <fieldset>
            <legend>Conversation</legend>
            <table style={{width: '100%'}}>
              <tbody>
                <tr>
                  <td><ResRefInput kind="dlg" placeholder="Conversation ResRef" value={conversation} onChange={onUpdateResRefField(setConversation, 'conversation')} /></td>
                  <td><ForgeCheckbox label="No Interrupt" value={interruptable} onChange={onUpdateForgeCheckboxField(setInterruptable, 'interruptable')} /></td>
                </tr>
              </tbody>
            </table>
          </fieldset>
        </>
      )
    },
    {
      id: 'stats',
      label: 'Stats',
      headerIcon: 'fa-chart-bar',
      headerTitle: 'Stats',
      content: (
        <>
          <fieldset>
            <legend>Ability Scores</legend>
            <table style={{width: '100%'}}>
              <tbody>
                <FormField label="Strength">
                  <input type="number" min="0" value={str} onChange={onUpdateNumberField(setStr, 'str')} />
                </FormField>

                <FormField label="Dexterity">
                  <input type="number" min="0" value={dex} onChange={onUpdateNumberField(setDex, 'dex')} />
                </FormField>

                <FormField label="Constitution">
                  <input type="number" min="0" value={con} onChange={onUpdateNumberField(setCon, 'con')} />
                </FormField>

                <FormField label="Intelligence">
                  <input type="number" min="0" value={int} onChange={onUpdateNumberField(setInt, 'int')} />
                </FormField>

                <FormField label="Wisdom">
                  <input type="number" min="0" value={wis} onChange={onUpdateNumberField(setWis, 'wis')} />
                </FormField>

                <FormField label="Charisma">
                  <input type="number" min="0" value={cha} onChange={onUpdateNumberField(setCha, 'cha')} />
                </FormField>
              </tbody>
            </table>
          </fieldset>

          <fieldset>
            <legend>Saves</legend>
            <table style={{width: '100%'}}>
              <tbody>
                <FormField label="Fortitude">
                  <input type="number" min="0" value={fortbonus} onChange={onUpdateNumberField(setFortbonus, 'fortbonus')} />
                </FormField>
                <FormField label="Reflex">
                  <input type="number" min="0" value={refbonus} onChange={onUpdateNumberField(setRefbonus, 'refbonus')} />
                </FormField>
                <FormField label="Will">
                  <input type="number" min="0" value={willbonus} onChange={onUpdateNumberField(setWillbonus, 'willbonus')} />
                </FormField>
              </tbody>
            </table>
          </fieldset>
          
          <table>
            <tbody>
              <tr>
                <td style={{width: '50%'}}>
                  <fieldset>
                    <legend>Armor Class</legend>
                    <label>Natural AC</label>
                    <input type="number" min="0" aria-label="Natural AC" value={naturalAC} onChange={onUpdateNumberField(setNaturalAC, 'naturalAC')} />
                  </fieldset>
                  <fieldset>
                    <legend>Speed</legend>
                    <label>Movement Rate</label>
                    <UTCRuleIndexField
                      label="Movement Rate"
                      value={walkRate}
                      onChange={onUpdateNumberField(setWalkRate, 'walkRate')}
                      emptyTitle="creaturespeed.2da not loaded"
                      options={(KotOR.SWRuleSet.creatureSpeeds || []).map((row) => ({ id: row.id, label: row.getTwoDAName() }))}
                    />
                  </fieldset>
                </td>
                <td style={{width: '50%'}}>
                  <fieldset>
                    <legend>Hit Points</legend>
                    <label>Base Hit Points</label>
                    <input type="number" min="0" aria-label="Base Hit Points" value={hitPoints} onChange={onUpdateNumberField(setHitPoints, 'hitPoints')} />
        
                    <label>Current Hit Points</label>
                    <input type="number" min="0" aria-label="Current Hit Points" value={currentHitPoints} onChange={onUpdateNumberField(setCurrentHitPoints, 'currentHitPoints')} />
        
                    <label>Max Hit Points</label>
                    <input type="number" min="0" aria-label="Max Hit Points" value={maxHitPoints} onChange={onUpdateNumberField(setMaxHitPoints, 'maxHitPoints')} />
                  </fieldset>
                </td>
              </tr>
            </tbody>
          </table>
        </>
      )
    },
    {
      id: 'skills',
      label: 'Skills',
      headerIcon: 'fa-wrench',
      headerTitle: 'Skills',
      content: (
        hasSkillGrid ? (
        <div className="skill-grid">
          {(KotOR.SWRuleSet.skills || []).map((skill) => (
            <div key={skill.id} className="skill-grid-item">
              <TextureCanvas texture={skill.icon} width={32} height={32} />
              <label>{skill.getName()}</label>
              <input
                type="number"
                min="0"
                aria-label={skill.getName()}
                value={skillList[skill.id] ?? 0}
                onChange={onUpdateNumberArrayField(setSkillList, skill.id, 'skillList')}
              />
            </div>
          ))}
        </div>
        ) : (
          <UTCGFFStructList
            listLabel="SkillList"
            addLabel="Add Rank"
            columns={UTC_SKILL_GFF_COLUMNS}
            rows={skillRanksToGffRows(skillList)}
            createRow={() => ({ Rank: 0 })}
            onChange={onSkillGffListChange}
          />
        )
      )
    },
    {
      id: 'advanced',
      label: 'Advanced',
      headerIcon: 'fa-gear',
      headerTitle: 'Advanced',
      content: (
        <>
          <table style={{width: '100%'}}>
            <tbody>
              <FormField label="Blueprint ResRef">
                <input type="text" disabled={true} value={templateResRef} />
              </FormField>
            </tbody>
          </table>

          <fieldset>
            <legend>Interface</legend>
            <table style={{width: '100%'}}>
              <tbody>
                <tr>
                  <td colSpan={2}><ForgeCheckbox label="Disarmable" value={disarmable} onChange={onUpdateForgeCheckboxField(setDisarmable, 'disarmable')} /></td>
                </tr>
                <tr>
                  <td colSpan={2}><ForgeCheckbox label="Plot" value={plot} onChange={onUpdateForgeCheckboxField(setPlot, 'plot')} /></td>
                </tr>
                <tr>
                  <td colSpan={2}><ForgeCheckbox label="No Permanent Death" value={noPermDeath} onChange={onUpdateForgeCheckboxField(setNoPermDeath, 'noPermDeath')} /></td>
                </tr>
                <tr>
                  <td colSpan={2}><ForgeCheckbox label="Is PC" value={isPC} onChange={onUpdateForgeCheckboxField(setIsPC, 'isPC')} /></td>
                </tr>
                <tr>
                  <td colSpan={2}><ForgeCheckbox label="Minimum 1 HP" value={min1HP} onChange={onUpdateForgeCheckboxField(setMin1HP, 'min1HP')} /></td>
                </tr>
                <FormField label="Subrace">
                  <UTCRuleIndexField
                      value={subraceIndex}
                      onChange={onUpdateNumberField(setSubraceIndex, 'subraceIndex')}
                      emptyTitle="subrace.2da not loaded"
                      options={(KotOR.SWRuleSet.subRaces || []).map((row) => ({ id: row.id, label: row.label }))}
                    />
                </FormField>
              </tbody>
            </table>
          </fieldset>

          <table style={{width: '100%'}}>
            <tbody>
              <tr>
                <td>
                  <fieldset>
                    <legend>Challenge Rating</legend>
                    <ForgeNumberField className="" aria-label="Challenge Rating" step="0.1" value={challengeRating} onCommit={onUpdateDecimalField(setChallengeRating, 'challengeRating')} />
                  </fieldset>
                </td>
                <td>
                  <fieldset>
                    <legend>Sound Set</legend>
                    <UTCRuleIndexField
                      label="Sound Set"
                      value={soundSetFile}
                      onChange={onUpdateNumberField(setSoundSetFile, 'soundSetFile')}
                      emptyTitle="soundset.2da not loaded"
                      options={(KotOR.SWRuleSet.soundSets || []).map((row) => ({ id: row.id, label: row.getName() }))}
                    />
                  </fieldset>
                </td>
              </tr>
              <tr>
                <td>
                  <fieldset>
                    <legend>Faction</legend>
                    <UTCRuleIndexField
                      label="Faction"
                      value={factionID}
                      onChange={onUpdateNumberField(setFactionID, 'factionID')}
                      emptyTitle="repute.2da not loaded"
                      options={(KotOR.SWRuleSet.factions || []).map((row) => ({ id: row.id, label: row.getName() }))}
                    />
                  </fieldset>
                </td>
                <td>
                  <fieldset>
                    <legend>Perception Range</legend>
                    <UTCRuleIndexField
                      label="Perception Range"
                      value={perceptionRange}
                      onChange={onUpdateNumberField(setPerceptionRange, 'perceptionRange')}
                      emptyTitle="ranges.2da not loaded"
                      options={(KotOR.SWRuleSet.ranges || []).filter((range) => range.getType() == 2).map((row) => ({ id: row.id, label: row.getName() }))}
                    />
                  </fieldset>
                </td>
              </tr>
            </tbody>
          </table>
        </>
      )
    },
    {
      id: 'feats',
      label: 'Feats',
      headerIcon: 'fa-trophy',
      headerTitle: 'Feats',
      content: (
        hasFeatGrid ? (
        <>
          <div className="feats">
            {feats.map((feat, index) => (
              <div 
                className="feat-row"
                key={`feat-${feat.id}`} 
              >
                <div className={`feat-icon ${featList.includes(feat.id) ? 'enabled' : 'disabled'}`} {...pressable(onFeatClick(feat.id), { label: feat.label, pressed: featList.includes(feat.id) })}>
                  <InfoBubble
                    content={feat.label}
                    position="right"
                  >
                    <TextureCanvas texture={feat.icon} width={32} height={32} />
                  </InfoBubble>
                </div>

                {feat.nextFeat ? (
                  <>
                    <div className="sep-icon">
                      <FontAwesomeIcon icon={faArrowRight} />
                    </div>
                    <div className={`feat-icon ${featList.includes(feat.nextFeat.id) ? 'enabled' : 'disabled'}`} {...pressable(onFeatClick(feat.nextFeat.id), { label: feat.nextFeat.label, pressed: featList.includes(feat.nextFeat.id) })}>
                      <InfoBubble
                        content={feat.nextFeat.label}
                        position="right"
                      >
                        <TextureCanvas texture={feat.nextFeat.icon} width={32} height={32} />
                      </InfoBubble>
                    </div>
                  </>
                ) : (
                <>
                  <div className="blank-icon" />
                  <div className="blank-icon" />
                </>)
                }

                {feat.nextFeat?.nextFeat ? (
                  <>
                    <div className="sep-icon">
                      <FontAwesomeIcon icon={faArrowRight} />
                    </div>
                    <div className={`feat-icon ${featList.includes(feat.nextFeat.nextFeat.id) ? 'enabled' : 'disabled'}`} {...pressable(onFeatClick(feat.nextFeat.nextFeat.id), { label: feat.nextFeat.nextFeat.label, pressed: featList.includes(feat.nextFeat.nextFeat.id) })}>
                      <InfoBubble
                        content={feat.nextFeat.nextFeat.label}
                        position="right"
                      >
                        <TextureCanvas texture={feat.nextFeat.nextFeat.icon} width={32} height={32} />
                      </InfoBubble>
                    </div>
                  </>
                ) : (
                <>
                  <div className="blank-icon" />
                  <div className="blank-icon" />
                </>)
                }
              </div>
            ))}
          </div>
        </>
        ) : (
          <UTCGFFStructList
            listLabel="FeatList"
            addLabel="Add Feat"
            columns={UTC_FEAT_GFF_COLUMNS}
            rows={featIdsToGffRows(featList)}
            createRow={() => ({ Feat: 0 })}
            onChange={onFeatGffListChange}
          />
        )
      )
    },
    {
      id: 'spells',
      label: 'Force Powers',
      headerIcon: 'fa-hand-sparkles',
      headerTitle: 'Force Powers',
      content: (
        hasSpellGrid ? (
        <>
          <div className="feats">
            {spells.map((spell, index) => (
              <div 
                className="feat-row"
                key={`feat-${spell.id}`} 
              >
                <div className={`feat-icon ${knownList0.find(s => s.spell == spell.id) ? 'enabled' : 'disabled'}`} {...pressable(onSpellClick(spell.id), { label: spell.label, pressed: knownList0.some(s => s.spell == spell.id) })}>
                  <InfoBubble
                    content={spell.label}
                    position="right"
                  >
                    <TextureCanvas texture={spell.iconresref} width={32} height={32} />
                  </InfoBubble>
                </div>

                {spell.nextSpell ? (
                  <>
                    <div className="sep-icon">
                      <FontAwesomeIcon icon={faArrowRight} />
                    </div>
                    <div className={`feat-icon ${knownList0.find(s => s.spell == spell.nextSpell.id) ? 'enabled' : 'disabled'}`} {...pressable(onSpellClick(spell.nextSpell.id), { label: spell.nextSpell.label, pressed: knownList0.some(s => s.spell == spell.nextSpell.id) })}>
                      <InfoBubble
                        content={spell.nextSpell.label}
                        position="right"
                      >
                        <TextureCanvas texture={spell.nextSpell.iconresref} width={32} height={32} />
                      </InfoBubble>
                    </div>
                  </>
                ) : (
                <>
                  <div className="blank-icon" />
                  <div className="blank-icon" />
                </>)
                }

                {spell.nextSpell?.nextSpell ? (
                  <>
                    <div className="sep-icon">
                      <FontAwesomeIcon icon={faArrowRight} />
                    </div>
                    <div className={`feat-icon ${knownList0.find(s => s.spell == spell.nextSpell.nextSpell.id) ? 'enabled' : 'disabled'}`} {...pressable(onSpellClick(spell.nextSpell.nextSpell.id), { label: spell.nextSpell.nextSpell.label, pressed: knownList0.some(s => s.spell == spell.nextSpell.nextSpell.id) })}>
                      <InfoBubble
                        content={spell.nextSpell.nextSpell.label}
                        position="right"
                      >
                        <TextureCanvas texture={spell.nextSpell.nextSpell.iconresref} width={32} height={32} />
                      </InfoBubble>
                    </div>
                  </>
                ) : (
                <>
                  <div className="blank-icon" />
                  <div className="blank-icon" />
                </>)
                }
              </div>
            ))}
          </div>
        </>
        ) : (
          <div>
            {classList.length > 1 ? (
              <label>
                ClassList index
                <input
                  type="number"
                  min={0}
                  max={Math.max(0, classList.length - 1)}
                  value={knownClassIndex}
                  onChange={(e) => {
                    const next = Math.min(Math.max(0, parseInt(e.target.value, 10) || 0), Math.max(0, classList.length - 1));
                    setKnownClassIndex(next);
                    setKnownList0(classList[next]?.knownList0 || []);
                  }}
                />
              </label>
            ) : null}
            <UTCGFFStructList
              listLabel="KnownList0"
              addLabel="Add Spell"
              columns={UTC_KNOWN_SPELL_GFF_COLUMNS}
              rows={knownList0}
              createRow={() => ({ spell: 0, spellMetaMagic: 0, spellFlags: 0 })}
              onChange={onKnownSpellGffListChange}
            />
          </div>
        )
      )
    },
    {
      id: 'class',
      label: 'Class',
      headerIcon: 'fa-user-graduate',
      headerTitle: 'Class',
      content: (
        hasClassOptions ? (
        <>
          {classList[0] && (
            <>
              <div>
                <label>Good Evil</label>
                <input type="range" min="0" max="100" aria-label="Good Evil" value={goodEvil} onChange={onUpdateNumberField(setGoodEvil, 'goodEvil')} />
                <span>{goodEvil}</span>
              </div>
              <div>
                <table>
                  <tbody>
                    <FormField label="Class">
                      <select className="form-select" value={creatureClass} onChange={onUpdateClassListField(setCreatureClass, 'class')}>
                          {classes.map((cls, index) => (
                            <option key={`class-${cls.id}`} value={cls.id}>{cls.label}</option>
                          ))}
                        </select>
                    </FormField>
                    <FormField label="Level">
                      <input type="number" min="0" value={creatureLevel} onChange={onUpdateClassListField(setCreatureLevel, 'level')} />
                    </FormField>
                  </tbody>
                </table>
              </div>
              </>
          )}
        </>
        ) : (
          <>
            <div>
              <label>Good Evil</label>
              <input type="range" min="0" max="100" aria-label="Good Evil" value={goodEvil} onChange={onUpdateNumberField(setGoodEvil, 'goodEvil')} />
              <span>{goodEvil}</span>
            </div>
            <UTCGFFStructList
              listLabel="ClassList"
              addLabel="Add Class"
              columns={UTC_CLASS_GFF_COLUMNS}
              rows={classList.map((entry) => ({ class: entry.class, level: entry.level }))}
              createRow={() => ({ class: 0, level: 1 })}
              onChange={onClassGffListChange}
            />
          </>
        )
      )
    },
    {
      id: 'abilities',
      label: 'Special Abilities',
      headerIcon: 'fa-star',
      headerTitle: 'Special Abilities',
      content: (
        hasAbilityGrid ? (
        <>
          <div className="feats">
            {specialAbilitiesList.map((specialAbility, index) => (
              <div 
                className="feat-row"
                key={`feat-${specialAbility.id}`} 
              >
                <div className={`feat-icon ${specialAbilities.find(s => s.spell == specialAbility.id) ? 'enabled' : 'disabled'}`} onClick={onSpecialAbilityClick(specialAbility.id)}>
                  <InfoBubble
                    content={specialAbility.label}
                    position="right"
                  >
                    <TextureCanvas texture={specialAbility.iconresref} width={32} height={32} />
                  </InfoBubble>
                </div>

                {specialAbility.nextSpell ? (
                  <>
                    <div className="sep-icon">
                      <FontAwesomeIcon icon={faArrowRight} />
                    </div>
                    <div className={`feat-icon ${specialAbilities.find(s => s.spell == specialAbility.nextSpell.id) ? 'enabled' : 'disabled'}`} onClick={onSpecialAbilityClick(specialAbility.nextSpell.id)}>
                      <InfoBubble
                        content={specialAbility.nextSpell.label}
                        position="right"
                      >
                        <TextureCanvas texture={specialAbility.nextSpell.iconresref} width={32} height={32} />
                      </InfoBubble>
                    </div>
                  </>
                ) : (
                <>
                  <div className="blank-icon" />
                  <div className="blank-icon" />
                </>)
                }

                {specialAbility.nextSpell?.nextSpell ? (
                  <>
                    <div className="sep-icon">
                      <FontAwesomeIcon icon={faArrowRight} />
                    </div>
                    <div className={`feat-icon ${specialAbilities.find(s => s.spell == specialAbility.nextSpell.nextSpell.id) ? 'enabled' : 'disabled'}`} onClick={onSpecialAbilityClick(specialAbility.nextSpell.nextSpell.id)}>
                      <InfoBubble
                        content={specialAbility.nextSpell.nextSpell.label}
                        position="right"
                      >
                        <TextureCanvas texture={specialAbility.nextSpell.nextSpell.iconresref} width={32} height={32} />
                      </InfoBubble>
                    </div>
                  </>
                ) : (
                <>
                  <div className="blank-icon" />
                  <div className="blank-icon" />
                </>)
                }
              </div>
            ))}
          </div>
        </>
        ) : (
          <UTCGFFStructList
            listLabel="SpecAbilityList"
            addLabel="Add Ability"
            columns={UTC_SPEC_ABILITY_GFF_COLUMNS}
            rows={specialAbilities}
            createRow={() => ({ spell: 0, spellCasterLevel: 1, spellFlags: 0 })}
            onChange={onSpecAbilityGffListChange}
          />
        )
      )
    },
    {
      id: 'scripts',
      label: 'Scripts',
      headerIcon: 'fa-file-code',
      headerTitle: 'Scripts',
      content: (
        <>
          <table style={{width: '100%'}}>
            <tbody>
              <FormField label="Attacked">
                <ScriptResRefInput value={scriptAttacked} onChange={onUpdateResRefField(setScriptAttacked, 'scriptAttacked')} />
              </FormField>
              <FormField label="Damaged">
                <ScriptResRefInput value={scriptDamaged} onChange={onUpdateResRefField(setScriptDamaged, 'scriptDamaged')} />
              </FormField>
              <FormField label="Death">
                <ScriptResRefInput value={scriptDeath} onChange={onUpdateResRefField(setScriptDeath, 'scriptDeath')} />
              </FormField>
              <FormField label="Dialogue">
                <ScriptResRefInput value={scriptDialogu} onChange={onUpdateResRefField(setScriptDialogu, 'scriptDialogu')} />
              </FormField>
              <FormField label="Disturbed">
                <ScriptResRefInput value={scriptDisturbed} onChange={onUpdateResRefField(setScriptDisturbed, 'scriptDisturbed')} />
              </FormField>
              <FormField label="End Dialogue">
                <ScriptResRefInput value={scriptEndDialogue} onChange={onUpdateResRefField(setScriptEndDialogue, 'scriptEndDialogue')} />
              </FormField>
              <FormField label="End Round">
                <ScriptResRefInput value={scriptEndRound} onChange={onUpdateResRefField(setScriptEndRound, 'scriptEndRound')} />
              </FormField>
              <FormField label="Heartbeat">
                <ScriptResRefInput value={scriptHeartbeat} onChange={onUpdateResRefField(setScriptHeartbeat, 'scriptHeartbeat')} />
              </FormField>
              <FormField label="On Blocked">
                <ScriptResRefInput value={scriptOnBlocked} onChange={onUpdateResRefField(setScriptOnBlocked, 'scriptOnBlocked')} />
              </FormField>
              <FormField label="On Notice">
                <ScriptResRefInput value={scriptOnNotice} onChange={onUpdateResRefField(setScriptOnNotice, 'scriptOnNotice')} />
              </FormField>
              <FormField label="Rested">
                <ScriptResRefInput value={scriptRested} onChange={onUpdateResRefField(setScriptRested, 'scriptRested')} />
              </FormField>
              <FormField label="Spawn">
                <ScriptResRefInput value={scriptSpawn} onChange={onUpdateResRefField(setScriptSpawn, 'scriptSpawn')} />
              </FormField>
              <FormField label="Spell At">
                <ScriptResRefInput value={scriptSpellAt} onChange={onUpdateResRefField(setScriptSpellAt, 'scriptSpellAt')} />
              </FormField>
              <FormField label="User Define">
                <ScriptResRefInput value={scriptUserDefined} onChange={onUpdateResRefField(setScriptUserDefined, 'scriptUserDefined')} />
              </FormField>
            </tbody>
          </table>
        </>
      )
    },
    {
      id: 'equipment',
      label: 'Equipment',
      headerIcon: 'fa-suitcase',
      headerTitle: 'Equipment',
      content: (
        <UTCEquipmentTab tab={tab} race={race} />
      )
    },
    {
      id: 'comments',
      label: 'Comments',
      headerIcon: 'fa-comment',
      headerTitle: 'Comments',
      content: (
        <>
          <textarea aria-label="Comments" value={comment} onChange={onUpdateCExoStringField(setComment, 'comment')} rows={5} />
        </>
      )
    }
  ];

  return (
    <SubTabHost
      tabs={tabs}
      defaultTab="basic"
      leftPanel={hasGameData ? <UI3DRendererView context={tab.ui3DRenderer} /> : undefined}
    />
  );

};