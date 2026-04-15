import { db } from '@barops/db';
import { reorderRecommendations } from '@barops/db/schema/reorders';
import { skus } from '@barops/db/schema/catalog';
import { supplierCatalog } from '@barops/db/schema/suppliers';
import { and, eq, inArray } from '@barops/db';
import type { PoLineItem } from '@barops/shared/validators/purchase-order';

export interface BuiltPurchaseOrder {
  supplierId: string;
  lines: PoLineItem[];
  subtotalCents: number;
  recommendationIds: string[];
}

export async function buildPurchaseOrderFromRecommendations(params: {
  locationId: string;
  supplierId: string;
  recommendationIds: string[];
}): Promise<BuiltPurchaseOrder> {
  const recs = await db.query.reorderRecommendations.findMany({
    where: and(
      eq(reorderRecommendations.locationId, params.locationId),
      inArray(reorderRecommendations.id, params.recommendationIds),
    ),
  });

  if (recs.length === 0) {
    throw new Error('no recommendations found for purchase order');
  }

  const filtered = recs.filter(
    (r) => r.preferredSupplierId === params.supplierId && r.preferredSupplierCatalogId !== null,
  );
  if (filtered.length === 0) {
    throw new Error(`no recommendations match supplier ${params.supplierId}`);
  }

  const skuRows = await db.query.skus.findMany({
    where: inArray(
      skus.id,
      filtered.map((r) => r.skuId),
    ),
  });
  const skuById = new Map(skuRows.map((s) => [s.id, s]));

  const catalogRows = await db.query.supplierCatalog.findMany({
    where: inArray(
      supplierCatalog.id,
      filtered.map((r) => r.preferredSupplierCatalogId!).filter(Boolean),
    ),
  });
  const catalogById = new Map(catalogRows.map((c) => [c.id, c]));

  const lines: PoLineItem[] = [];
  let subtotalCents = 0;

  for (const rec of filtered) {
    const sku = skuById.get(rec.skuId);
    const catalog = catalogById.get(rec.preferredSupplierCatalogId!);
    if (!sku || !catalog) continue;

    const caseQty = rec.recommendedCaseQuantity;
    const unitQty = Number(rec.recommendedUnitQuantity);
    const lineTotal = caseQty * catalog.casePriceCents;

    lines.push({
      skuId: rec.skuId,
      skuName: sku.name,
      supplierSku: catalog.supplierSku,
      caseQuantity: caseQty,
      unitQuantity: unitQty,
      unitPriceCents: catalog.unitPriceCents,
      casePriceCents: catalog.casePriceCents,
      lineTotalCents: lineTotal,
    });
    subtotalCents += lineTotal;
  }

  return {
    supplierId: params.supplierId,
    lines,
    subtotalCents,
    recommendationIds: filtered.map((r) => r.id),
  };
}
