import { db } from '@barops/db';
import { pourEvents } from '@barops/db/schema/pos-events';
import { recipes, recipeIngredients } from '@barops/db/schema/recipes';
import { and, between, eq, inArray } from '@barops/db';

export interface SkuHistoryWindow {
  skuId: string;
  totalQuantity: number;
  days: number;
  dailyAverage: number;
}

export async function loadSkuHistory(params: {
  locationId: string;
  windowStart: Date;
  windowEnd: Date;
}): Promise<SkuHistoryWindow[]> {
  const sales = await db.query.pourEvents.findMany({
    where: and(
      eq(pourEvents.locationId, params.locationId),
      between(pourEvents.soldAt, params.windowStart, params.windowEnd),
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
    const qty = Number(sale.quantity);
    for (const ing of ingredientsByRecipe.get(recipe.id) ?? []) {
      totals.set(
        ing.skuId,
        (totals.get(ing.skuId) ?? 0) + Number(ing.quantityPerServing) * qty,
      );
    }
  }

  const days = Math.max(
    1,
    Math.round((params.windowEnd.getTime() - params.windowStart.getTime()) / 86_400_000),
  );

  return Array.from(totals.entries()).map(([skuId, totalQuantity]) => ({
    skuId,
    totalQuantity,
    days,
    dailyAverage: totalQuantity / days,
  }));
}
