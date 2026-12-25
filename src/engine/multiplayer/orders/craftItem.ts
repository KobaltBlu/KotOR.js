import {
  chemicalCreateCost, componentPieceValue, craftBreakdownValue, craftSkillFactor, itemCreateAlignBucket, itemCreateRecipeVisible,
  readChemicalCreateRows, readItemCreateRows, SKILL_REPAIR, SKILL_TREAT_INJURY, treatInjuryDiscountFactor,
} from "@engine/games/tslCrafting";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";
import { OrderRefused } from "@engine/multiplayer/orders/OrderRefused";
import { GameState } from "@engine/runtime/GameState";

export enum CraftKind {
  Chemicals = 0,
  Components = 1,
}

function tableRows(name: string): unknown[] {
  const table = GameState.TwoDAManager.datatables.get(name);
  return table ? Array.from({ length: table.RowCount ?? Object.keys(table.rows).length }, (_, i) => table.rows[i]) : [];
}

const worth = (kind: CraftKind, item: Item) =>
  kind === CraftKind.Chemicals ? chemicalCreateCost(item.getGoldPieceValue()) : componentPieceValue(item.getGoldPieceValue());

const COUNTS = { [CraftKind.Chemicals]: 'ChemicalCount', [CraftKind.Components]: 'ComponentCount' } as const;

/** Makes a recipe out of the party's chemicals or components. `table` stands in for the usual component recipes. */
export function craftItem(creature: Creature, kind: CraftKind, row: number, table = ''): void {
  const { PartyManager } = GameState;
  const recipes = kind === CraftKind.Chemicals ? readChemicalCreateRows(tableRows('chemicalcreate')) : readItemCreateRows(tableRows(table || 'itemcreate'));
  const recipe = recipes.find((r) => r.rowIndex === row);
  const rank = (skill: number) => creature.getSkillRank(skill) | 0;
  if(!recipe) throw new OrderRefused('There is no such recipe');
  if(rank(recipe.baseSkill) < (recipe.skill ?? recipe.skillLevel)) throw new OrderRefused('Your skill is too low to make that');
  if(kind === CraftKind.Components
    && !itemCreateRecipeVisible(recipe, recipe.group, rank, creature.getTotalClassLevel(), itemCreateAlignBucket(creature.getGoodEvil()))){
    throw new OrderRefused('You can\'t make that');
  }
  const item = GameState.Module.Area.Item.FromResRef(recipe.label);
  if(!item) throw new OrderRefused('That can\'t be made');
  item.initProperties();
  const cost = worth(kind, item);
  if(cost > PartyManager[COUNTS[kind]]) throw new OrderRefused('The party doesn\'t have enough to make that');
  PartyManager[COUNTS[kind]] -= cost;
  GameState.InventoryManager.addItem(item);
}

export function breakDownItem(creature: Creature, kind: CraftKind, item: Item): void {
  const recipe = readChemicalCreateRows(tableRows('chemicalcreate')).find((r) => r.label.toLowerCase() === item.getTag().toLowerCase());
  const breaks = kind === CraftKind.Chemicals ? !!recipe && recipe.group !== 5 : !recipe;
  if(!breaks || !item.getGoldPieceValue()) throw new OrderRefused('That can\'t be broken down here');
  if([0, 1, 2, 3, 4, 5].some((slot) => item.getUpgradeSlot(slot) >= 0)) throw new OrderRefused('Take its upgrades out first');
  const factor = kind === CraftKind.Chemicals
    ? treatInjuryDiscountFactor(creature.getSkillRank(SKILL_TREAT_INJURY)) : craftSkillFactor(creature.getSkillRank(SKILL_REPAIR));
  GameState.PartyManager[COUNTS[kind]] += craftBreakdownValue(worth(kind, item), factor);
  GameState.InventoryManager.removeItem(item, 1);
}
