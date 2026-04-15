import { db } from '@barops/db';
import { skus, supplierSkuLinks } from '@barops/db/schema/catalog';
import { inventoryItems } from '@barops/db/schema/inventory';
import { demandForecasts } from '@barops/db/schema/forecasts';
import { reorderRecommendations } from '@barops/db/schema/reorders';
import { and, desc, eq, inArray } from '@barops/db';
import {
  reorderRecommendationSchema,
  type ReorderRecommendation,
  type ReorderUrgency,
} from '@barops/shared/validators/reorder';
import { loadVarianceAdjustments } from './variance-adjustment';
import { loadSupplierOptionsForSkus, pickPreferredSupplier } from './supplier-selection';

const URGENCY_RANK: Record<ReorderUrgency, number> = {
  routine: 0,
  elevated: 1,
  urgent: 2,
  stockout_risk: 3,
};

export function scoreUrgency(params: {
  onHand: number;
  parLevel: number;
  daysUntilStockout: number;
  leadTimeDays: number;
}): ReorderUrgency {
  if (params.daysUntilStockout <= params.leadTimeDays) return 'stockout_risk';
  if (params.daysUntilStockout <= params.leadTimeDays + 2) return 'urgent';
  if (params.onHand < params.parLevel) return 'elevated';
  return 'routine';
}

export async function generateReorderRecommendations(params: {
  locationId: string;
  horizon: '7d' | '14d';
  now?: Date;
}): Promise<ReorderRecommendation[]> {
  const now = params.now ?? new Date();
  const horizonDays = params.horizon === '7d' ? 7 : 14;

  const items = await db.query.inventoryItems.findMany({
    where: eq(inventoryItems.locationId, params.locationId),
  });
  if (items.length === 0) return [];

  const skuIds = Array.from(new Set(items.map((i) => i.skuId)));
  const skuRows = await db.query.skus.findMany({ where: inArray(skus.id, skuIds) });
  const skuById = new Map(skuRows.map((s) => [s.id, s]));

  const forecastRows = await db.query.demandForecasts.findMany({
    where: and(
      eq(demandForecasts.locationId, params.locationId),
      eq(demandForecasts.horizon, params.horizon),
      inArray(demandForecasts.skuId, skuIds),
    ),
    orderBy: [desc(demandForecasts.generatedAt)],
  });
  const latestForecastBySku = new Map<string, (typeof forecastRows)[number]>();
  for (const row of forecastRows) {
    if (!latestForecastBySku.has(row.skuId)) latestForecastBySku.set(row.skuId, row);
  }

  const links = await db.query.supplierSkuLinks.findMany({
    where: inArray(supplierSkuLinks.skuId, skuIds),
  });
  const linksBySku = new Map<string, { supplierIds: string[]; supplierSkus: string[] }>();
  for (const link of links) {
    const existing = linksBySku.get(link.skuId) ?? { supplierIds: [], supplierSkus: [] };
    existing.supplierIds.push(link.supplierId);
    existing.supplierSkus.push(link.supplierSku);
    linksBySku.set(link.skuId, existing);
  }
  const supplierOptionsBySku = await loadSupplierOptionsForSkus(linksBySku);

  const varianceAdjustments = await loadVarianceAdjustments({
    locationId: params.locationId,
    sinceDays: 14,
    now,
  });

  const onHandBySku = new Map<string, number>();
  for (const item of items) {
    onHandBySku.set(item.skuId, (onHandBySku.get(item.skuId) ?? 0) + Number(item.onHandQuantity));
  }

  const recommendations: ReorderRecommendation[] = [];

  for (const skuId of skuIds) {
    const sku = skuById.get(skuId);
    if (!sku) continue;

    const onHand = onHandBySku.get(skuId) ?? 0;
    const parLevel = Number(sku.parLevel ?? 0);
    const forecast = latestForecastBySku.get(skuId);
    const baselineDaily = forecast ? Number(forecast.dailyAverage) : 0;
    const varianceAdj = varianceAdjustments.get(skuId) ?? 0;
    const projectedDailyUsage = baselineDaily * (1 + varianceAdj);

    const supplierOptions = supplierOptionsBySku.get(skuId) ?? [];
    const preferred = pickPreferredSupplier(supplierOptions);
    const leadTimeDays = preferred?.leadTimeDays ?? Number(sku.defaultLeadTimeDays ?? 3);

    const daysUntilStockout = projectedDailyUsage > 0 ? onHand / projectedDailyUsage : Infinity;

    const coverageDays = horizonDays + leadTimeDays;
    const targetQuantity = Math.max(projectedDailyUsage * coverageDays, parLevel);
    const rawNeeded = Math.max(0, targetQuantity - onHand);

    if (rawNeeded <= 0 && onHand >= parLevel) continue;

    let recommendedUnitQuantity = rawNeeded;
    let recommendedCaseQuantity = 0;
    let estimatedCostCents = 0;

    if (preferred) {
      const unitsPerCase = Math.max(preferred.unitsPerCase, 1);
      const casesNeeded = Math.max(
        Math.ceil(rawNeeded / unitsPerCase),
        preferred.minimumOrderQuantity,
      );
      recommendedCaseQuantity = casesNeeded;
      recommendedUnitQuantity = casesNeeded * unitsPerCase;
      estimatedCostCents = casesNeeded * preferred.casePriceCents;
    }

    const urgency = scoreUrgency({
      onHand,
      parLevel,
      daysUntilStockout,
      leadTimeDays,
    });

    const reasonParts: string[] = [];
    reasonParts.push(
      `On-hand ${onHand.toFixed(2)} ${sku.unit}, projected daily ${projectedDailyUsage.toFixed(
        2,
      )} ${sku.unit}`,
    );
    reasonParts.push(`~${Number.isFinite(daysUntilStockout) ? daysUntilStockout.toFixed(1) : '∞'} days of cover`);
    reasonParts.push(`${horizonDays}d horizon + ${leadTimeDays}d lead time`);
    if (Math.abs(varianceAdj) >= 0.02) {
      reasonParts.push(`variance adj ${(varianceAdj * 100).toFixed(1)}%`);
    }

    const recommendation: ReorderRecommendation = {
      locationId: params.locationId,
      skuId,
      skuName: sku.name,
      onHandQuantity: onHand,
      parLevel,
      projectedDailyUsage,
      daysUntilStockout: Number.isFinite(daysUntilStockout) ? daysUntilStockout : 9999,
      leadTimeDays,
      recommendedUnitQuantity,
      recommendedCaseQuantity,
      estimatedCostCents,
      preferredSupplierId: preferred?.supplierId ?? null,
      preferredSupplierCatalogId: preferred?.catalogId ?? null,
      varianceAdjustmentPct: varianceAdj,
      urgency,
      reason: reasonParts.join(' · '),
      generatedAt: now,
    };

    recommendations.push(reorderRecommendationSchema.parse(recommendation));
  }

  for (const rec of recommendations) {
    await db
      .insert(reorderRecommendations)
      .values({
        locationId: rec.locationId,
        skuId: rec.skuId,
        horizon: params.horizon,
        onHandQuantity: rec.onHandQuantity.toString(),
        parLevel: rec.parLevel.toString(),
        projectedDailyUsage: rec.projectedDailyUsage.toString(),
        daysUntilStockout: rec.daysUntilStockout.toString(),
        leadTimeDays: rec.leadTimeDays,
        recommendedUnitQuantity: rec.recommendedUnitQuantity.toString(),
        recommendedCaseQuantity: rec.recommendedCaseQuantity,
        estimatedCostCents: rec.estimatedCostCents,
        preferredSupplierId: rec.preferredSupplierId,
        preferredSupplierCatalogId: rec.preferredSupplierCatalogId,
        varianceAdjustmentPct: rec.varianceAdjustmentPct.toString(),
        urgency: rec.urgency,
        reason: rec.reason,
        generatedAt: rec.generatedAt,
      })
      .onConflictDoUpdate({
        target: [
          reorderRecommendations.locationId,
          reorderRecommendations.skuId,
          reorderRecommendations.horizon,
        ],
        set: {
          onHandQuantity: rec.onHandQuantity.toString(),
          parLevel: rec.parLevel.toString(),
          projectedDailyUsage: rec.projectedDailyUsage.toString(),
          daysUntilStockout: rec.daysUntilStockout.toString(),
          leadTimeDays: rec.leadTimeDays,
          recommendedUnitQuantity: rec.recommendedUnitQuantity.toString(),
          recommendedCaseQuantity: rec.recommendedCaseQuantity,
          estimatedCostCents: rec.estimatedCostCents,
          preferredSupplierId: rec.preferredSupplierId,
          preferredSupplierCatalogId: rec.preferredSupplierCatalogId,
          varianceAdjustmentPct: rec.varianceAdjustmentPct.toString(),
          urgency: rec.urgency,
          reason: rec.reason,
          generatedAt: rec.generatedAt,
        },
      });
  }

  recommendations.sort((a, b) => URGENCY_RANK[b.urgency] - URGENCY_RANK[a.urgency]);
  return recommendations;
}

export function filterByMinUrgency(
  recs: ReorderRecommendation[],
  minUrgency?: ReorderUrgency,
): ReorderRecommendation[] {
  if (!minUrgency) return recs;
  const threshold = URGENCY_RANK[minUrgency];
  return recs.filter((r) => URGENCY_RANK[r.urgency] >= threshold);
}
