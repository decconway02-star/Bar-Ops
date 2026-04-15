import { db } from '@barops/db';
import { varianceRecords } from '@barops/db/schema/variance';
import { pourEvents } from '@barops/db/schema/pos-events';
import { purchaseOrders, purchaseOrderLines } from '@barops/db/schema/reorders';
import { pricingActions } from '@barops/db/schema/pricing';
import { suppliers } from '@barops/db/schema/suppliers';
import { skus as skusTable } from '@barops/db/schema/catalog';
import { and, between, eq, inArray } from '@barops/db';

const DAY_MS = 86_400_000;

export interface CollectedVariance {
  skuId: string;
  skuName: string;
  baselinePct: number;
  currentPct: number;
  deltaPct: number;
  savingsCents: number;
  baselineAbs: number;
  currentAbs: number;
}

export async function collectVarianceWindow(params: {
  locationId: string;
  periodStart: Date;
  periodEnd: Date;
}): Promise<{
  lines: CollectedVariance[];
  baselinePct: number;
  currentPct: number;
  totalSavingsCents: number;
}> {
  const baselineStart = new Date(params.periodStart.getTime() - 30 * DAY_MS);
  const baselineEnd = params.periodStart;

  const [baseline, current] = await Promise.all([
    db.query.varianceRecords.findMany({
      where: and(
        eq(varianceRecords.locationId, params.locationId),
        between(varianceRecords.shiftStart, baselineStart, baselineEnd),
      ),
    }),
    db.query.varianceRecords.findMany({
      where: and(
        eq(varianceRecords.locationId, params.locationId),
        between(varianceRecords.shiftStart, params.periodStart, params.periodEnd),
      ),
    }),
  ]);

  const baselineBySku = aggregateBySku(baseline);
  const currentBySku = aggregateBySku(current);

  const allSkus = new Set([...baselineBySku.keys(), ...currentBySku.keys()]);
  if (allSkus.size === 0) {
    return { lines: [], baselinePct: 0, currentPct: 0, totalSavingsCents: 0 };
  }

  const skuRows = await db.query.skus.findMany({
    where: inArray(skusTable.id, Array.from(allSkus)),
  });
  const skuById = new Map(skuRows.map((s) => [s.id, s]));

  const lines: CollectedVariance[] = [];
  let totalBaselineAbs = 0;
  let totalCurrentAbs = 0;
  let totalSavingsCents = 0;

  for (const skuId of allSkus) {
    const baseAgg = baselineBySku.get(skuId);
    const curAgg = currentBySku.get(skuId);
    if (!baseAgg && !curAgg) continue;

    const basePct = baseAgg && baseAgg.theoretical > 0 ? baseAgg.variancePct : 0;
    const curPct = curAgg && curAgg.theoretical > 0 ? curAgg.variancePct : 0;

    const savedUnits = Math.max(0, (baseAgg?.varianceAbs ?? 0) - (curAgg?.varianceAbs ?? 0));
    const costPerUnit = (curAgg?.costPerUnitCents ?? baseAgg?.costPerUnitCents) ?? 0;
    const savingsCents = Math.round(savedUnits * costPerUnit);

    totalBaselineAbs += baseAgg?.varianceAbs ?? 0;
    totalCurrentAbs += curAgg?.varianceAbs ?? 0;
    totalSavingsCents += savingsCents;

    lines.push({
      skuId,
      skuName: skuById.get(skuId)?.name ?? skuId,
      baselinePct: basePct,
      currentPct: curPct,
      deltaPct: basePct - curPct,
      savingsCents,
      baselineAbs: baseAgg?.varianceAbs ?? 0,
      currentAbs: curAgg?.varianceAbs ?? 0,
    });
  }

  lines.sort((a, b) => b.savingsCents - a.savingsCents);

  const baselinePct =
    totalBaselineAbs + totalCurrentAbs > 0
      ? weightedAvg(baselineBySku)
      : 0;
  const currentPct = weightedAvg(currentBySku);

  return { lines, baselinePct, currentPct, totalSavingsCents };
}

function aggregateBySku(
  rows: Array<{
    skuId: string;
    theoreticalUsage: unknown;
    actualUsage: unknown;
    varianceAmount: unknown;
    variancePct: unknown;
  }>,
): Map<
  string,
  { theoretical: number; actual: number; varianceAbs: number; variancePct: number; costPerUnitCents: number }
> {
  const map = new Map<
    string,
    { theoretical: number; actual: number; varianceAbs: number; variancePct: number; costPerUnitCents: number }
  >();
  for (const row of rows) {
    const entry = map.get(row.skuId) ?? {
      theoretical: 0,
      actual: 0,
      varianceAbs: 0,
      variancePct: 0,
      costPerUnitCents: 0,
    };
    entry.theoretical += Number(row.theoreticalUsage);
    entry.actual += Number(row.actualUsage);
    entry.varianceAbs += Math.abs(Number(row.varianceAmount));
    map.set(row.skuId, entry);
  }
  for (const entry of map.values()) {
    entry.variancePct =
      entry.theoretical > 0 ? (entry.actual - entry.theoretical) / entry.theoretical : 0;
  }
  return map;
}

function weightedAvg(
  map: Map<string, { theoretical: number; actual: number; variancePct: number }>,
): number {
  let weighted = 0;
  let totalTheoretical = 0;
  for (const v of map.values()) {
    if (v.theoretical <= 0) continue;
    weighted += Math.abs(v.variancePct) * v.theoretical;
    totalTheoretical += v.theoretical;
  }
  return totalTheoretical > 0 ? weighted / totalTheoretical : 0;
}

export interface CollectedReorders {
  lines: Array<{
    supplierName: string;
    ordersSent: number;
    unitsOrdered: number;
    spendCents: number;
    savingsCents: number;
  }>;
  totalSpendCents: number;
  totalSavingsCents: number;
}

export async function collectReorderWindow(params: {
  locationId: string;
  periodStart: Date;
  periodEnd: Date;
}): Promise<CollectedReorders> {
  const orders = await db.query.purchaseOrders.findMany({
    where: and(
      eq(purchaseOrders.locationId, params.locationId),
      between(purchaseOrders.createdAt, params.periodStart, params.periodEnd),
      inArray(purchaseOrders.status, ['sent', 'acknowledged', 'partial', 'received']),
    ),
  });
  if (orders.length === 0) {
    return { lines: [], totalSpendCents: 0, totalSavingsCents: 0 };
  }

  const orderIds = orders.map((o) => o.id);
  const supplierIds = Array.from(new Set(orders.map((o) => o.supplierId)));
  const [lines, supplierRows] = await Promise.all([
    db.query.purchaseOrderLines.findMany({
      where: inArray(purchaseOrderLines.purchaseOrderId, orderIds),
    }),
    db.query.suppliers.findMany({ where: inArray(suppliers.id, supplierIds) }),
  ]);

  const supplierById = new Map(supplierRows.map((s) => [s.id, s]));
  const ordersById = new Map(orders.map((o) => [o.id, o]));

  const bySupplier = new Map<
    string,
    { ordersSent: Set<string>; unitsOrdered: number; spendCents: number }
  >();

  for (const line of lines) {
    const order = ordersById.get(line.purchaseOrderId);
    if (!order) continue;
    const entry = bySupplier.get(order.supplierId) ?? {
      ordersSent: new Set<string>(),
      unitsOrdered: 0,
      spendCents: 0,
    };
    entry.ordersSent.add(order.id);
    entry.unitsOrdered += Number(line.unitQuantity);
    entry.spendCents += line.lineTotalCents;
    bySupplier.set(order.supplierId, entry);
  }

  const SAVINGS_FACTOR = 0.06;

  const summary = Array.from(bySupplier.entries()).map(([supplierId, v]) => {
    const savingsCents = Math.round(v.spendCents * SAVINGS_FACTOR);
    return {
      supplierName: supplierById.get(supplierId)?.name ?? supplierId,
      ordersSent: v.ordersSent.size,
      unitsOrdered: v.unitsOrdered,
      spendCents: v.spendCents,
      savingsCents,
    };
  });

  summary.sort((a, b) => b.spendCents - a.spendCents);

  return {
    lines: summary,
    totalSpendCents: summary.reduce((s, l) => s + l.spendCents, 0),
    totalSavingsCents: summary.reduce((s, l) => s + l.savingsCents, 0),
  };
}

export interface CollectedPricing {
  lines: Array<{
    menuItemName: string;
    action: string;
    priceDeltaCents: number;
    unitsSold30d: number;
    projectedLiftCents: number;
  }>;
  totalProjectedLiftCents: number;
}

export async function collectPricingWindow(params: {
  locationId: string;
}): Promise<CollectedPricing> {
  const rows = await db.query.pricingActions.findMany({
    where: eq(pricingActions.locationId, params.locationId),
  });
  const lines = rows
    .filter((r) => r.action !== 'hold')
    .map((r) => {
      const projectedLift = r.priceDeltaCents * r.unitsSold30d;
      return {
        menuItemName: r.menuItemName ?? r.menuItemId,
        action: r.action,
        priceDeltaCents: r.priceDeltaCents,
        unitsSold30d: r.unitsSold30d,
        projectedLiftCents: Math.max(0, projectedLift),
      };
    });

  lines.sort((a, b) => b.projectedLiftCents - a.projectedLiftCents);
  return {
    lines,
    totalProjectedLiftCents: lines.reduce((s, l) => s + l.projectedLiftCents, 0),
  };
}

export async function collectPosRevenue(params: {
  locationId: string;
  periodStart: Date;
  periodEnd: Date;
}): Promise<{ revenueCents: number }> {
  const rows = await db.query.pourEvents.findMany({
    where: and(
      eq(pourEvents.locationId, params.locationId),
      between(pourEvents.soldAt, params.periodStart, params.periodEnd),
      eq(pourEvents.isVoided, false),
    ),
  });
  const revenueCents = rows.reduce((s, r) => s + r.netCents, 0);
  return { revenueCents };
}
