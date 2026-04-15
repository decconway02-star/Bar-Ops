import { randomUUID } from 'node:crypto';
import { db } from '@barops/db';
import { locations } from '@barops/db/schema/locations';
import { roiReports } from '@barops/db/schema/audit-log';
import { eq } from '@barops/db';
import {
  roiReportSchema,
  type RoiReport,
} from '@barops/shared/validators/roi-report';
import {
  collectPosRevenue,
  collectPricingWindow,
  collectReorderWindow,
  collectVarianceWindow,
} from './collectors';
import { buildNarrative } from './narrative';

const DAY_MS = 86_400_000;

export async function generateRoiReport(params: {
  locationId: string;
  periodEnd?: Date;
  periodDays?: number;
}): Promise<RoiReport> {
  const periodEnd = params.periodEnd ?? new Date();
  const periodDays = params.periodDays ?? 30;
  const periodStart = new Date(periodEnd.getTime() - periodDays * DAY_MS);

  const location = await db.query.locations.findFirst({
    where: eq(locations.id, params.locationId),
  });
  if (!location) throw new Error(`location not found: ${params.locationId}`);

  const [variance, reorders, pricing, revenue] = await Promise.all([
    collectVarianceWindow({ locationId: params.locationId, periodStart, periodEnd }),
    collectReorderWindow({ locationId: params.locationId, periodStart, periodEnd }),
    collectPricingWindow({ locationId: params.locationId }),
    collectPosRevenue({ locationId: params.locationId, periodStart, periodEnd }),
  ]);

  const totalSavingsCents =
    variance.totalSavingsCents + reorders.totalSavingsCents + pricing.totalProjectedLiftCents;

  const pourCostPct =
    revenue.revenueCents > 0
      ? Math.max(0, Math.min(1, 0.22 - variance.totalSavingsCents / revenue.revenueCents))
      : 0;
  const baselinePourCostPct =
    revenue.revenueCents > 0 ? Math.min(1, pourCostPct + variance.baselinePct * 0.1) : 0;

  const kpis = {
    varianceReductionPct: Math.max(0, variance.baselinePct - variance.currentPct),
    baselineVariancePct: variance.baselinePct,
    currentVariancePct: variance.currentPct,
    estimatedVarianceSavingsCents: variance.totalSavingsCents,
    purchasingSavingsCents: reorders.totalSavingsCents,
    pricingLiftCents: pricing.totalProjectedLiftCents,
    totalSavingsCents,
    posRevenueCents: revenue.revenueCents,
    pourCostPct,
    baselinePourCostPct,
  };

  const narrative = buildNarrative({
    locationName: location.name,
    kpis,
    topVarianceCount: variance.lines.length,
    supplierCount: reorders.lines.length,
    pricingCount: pricing.lines.length,
  });

  const report: RoiReport = roiReportSchema.parse({
    reportId: randomUUID(),
    locationId: params.locationId,
    locationName: location.name,
    periodStart,
    periodEnd,
    generatedAt: new Date(),
    kpis,
    topVarianceWins: variance.lines.slice(0, 10),
    reorderSummary: reorders.lines,
    pricingSummary: pricing.lines.slice(0, 10),
    narrative,
  });

  await db.insert(roiReports).values({
    id: report.reportId,
    locationId: report.locationId,
    periodStart: report.periodStart,
    periodEnd: report.periodEnd,
    generatedAt: report.generatedAt,
    totalSavingsCents: report.kpis.totalSavingsCents,
    varianceReductionPct: report.kpis.varianceReductionPct.toString(),
    pourCostPct: report.kpis.pourCostPct.toString(),
    payload: report,
  });

  return report;
}
