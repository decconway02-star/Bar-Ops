import { db } from '@barops/db';
import { varianceRecords } from '@barops/db/schema/variance';
import { recipes, recipeIngredients } from '@barops/db/schema/recipes';
import { and, eq, gte, inArray } from '@barops/db';

export async function loadMenuItemVariancePct(params: {
  locationId: string;
  sinceDays: number;
  now?: Date;
}): Promise<Map<string, number>> {
  const since = new Date((params.now ?? new Date()).getTime() - params.sinceDays * 86_400_000);

  const varianceRows = await db.query.varianceRecords.findMany({
    where: and(
      eq(varianceRecords.locationId, params.locationId),
      gte(varianceRecords.shiftStart, since),
    ),
  });
  if (varianceRows.length === 0) return new Map();

  const bySku = new Map<string, { theoretical: number; actual: number }>();
  for (const row of varianceRows) {
    const agg = bySku.get(row.skuId) ?? { theoretical: 0, actual: 0 };
    agg.theoretical += Number(row.theoreticalUsage);
    agg.actual += Number(row.actualUsage);
    bySku.set(row.skuId, agg);
  }

  const recipeRows = await db.query.recipes.findMany({
    where: eq(recipes.locationId, params.locationId),
  });
  if (recipeRows.length === 0) return new Map();

  const ings = await db.query.recipeIngredients.findMany({
    where: inArray(
      recipeIngredients.recipeId,
      recipeRows.map((r) => r.id),
    ),
  });

  const ingredientsByRecipe = new Map<string, typeof ings>();
  for (const ing of ings) {
    const list = ingredientsByRecipe.get(ing.recipeId) ?? [];
    list.push(ing);
    ingredientsByRecipe.set(ing.recipeId, list);
  }

  const byMenuItem = new Map<string, number>();
  for (const recipe of recipeRows) {
    const recipeIngs = ingredientsByRecipe.get(recipe.id) ?? [];
    if (recipeIngs.length === 0) continue;

    let pctSum = 0;
    let counted = 0;
    for (const ing of recipeIngs) {
      const agg = bySku.get(ing.skuId);
      if (!agg || agg.theoretical <= 0) continue;
      const pct = (agg.actual - agg.theoretical) / agg.theoretical;
      pctSum += pct;
      counted++;
    }
    if (counted > 0) {
      byMenuItem.set(recipe.menuItemId, pctSum / counted);
    }
  }

  return byMenuItem;
}
