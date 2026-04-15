import { db } from '@barops/db';
import { pourEvents } from '@barops/db/schema/pos-events';
import { recipes, recipeIngredients } from '@barops/db/schema/recipes';
import { skus } from '@barops/db/schema/catalog';
import { and, between, eq, inArray } from '@barops/db';

export interface TheoreticalUsage {
  skuId: string;
  quantity: number;
}

export async function computeTheoreticalUsage(params: {
  locationId: string;
  shiftStart: Date;
  shiftEnd: Date;
}): Promise<TheoreticalUsage[]> {
  const sales = await db.query.pourEvents.findMany({
    where: and(
      eq(pourEvents.locationId, params.locationId),
      between(pourEvents.soldAt, params.shiftStart, params.shiftEnd),
      eq(pourEvents.isVoided, false),
    ),
  });

  if (sales.length === 0) return [];

  const menuItemExternalIds = Array.from(new Set(sales.map((s) => s.menuItemExternalId)));
  const recipeRows = await db.query.recipes.findMany({
    where: and(
      eq(recipes.locationId, params.locationId),
      inArray(recipes.menuItemExternalId, menuItemExternalIds),
    ),
  });

  const recipeByMenuItem = new Map(recipeRows.map((r) => [r.menuItemExternalId, r]));
  const recipeIds = recipeRows.map((r) => r.id);

  const ingredients = recipeIds.length
    ? await db.query.recipeIngredients.findMany({
        where: inArray(recipeIngredients.recipeId, recipeIds),
      })
    : [];

  const ingredientsByRecipe = new Map<string, typeof ingredients>();
  for (const ing of ingredients) {
    const list = ingredientsByRecipe.get(ing.recipeId) ?? [];
    list.push(ing);
    ingredientsByRecipe.set(ing.recipeId, list);
  }

  const totals = new Map<string, number>();
  for (const sale of sales) {
    const recipe = recipeByMenuItem.get(sale.menuItemExternalId);
    if (!recipe) continue;
    const ings = ingredientsByRecipe.get(recipe.id) ?? [];
    const qty = Number(sale.quantity);
    for (const ing of ings) {
      const pour = Number(ing.quantityPerServing) * qty;
      totals.set(ing.skuId, (totals.get(ing.skuId) ?? 0) + pour);
    }
  }

  return Array.from(totals.entries()).map(([skuId, quantity]) => ({ skuId, quantity }));
}

export async function resolveSkusById(skuIds: string[]) {
  if (skuIds.length === 0) return new Map<string, { id: string; name: string; unit: string }>();
  const rows = await db.query.skus.findMany({ where: inArray(skus.id, skuIds) });
  return new Map(rows.map((r) => [r.id, { id: r.id, name: r.name, unit: r.unit }]));
}
