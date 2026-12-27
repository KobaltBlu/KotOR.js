import { GameState } from "@engine/runtime/GameState";
import { ModuleItemCostTable } from "@core/enums/module/ModuleItemCostTable";
import { resolveDamageBonusFromRow } from "@engine/combat/damageBonus";
import { SWItemPropsDef } from "@engine/rules/SWItemPropsDef";
import { SWCostTable } from "@engine/rules/SWCostTable";
import { TwoDAObject } from "@core/resource/TwoDAObject";
import { ItemPropertySerializer } from "@engine/module/serialization/ItemPropertySerializer";

/** Property types both games keep in the active (activatable) list; every other type is passive. */
const ACTIVE_PROPERTY_TYPES = new Set([10, 37, 46, 53]);

export function isActiveProperty(propertyName: number): boolean {
  return ACTIVE_PROPERTY_TYPES.has(propertyName);
}

class SWSubTypeBase {
  id: number;
  name: number;
  label: string;

  getName(){
    return this.name != -1 ? GameState.TLKManager.GetStringById(this.name).Value : this.label;
  }

  static From2DA(row: any = {}){
    const subType = new SWSubTypeBase();
    subType.id = TwoDAObject.normalizeValue(row.__index, 'number', -1);
    subType.name = TwoDAObject.normalizeValue(row.name, 'number', -1);
    subType.label = TwoDAObject.normalizeValue(row.label, 'string', '');
    return subType;
  }
}

export class ItemProperty {
  template: any;
  item: any;
  propertyName: number;
  subType: number;
  costTable: number;
  costValue: number;
  upgradeType: number;
  param1: number;
  param1Value: number;
  chanceAppear: number;
  usesPerDay: number;
  useable: number;
  /** TSL PropUpgrade: slot + 1 of the upgrade component that added this property, or -1. */
  propUpgrade: number = -1;

  propertyDefinition: SWItemPropsDef;
  subTypeDefinition: SWSubTypeBase;
  costTableLookupDefinition: SWCostTable;
  costTableDefinition: any;

  constructor(template: any, item: any){
    this.template = template;
    this.item = item;
    this.initProperties();

    //Load the property definition
    this.propertyDefinition = GameState.SWRuleSet.itemPropsDef[this.propertyName];
    if(!this.propertyDefinition){
      console.error(`Invalid Item Property: ${this.propertyName}`);
    }

    //Load the sub type definition
    if(this.propertyDefinition?.hasSubType()){
      const subTypeDef = GameState.TwoDAManager.datatables.get(this.propertyDefinition.subtyperesref.toLowerCase());
      if(subTypeDef){
        const row = subTypeDef.rows[this.subType];
        if(!row){
          console.error(`Invalid Item Property Sub Type: ${this.subType}`);
        }
        this.subTypeDefinition = SWSubTypeBase.From2DA(row);
      }else{
        console.error(`Invalid Item Property Sub Type: ${this.propertyDefinition.subtyperesref}`);
      }
    }

    //Load the cost table definition
    this.costTableLookupDefinition = GameState.SWRuleSet.costTables[this.costTable];
    if(!this.costTableLookupDefinition && this.costTable > -1){
      console.error(`Invalid Item Property Cost Table: ${this.costTable}`);
    }else{
      const costTable = GameState.TwoDAManager.datatables.get(this.costTableLookupDefinition.name.toLowerCase());
      this.costTableDefinition = costTable;
    }
  }

  getProperty():SWItemPropsDef{
    return this.propertyDefinition;
  }

  getPropertyName(){
    const property = this.getProperty();
    if(!property){
      return new Error(`Invalid Item Property`);
    }
    return property.getName();
  }

  getSubType(){
    return this.subTypeDefinition;
  }

  getSubtypeName(){
    return this.subTypeDefinition?.getName() || '';
  }

  getCostTable() {
    if(this.costTableDefinition){
      return this.costTableDefinition;
    }
    throw new Error('Unable to locate costTable');
  }

  getCostTableRow(){
    return this.costTableDefinition?.rows[this.costValue];
  }

  //Determine if the property requires an upgrade to use, or if it is always useable.
  // GFF BYTE 255 = "none" (same sentinel as UpgradeSlot* / save path -1↔255).
  // usable==0 (DecrementUses) also blocks.
  isUseable(){
    // Only activatable properties use Useable. Passive ones are applied on
    // equip whatever it holds (stock K1 and TSL items store 0 there).
    const passive = !ACTIVE_PROPERTY_TYPES.has(this.propertyName);
    if(this.useable === 0 && !passive){
      return false;
    }
    const upgradeType = this.upgradeType;
    if(upgradeType == null || upgradeType < 0 || upgradeType === 255){
      return true;
    }
    const upgrade_flag = (1 << upgradeType);
    return ((this.item.upgrades & upgrade_flag) == upgrade_flag);
  }

  is(property: any, subType: any = undefined){
    if(typeof property != 'undefined' && typeof subType != 'undefined'){
      return this.propertyName == property && this.subType == subType;
    }else{
      return this.propertyName == property;
    }
  }

  costTableRandomCheck(){
    let costTable = this.getCostTable();
    //Random Cost Check
    if(this.costValue == 0){
      let rowCount = costTable.rows.length - 1;
      let randomCostValue = (Math.floor(Math.random() * rowCount) + 1); 
      return costTable.rows[randomCostValue];
    }
    return this.getCostTableRow();
  }

  getValue(){
    let costTable = this.getCostTable();
    let costTableRow = this.getCostTableRow();
    if(costTableRow){
      switch(this.costTable){
        case ModuleItemCostTable.Base1:

        break;
        case ModuleItemCostTable.Bonus:
          //Random Cost Check
          costTableRow = this.costTableRandomCheck();

          return parseInt(costTableRow.value);
        break;
        case ModuleItemCostTable.Melee:
          //Random Cost Check
          costTableRow = this.costTableRandomCheck();

          return parseInt(costTableRow.value);
        break;
        case ModuleItemCostTable.SpellUse:
          //Random Cost Check
          costTableRow = this.costTableRandomCheck();

        break;
        case ModuleItemCostTable.Damage:
          //Random Cost Check
          costTableRow = this.costTableRandomCheck();
          return resolveDamageBonusFromRow(costTableRow);
        break;
        case ModuleItemCostTable.Immune:
          //Random Cost Check
          costTableRow = this.costTableRandomCheck();
          return parseInt(costTableRow.value);
        break;
        case ModuleItemCostTable.DamageSoak:
          //Random Cost Check
          costTableRow = this.costTableRandomCheck();
          return parseInt(costTableRow.amount);
        break;
        case ModuleItemCostTable.DamageResist:
          //Random Cost Check
          costTableRow = this.costTableRandomCheck();
          return parseInt(costTableRow.amount);
        break;
        case ModuleItemCostTable.Negative_Modifiers:
          return parseInt(this.costTableRandomCheck().value);
        case ModuleItemCostTable.DancingScimitar:
          //Random Cost Check
          costTableRow = this.costTableRandomCheck();

        break;
        case ModuleItemCostTable.Slots:
          
        break;
        case ModuleItemCostTable.Monster_Cost:
          //Random Cost Check
          costTableRow = this.costTableRandomCheck();
          return resolveDamageBonusFromRow(costTableRow);
        break;

      }
    }

    return 0;
  }

  initProperties(){
    if(this.template.RootNode.hasField('PropertyName'))
      this.propertyName = this.template.RootNode.getFieldByLabel('PropertyName').getValue();
    
    if(this.template.RootNode.hasField('Subtype'))
      this.subType = this.template.RootNode.getFieldByLabel('Subtype').getValue();

    if(this.template.RootNode.hasField('CostTable'))
      this.costTable = this.template.RootNode.getFieldByLabel('CostTable').getValue();

    if(this.template.RootNode.hasField('CostValue'))
      this.costValue = this.template.RootNode.getFieldByLabel('CostValue').getValue();

    if(this.template.RootNode.hasField('Param1'))
      this.param1 = this.template.RootNode.getFieldByLabel('Param1').getValue();

    if(this.template.RootNode.hasField('Param1Value'))
      this.param1Value = this.template.RootNode.getFieldByLabel('Param1Value').getValue();

    if(this.template.RootNode.hasField('ChanceAppear'))
      this.chanceAppear = this.template.RootNode.getFieldByLabel('ChanceAppear').getValue();

    // Both games default a missing UsesPerDay to 255 (unlimited), and a missing
    // Useable to 1 on active properties and 0 on passive ones. Stock medpacs
    // ship CastSpell rows without these fields; leaving them unset let a later
    // save write 0 and drop the item from the personal action bar.
    this.usesPerDay = this.template.RootNode.hasField('UsesPerDay')
      ? this.template.RootNode.getFieldByLabel('UsesPerDay').getValue()
      : 255;

    this.useable = this.template.RootNode.hasField('Useable')
      ? this.template.RootNode.getFieldByLabel('Useable').getValue()
      : (ACTIVE_PROPERTY_TYPES.has(this.propertyName) ? 1 : 0);

    if(this.template.RootNode.hasField('UpgradeType')){
      const v = this.template.RootNode.getFieldByLabel('UpgradeType').getValue();
      // GFF BYTE 255 = none (mirrors UpgradeSlot* load normalization)
      this.upgradeType = (v === 255 ? -1 : v);
    }else if(typeof this.upgradeType !== 'number'){
      this.upgradeType = -1;
    }

    if(this.template.RootNode.hasField('PropUpgrade')){
      const v = this.template.RootNode.getFieldByLabel('PropUpgrade').getValue();
      this.propUpgrade = (v === 255 || v === 0xffff ? -1 : v);
    }
  }

  save(){
    return ItemPropertySerializer.serialize(this);
  }

}