import { db } from '@barops/db';
import { recipes, recipeIngredients } from '@barops/db/schema/recipes';
import { supplierCatalog } from '@barops/db/schema/suppliers';
import { supplierSkuLinks } from '@barops/db/schema/catalog';
import { and, eq, inArray } from '@barops/db';

export interface MenuItemCost {
  menuItemId: string;
  menuItemName: string;
  menuItemExternalId: string;
  ingredientCostCents: number;
}

export async function computeIngredientCosts(params: {
  locationId: string;
}): Promise<Map<string, MenuItemCost>> {
  const recipeRows = await db.query.recipes.findMany({
    where: eq(recipes.locationId, params.locationId),
  });
  if (recipeRows.length === 0) return new Map();

  const recipeIds = recipeRows.map((r) => r.id);
  const ingredients = await db.query.recipeIngredients.findMany({
    where: inArray(recipeIngredients.recipeId, recipeIds),
  });

  const skuIds = Array.from(new Set(ingredients.map((i) => i.skuId)));
  const links = skuIds.length
    ? await db.query.supplierSkuLinks.findMany({
        where: inArray(supplierSkuLinks.skuId, skuIds),
      })
    : [];

  const supplierSkus = Array.from(new Set(links.map((l) => l.supplierSku)));
  const supplierIds = Array.from(new Set(links.map((l) => l.supplierId)));

  const catalogRows =
    supplierSkus.length && supplierIds.length
      ? await db.query.supplierCatalog.findMany({
          where: and(
            inArray(supplierCatalog.supplierId, supplierIds),
            inArray(supplierCatalog.supplierSku, supplierSkus),
            eq(supplierCatalog.isActive, true),
          ),
        })
      : [];

  const costPerUnitBySku = new Map<string, number>();
  for (const link of links) {
    const matches = catalogRows.filter(
      (c) => c.supplierId === link.supplierId && c.supplierSku === link.supplierSku,
    );
    for (const c of matches) {
      const unitsPerCase = Math.max(c.unitsPerCase, 1);
      const packSize = Math.max(Number(c.packSize), 1);
      const perUnit = c.casePriceCents / (unitsPerCase * packSize);
      const existing = costPerUnitBySku.get(link.skuId);
      if (existing === undefined || perUnit < existing) {
        costPerUnitBySku.set(link.skuId, perUnit);
      }
    }
  }

  const ingredientsByRecipe = new Map<string, typeof ingredients>();
  for (const ing of ingredients) {
    const list = ingredientsByRecipe.get(ing.recipeId) ?? [];
    list.push(ing);
    ingredientsByRecipe.set(ing.recipeId, list);
  }

  const result = new Map<string, MenuItemCost>();
  for (const recipe of recipeRows) {
    let costCents = 0;
    for (const ing of ingredientsByRecipe.get(recipe.id) ?? []) {
      const perUnit = costPerUnitBySku.get(ing.skuId) ?? 0;
      costCents += perUnit * Number(ing.quantityPerServing);
    }
    result.set(recipe.menuItemId, {
      menuItemId: recipe.menuItemId,
      menuItemName: recipe.menuItemName,
      menuItemExternalId: recipe.menuItemExternalId,
      ingredientCostCents: Math.round(costCents),
    });
  }

  return result;
}
